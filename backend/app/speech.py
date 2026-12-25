"""«Распознать текст»: the words of a vocal take, with the time of each line.

Whisper (OpenAI, MIT) through faster-whisper (CTranslate2, int8 on a CPU): free, no GPU, no outside
API. Model «small» by default (~470 MB, good on Russian and English; STEMBEAT_WHISPER_MODEL=medium
is better on fast rap but ~3x slower). The cloud image bakes the model in; on the PC it downloads
once from Hugging Face on the first request.

In the cloud the model runs in its own container (`remote_transcribe`, set by modal_app.py), so the
small API container stays small; on the PC it runs here.
"""

from __future__ import annotations

import functools
import logging
import os
import re
import tempfile
import threading
import time
from pathlib import Path
from typing import Callable

from .audio import UserError, _ffmpeg

log = logging.getLogger("stembeat.speech")

MODEL = os.getenv("STEMBEAT_WHISPER_MODEL", "small")
SR = 16000
# A verse or a whole song; longer takes are cut here (and the app says so).
MAX_SECONDS = 6 * 60
# Spend guard on the free cloud credit: requests per user per rolling 24 h.
PER_DAY = int(os.getenv("STEMBEAT_TRANSCRIBE_PER_DAY", "60"))
LANGS = {"ru", "en", "uk", "kk", "be", "de", "fr", "es", "it", "pt", "pl", "tr"}

# Cloud: (16 kHz mono WAV bytes, language or None, hint) -> result dict, run in another container.
remote_transcribe: Callable[[bytes, str | None, str], dict] | None = None

_calls: dict[str, list[float]] = {}
_lock = threading.Lock()


class TooMany(Exception):
    pass


def allow(user_id: str, now: float | None = None) -> None:
    """Counts one request for the user; raises TooMany past the daily cap."""
    now = now or time.time()
    with _lock:
        recent = [t for t in _calls.get(user_id, []) if now - t < 24 * 3600]
        if len(recent) >= PER_DAY:
            raise TooMany("Распознавание на сегодня закончилось. Попробуй завтра.")
        recent.append(now)
        _calls[user_id] = recent


def model_dir() -> str:
    return str(Path(os.getenv("STEMBEAT_MODELS_DIR") or Path.home() / ".cache" / "stembeat") / "whisper")


@functools.cache
def _model():
    from faster_whisper import WhisperModel

    threads = max(1, min(8, os.cpu_count() or 1))
    return WhisperModel(MODEL, device="cpu", compute_type="int8", cpu_threads=threads, download_root=model_dir())


def cut(src: Path, dst: Path, start: float, end: float | None) -> Path:
    """The used part of the take as 16 kHz mono WAV (what Whisper listens to)."""
    start = max(0.0, start)
    length = MAX_SECONDS if end is None else max(0.1, min(MAX_SECONDS, end - start))
    _ffmpeg("-ss", f"{start:.3f}", "-t", f"{length:.3f}", "-i", str(src), "-ac", "1", "-ar", str(SR), "-vn", str(dst))
    return dst


def _clean(text: str) -> str:
    text = re.sub(r"\s+", " ", text).strip()
    # Whisper's habits on music: «♪», «[музыка]», «Продолжение следует…», subtitle credits.
    text = re.sub(r"[♪♫]+|\[[^\]]*\]|\([^)]*музык[^)]*\)", "", text, flags=re.I).strip()
    if re.fullmatch(r"(?i)(продолжение следует\.*|субтитры .*|редактор субтитров .*|thanks for watching!?)", text):
        return ""
    return text


def run_model(wav: Path, language: str | None, hint: str = "") -> dict:
    """Whisper on a 16 kHz WAV. Lines = Whisper's segments (a sung line each, more or less)."""
    segments, info = _model().transcribe(
        str(wav),
        language=language if language in LANGS else None,
        beam_size=5,
        # Skips the silence between lines, so Whisper does not invent words there.
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 400},
        condition_on_previous_text=False,
        initial_prompt=hint[-400:] or None,
    )
    lines = []
    for s in segments:
        text = _clean(s.text)
        if text and s.no_speech_prob < 0.8:
            lines.append({"start": round(float(s.start), 2), "end": round(float(s.end), 2), "text": text})
    return {"language": info.language, "lines": lines}


def transcribe(take_wav: Path, start: float, end: float | None, language: str | None, hint: str = "") -> dict:
    """The words of take.wav between start and end. Line times are seconds from `start`."""
    with tempfile.TemporaryDirectory() as tmp:
        wav = cut(take_wav, Path(tmp) / "voice.wav", start, end)
        if remote_transcribe:
            out = remote_transcribe(wav.read_bytes(), language, hint)
        else:
            try:
                out = run_model(wav, language, hint)
            except ImportError as e:
                raise UserError("На сервере нет распознавания речи: перезапусти start-server.bat") from e
    if out.get("error"):
        raise UserError(out["error"])
    out["text"] = "\n".join(line["text"] for line in out.get("lines", []))
    return out
