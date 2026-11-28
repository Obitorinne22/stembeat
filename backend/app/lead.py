"""Lead vocal only: splits Demucs' vocal stem into the lead voice and everything else that sings.

Demucs puts every human voice into `vocals`: the rapper, but also backing vocals, ad-libs and a
female sample chopped into the beat. Then «Бит» / «Минус» lose the sample too. A karaoke model
(UVR MDX-Net «KARA 2», free, MIT, ONNX, runs on a CPU) tells the lead voice from the rest; the
rest goes back into `other`, so the beat keeps it.

Plain numpy + onnxruntime, the same maths as the UVR app (MDX-Net, n_fft 5120, 2048 bins, 256 frames).
"""

from __future__ import annotations

import functools
import logging
import os
import urllib.request
from pathlib import Path
from typing import Callable

import numpy as np

log = logging.getLogger("stembeat.lead")

MODEL_URL = "https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR_MDXNET_KARA_2.onnx"
MODEL_FILE = "UVR_MDXNET_KARA_2.onnx"
MODEL_BYTES = 52_786_726

# UVR's model_data.json for this file (md5 of the last 10 MB: 1d64a6d2c30f709b8c9b4ce1366d96ee).
N_FFT = 5120
HOP = 1024
DIM_F = 2048
DIM_T = 256
COMPENSATE = 1.065
CHUNK = HOP * (DIM_T - 1)  # samples per model call: ~5.9 s at 44.1 kHz
TRIM = N_FFT // 2
GEN = CHUNK - 2 * TRIM  # samples each call contributes after cutting its edges


def model_dir() -> Path:
    return Path(os.getenv("STEMBEAT_MODELS_DIR") or Path.home() / ".cache" / "stembeat")


def model_path() -> Path:
    """The ONNX file, downloaded once (52 MB from GitHub). The cloud image bakes it in."""
    path = model_dir() / MODEL_FILE
    if path.exists() and path.stat().st_size == MODEL_BYTES:
        return path
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".part")
    log.info("downloading %s", MODEL_URL)
    urllib.request.urlretrieve(MODEL_URL, tmp)
    if tmp.stat().st_size != MODEL_BYTES:
        tmp.unlink(missing_ok=True)
        raise RuntimeError("lead vocal model download is incomplete")
    tmp.replace(path)
    return path


@functools.cache
def _session():
    import onnxruntime as ort

    opts = ort.SessionOptions()
    opts.intra_op_num_threads = os.cpu_count() or 4
    providers = [p for p in ("CUDAExecutionProvider", "CPUExecutionProvider") if p in ort.get_available_providers()]
    return ort.InferenceSession(str(model_path()), opts, providers=providers)


@functools.cache
def _window() -> np.ndarray:
    # Periodic Hann, like torch.hann_window(n, periodic=True) in UVR.
    n = np.arange(N_FFT)
    return (0.5 - 0.5 * np.cos(2 * np.pi * n / N_FFT)).astype(np.float32)


def _stft(chunk: np.ndarray) -> np.ndarray:
    """(2, CHUNK) audio -> (4, DIM_F, DIM_T) model input: L re, L im, R re, R im."""
    import librosa

    spec = librosa.stft(chunk, n_fft=N_FFT, hop_length=HOP, window=_window(), center=True, pad_mode="reflect")
    spec = spec[:, :DIM_F, :DIM_T]  # (2, F, T) complex
    return np.stack([spec[0].real, spec[0].imag, spec[1].real, spec[1].imag]).astype(np.float32)


def _istft(x: np.ndarray) -> np.ndarray:
    """(4, DIM_F, DIM_T) model output -> (2, CHUNK) audio. The bins above DIM_F are silent."""
    import librosa

    full = np.zeros((2, N_FFT // 2 + 1, DIM_T), dtype=np.complex64)
    full[0, :DIM_F] = x[0] + 1j * x[1]
    full[1, :DIM_F] = x[2] + 1j * x[3]
    return librosa.istft(full, hop_length=HOP, window=_window(), center=True, length=CHUNK)


def backing(vocals: np.ndarray, on_progress: Callable[[float], None] = lambda p: None, batch: int = 2) -> np.ndarray:
    """(2, n) float32 vocal stem -> the part of it that is NOT the lead voice, same shape.

    The model is a karaoke one: given a song it returns the song without its lead vocal. Given
    only the vocal stem, that is the backing vocals, ad-libs and vocal samples."""
    n = vocals.shape[1]
    pad = GEN - n % GEN if n % GEN else 0
    mix = np.concatenate(
        [np.zeros((2, TRIM), np.float32), vocals.astype(np.float32), np.zeros((2, pad + TRIM), np.float32)], axis=1
    )
    starts = list(range(0, mix.shape[1] - CHUNK + 1, GEN))
    session = _session()
    out = np.zeros((2, len(starts) * GEN), np.float32)
    for b in range(0, len(starts), batch):
        group = starts[b : b + batch]
        specs = np.stack([_stft(mix[:, s : s + CHUNK]) for s in group])
        pred = session.run(None, {"input": specs})[0]
        for j, s in enumerate(group):
            wave = _istft(pred[j])
            out[:, s : s + GEN] = wave[:, TRIM:-TRIM]
        on_progress(min(1.0, (b + len(group)) / len(starts)))
    return out[:, :n] * COMPENSATE


# The model mistakes some lead voices for backing ones: a doubled or heavily reverbed singer, a
# voice off centre. Then the whole voice left «Вокал» for the beat and the vocal fader did nothing
# (user video, 2026-11-28). Where «backing» holds more than this share of the vocal stem's energy,
# that stretch keeps its vocals as Demucs gave them.
MAX_REST_SHARE = 0.5
WINDOW = 44100 * 4


def split_lead(vocals: np.ndarray, on_progress: Callable[[float], None] = lambda p: None) -> tuple[np.ndarray, np.ndarray]:
    """(lead, rest): lead + rest == vocals exactly, so nothing is lost when rest joins `other`."""
    rest = backing(vocals, on_progress)
    keep = np.ones(vocals.shape[1], np.float32)
    for a in range(0, vocals.shape[1], WINDOW):
        total = float((vocals[:, a : a + WINDOW] ** 2).sum())
        if total > 0 and float((rest[:, a : a + WINDOW] ** 2).sum()) > MAX_REST_SHARE * total:
            keep[a : a + WINDOW] = 0.0
    if keep.min() < 1:
        # 50 ms fades between kept and returned stretches, no clicks.
        fade = np.hanning(2205)
        fade /= fade.sum()
        h = len(fade) // 2
        keep = np.convolve(np.pad(keep, h, mode="edge"), fade, mode="same")[h:-h].astype(np.float32)
        rest = rest * keep
    return vocals - rest, rest
