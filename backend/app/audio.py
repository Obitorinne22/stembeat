"""Audio helpers: ffmpeg conversion, Demucs separation, BPM and key detection.

Heavy imports (torch, demucs, librosa) stay inside functions so the API process starts fast
and tests can stub them.
"""

from __future__ import annotations

import functools
import subprocess
from pathlib import Path
from typing import Callable

NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

# Krumhansl-Schmuckler key profiles.
MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]


class UserError(Exception):
    """A problem with the user's file, shown to them as is."""


class Cancelled(Exception):
    pass


def _ffmpeg(*args: str) -> None:
    res = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args], capture_output=True, text=True)
    if res.returncode != 0:
        raise UserError("Не удалось прочитать аудиофайл") from RuntimeError(res.stderr[-500:])


def to_wav(src: Path, dst: Path) -> Path:
    """Any audio file, or the sound of a video (-vn drops the picture), as 44.1 kHz stereo WAV."""
    try:
        _ffmpeg("-i", str(src), "-map", "0:a:0", "-ac", "2", "-ar", "44100", "-vn", str(dst))
    except UserError:
        if has_audio(src) is False:
            raise UserError("В этом видео нет звука") from None
        raise
    return dst


def has_audio(p: Path) -> bool | None:
    """Whether the file has a sound track; None when ffprobe cannot read it at all."""
    res = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", str(p)],
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        return None
    return bool(res.stdout.strip())


def to_mp3(src: Path, dst: Path, bitrate: str) -> Path:
    _ffmpeg("-i", str(src), "-codec:a", "libmp3lame", "-b:a", bitrate, str(dst))
    return dst


def mix(stems: dict[str, tuple[Path, float]], dst: Path, bitrate: str, fx: "Fx | None" = None) -> Path:
    """Sum the stems at the given volumes (0..1) into one MP3 or WAV, chosen by dst's suffix,
    then Тон, Эффекты and Темп the way the user hears them in the app."""
    live = [(p, v) for p, v in stems.values() if v > 0]
    if not live:
        raise UserError("Все дорожки выключены")
    args: list[str] = []
    for p, _ in live:
        args += ["-i", str(p)]
    chains = [f"[{i}:a]volume={v:.3f}[a{i}]" for i, (_, v) in enumerate(live)]
    labels = "".join(f"[a{i}]" for i in range(len(live)))
    chains.append(f"{labels}amix=inputs={len(live)}:normalize=0:dropout_transition=0[mixed]")
    chains.append(fx.graph("mixed", "out", master=True) if fx else "[mixed]alimiter=limit=0.98[out]")
    codec = ["-codec:a", "pcm_s16le"] if dst.suffix == ".wav" else ["-codec:a", "libmp3lame", "-b:a", bitrate]
    length = probe_seconds(live[0][0]) if fx else None
    if length and fx:
        length /= fx.tempo
    _ffmpeg(*args, "-filter_complex", ";".join(chains), "-map", "[out]", *_cut(length), "-ar", "44100", *codec, str(dst))
    return dst



@functools.cache
def _afir_norm() -> str:
    """How afir levels the room: `irnorm` since ffmpeg 7, `gtype` before. A PC with an older
    ffmpeg (start-server.bat) failed every reverb render with the new option."""
    res = subprocess.run(["ffmpeg", "-hide_banner", "-h", "filter=afir"], capture_output=True, text=True)
    return "irnorm=2" if "irnorm" in res.stdout else "gtype=rms"


def room_reverb(head: str, amount: float, wet: float, post: str, dst: str) -> str:
    """filter_complex text: the chain `head` (it starts with an input label), then a real reverb
    and `post`, into [dst]. The reverb convolves with a generated room (decaying stereo pink
    noise): a comb of echoes sounds metallic and thin. The room grows with the amount: 0.8 s to
    2.8 s. Same sound for the track's stems and the studio's vocals."""
    rt = 0.8 + 2.0 * amount
    decay = f"exp(-6.91*t/{rt:.2f})"
    room = (
        f"anoisesrc=d={rt:.2f}:c=pink:r=44100:a=0.5:seed=3[rvl];"
        f"anoisesrc=d={rt:.2f}:c=pink:r=44100:a=0.5:seed=11[rvr];"
        f"[rvl][rvr]join=inputs=2:channel_layout=stereo,aeval='val(0)*{decay}|val(1)*{decay}',"
        f"lowpass=f=7000,adelay=20|20[rvir]"
    )
    return (
        f"{room};{head},aformat=channel_layouts=stereo,asplit[rvd][rvs];"
        f"[rvs][rvir]afir={_afir_norm()}[rvw];"
        f"[rvd][rvw]amix=inputs=2:weights='1 {wet * amount:.3f}':normalize=0:duration=first,{post}[{dst}]"
    )


EQ_FREQS = (32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000)
EQ_Q = 1.41


def _clean_eq(eq: "dict | None") -> tuple[list[float], float]:
    """Band gains (-12..12 dB, exactly 10) and trim (-12..0 dB); ([], 0) when flat or missing."""
    if not eq:
        return [], 0.0
    try:
        raw = list(eq.get("gains") or [])[: len(EQ_FREQS)]
        gains = [max(-12.0, min(12.0, float(g))) for g in raw]
        trim = max(-12.0, min(0.0, float(eq.get("trim") or 0)))
    except (TypeError, ValueError):
        return [], 0.0
    gains += [0.0] * (len(EQ_FREQS) - len(gains))
    if not any(abs(g) >= 0.05 for g in gains):
        return [], 0.0
    return gains, trim


class Fx:
    """Тон and Эффекты from the app. Neutral values leave the audio untouched."""

    def __init__(
        self,
        pitch: int = 0,
        reverb: float = 0.0,
        echo: float = 0.0,
        filter: float = 0.5,
        limit: float = 0.6,
        normalize: bool = False,
        tempo: float = 1.0,
        bpm: float | None = None,
        eq: "dict | None" = None,
    ) -> None:
        self.pitch = max(-6, min(6, int(pitch)))
        self.reverb = max(0.0, min(1.0, reverb))
        self.echo = max(0.0, min(1.0, echo))
        self.filter = max(0.0, min(1.0, filter))
        self.limit = max(0.0, min(1.0, limit))
        self.normalize = normalize
        self.tempo = max(0.5, min(2.0, tempo))
        self.bpm = bpm if bpm and 40 < bpm < 250 else None
        self.eq_gains, self.eq_trim = _clean_eq(eq)
        # Studio export: the EQ goes on the beat stems (color), since there is no master() there.
        self.eq_in_color = False

    def color(self) -> list[str]:
        """Pitch (tempo kept), reverb, echo and filter: what changes how a stem sounds."""
        f: list[str] = []
        if self.pitch:
            ratio = 2 ** (self.pitch / 12)
            f += [f"asetrate={44100 * ratio:.2f}", "aresample=44100", f"atempo={1 / ratio:.6f}"]
        if self.echo > 0.01:
            # A dotted eighth on the track's tempo, so the repeats sit in time.
            ms = 60000 / self.bpm * 0.75 if self.bpm else 375
            f.append(f"aecho=0.85:0.9:{ms:.0f}|{2*ms:.0f}:{0.55*self.echo:.3f}|{0.3*self.echo:.3f}")
        if self.filter < 0.47:
            hz = 300 * (20000 / 300) ** (self.filter / 0.47)
            f.append(f"lowpass=f={hz:.0f}")
        elif self.filter > 0.53:
            hz = 20 * (4000 / 20) ** ((self.filter - 0.53) / 0.47)
            f.append(f"highpass=f={hz:.0f}")
        if self.eq_in_color:
            f += self.eq()
        return f

    def graph(self, src: str, dst: str, master: bool = False) -> str:
        """filter_complex text from [src] to [dst]: color(), then a real reverb, then master() if asked.

        The reverb convolves with a generated room (decaying stereo pink noise): the old comb of
        five echoes sounded metallic and thin. The room grows with the amount: 0.8 s to 2.8 s."""
        pre = ",".join(self.color()) or "anull"
        post = ",".join(self.master() if master else ["alimiter=limit=0.98"])
        if self.reverb <= 0.01:
            return f"[{src}]{pre},{post}[{dst}]"
        return room_reverb(f"[{src}]{pre}", self.reverb, 0.45, post, dst)

    def any(self) -> bool:
        """True when the stem sounds different from the plain one."""
        return bool(self.color()) or self.reverb > 0.01

    def master(self) -> list[str]:
        """On the finished mix only: tempo, loudness, limiter (threshold -3..0 dB as in the app)."""
        f: list[str] = [] if self.eq_in_color else self.eq()
        if abs(self.tempo - 1) > 0.001:
            f.append(f"atempo={self.tempo:.4f}")
        if self.normalize:
            f.append("loudnorm=I=-14:TP=-1:LRA=11")
        f.append(f"alimiter=limit={10 ** (-3 * (1 - self.limit) / 20):.4f}")
        return f

    def eq(self) -> list[str]:
        """«Эквалайзер» from the app: the same 10 biquads as the phone (shelves at the ends, octave-wide
        bells between), then the same trim, so the file sounds like what was heard."""
        if not self.eq_gains:
            return []
        f: list[str] = []
        last = len(EQ_FREQS) - 1
        for i, (hz, g) in enumerate(zip(EQ_FREQS, self.eq_gains)):
            if abs(g) < 0.05:
                continue
            if i == 0:
                f.append(f"bass=g={g:.2f}:f={hz}:t=s:w=1")
            elif i == last:
                f.append(f"treble=g={g:.2f}:f={hz}:t=s:w=1")
            else:
                f.append(f"equalizer=f={hz}:t=q:w={EQ_Q}:g={g:.2f}")
        if f and self.eq_trim < -0.05:
            f.append(f"volume={self.eq_trim:.2f}dB")
        return f

    def color_key(self) -> str:
        """File-name-safe key of what color() does, for caching rendered stems."""
        key = f"v2p{self.pitch}r{round(self.reverb*100)}e{round(self.echo*100)}f{round(self.filter*100)}b{round(self.bpm or 0)}"
        if self.eq_in_color and self.eq_gains:
            key += "q" + "_".join(str(round(g * 10)) for g in self.eq_gains) + f"t{round(self.eq_trim * 10)}"
        return key


def probe_seconds(p: Path) -> float | None:
    res = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)],
        capture_output=True,
        text=True,
    )
    try:
        return float(res.stdout.strip())
    except ValueError:
        return None


def _cut(seconds: float | None) -> list[str]:
    """Echo and reverb tails would make the file longer than the track; keep the length exact."""
    return ["-t", f"{seconds:.3f}"] if seconds else []


def render_stem(src: Path, dst: Path, fx: Fx, bitrate: str) -> Path:
    """One stem through Тон and Эффекты, for listening in the app. Cached by the caller.
    The length stays the same as the original stem so the four players stay in sync."""
    if not fx.any():
        return src
    tmp = dst.with_suffix(".part.mp3")
    # A listening copy: the fastest LAME setting at 192k is about twice as quick as 320k,
    # so a new effect is heard sooner. Exports keep the full bitrate.
    _ffmpeg(
        "-i", str(src), "-filter_complex", fx.graph("0:a", "out"), "-map", "[out]", *_cut(probe_seconds(src)),
        "-ar", "44100", "-codec:a", "libmp3lame", "-b:a", "192k", "-compression_level", "9", str(tmp),
    )
    tmp.replace(dst)
    return dst


def duration(wav: Path) -> float:
    import soundfile as sf

    info = sf.info(str(wav))
    return info.frames / float(info.samplerate)


def analyze(wav: Path) -> tuple[float | None, str | None, float | None]:
    """BPM and the first beat from the beat tracker, key from chroma vs. Krumhansl profiles.
    First 90 s are enough. The first beat lets the app's metronome, loop and glow sit on the grid."""
    import librosa
    import numpy as np

    y, sr = librosa.load(str(wav), sr=22050, mono=True, duration=90)
    if y.size == 0:
        return None, None, None
    tempo, beats = librosa.beat.beat_track(y=y, sr=sr)
    bpm = float(np.atleast_1d(tempo)[0]) or None
    first = float(librosa.frames_to_time(beats[0], sr=sr)) if len(beats) else None
    offset = round(first % (60.0 / bpm), 3) if bpm and first is not None else None

    chroma = librosa.feature.chroma_cqt(y=y, sr=sr).mean(axis=1)
    return (round(bpm, 1) if bpm else None), estimate_key(chroma.tolist()), offset


PEAK_HOP = 0.05


def peaks(path: Path, hop: float = PEAK_HOP) -> list[int]:
    """RMS loudness every `hop` seconds, 0..100 (100 = the loudest moment of this stem)."""
    import librosa
    import numpy as np

    sr = 8000
    y, _ = librosa.load(str(path), sr=sr, mono=True)
    n = int(sr * hop)
    if y.size < n:
        return []
    frames = y[: (y.size // n) * n].reshape(-1, n)
    rms = np.sqrt((frames.astype(np.float64) ** 2).mean(axis=1))
    top = float(rms.max()) or 1.0
    return [int(round(v)) for v in np.clip(rms / top * 100, 0, 100)]


def estimate_key(chroma: list[float]) -> str | None:
    import numpy as np

    c = np.asarray(chroma, dtype=float)
    if not np.any(c):
        return None
    best, best_score = None, -2.0
    for i in range(12):
        for profile, mode in ((MAJOR, "major"), (MINOR, "minor")):
            score = float(np.corrcoef(c, np.roll(profile, i))[0, 1])
            if score > best_score:
                best, best_score = f"{NOTES[i]} {mode}", score
    return best


_MODELS: dict = {}


def pick_device(device: str) -> str:
    """"auto" (and "cuda" without a GPU) resolve to what this machine actually has."""
    import torch

    if device in ("auto", "cuda"):
        return "cuda" if torch.cuda.is_available() else "cpu"
    return device


def _load_model(model: str):
    # Loading htdemucs takes seconds; keep it between tracks.
    if model not in _MODELS:
        from demucs.pretrained import get_model

        net = get_model(model)
        net.eval()
        _MODELS[model] = net
    return _MODELS[model]


def separate(
    wav: Path,
    out_dir: Path,
    model: str,
    device: str,
    on_progress: Callable[[float], None],
    careful: bool = False,
) -> dict[str, Path]:
    """Run Demucs and return {stem: wav path}. Progress is reported 0..1.

    careful: two shifted passes averaged even on a CPU (fewer chunk seams and bleed, twice the time)."""
    import torch
    from demucs.apply import apply_model
    import soundfile as sf

    device = pick_device(device)
    net = _load_model(model)
    data, sr = sf.read(str(wav), dtype="float32", always_2d=True)
    mix = torch.from_numpy(data.T)
    ref = mix.mean(0)
    mix = (mix - ref.mean()) / (ref.std() + 1e-8)

    # apply_model splits the track into chunks; count them to report progress.
    total = {"n": 0, "done": 0}

    class _Progress:
        def __init__(self, it, **_):
            self.it = list(it)
            total["n"] = len(self.it) or 1

        def __iter__(self):
            for x in self.it:
                yield x
                total["done"] += 1
                on_progress(min(0.999, total["done"] / total["n"]))

    import demucs.apply as demucs_apply

    def run(dev: str):
        total["n"], total["done"] = 0, 0
        # On a GPU a second shifted pass is cheap and smooths chunk seams; on CPU it doubles the wait.
        shifts = 2 if dev == "cuda" or careful else 1
        with torch.no_grad():
            return apply_model(net, mix[None], device=dev, shifts=shifts, split=True, overlap=0.25, progress=True)[0]

    orig_tqdm = demucs_apply.tqdm.tqdm
    demucs_apply.tqdm.tqdm = _Progress  # type: ignore[assignment]
    try:
        try:
            sources = run(device)
        except torch.cuda.OutOfMemoryError:
            torch.cuda.empty_cache()
            sources = run("cpu")
    finally:
        demucs_apply.tqdm.tqdm = orig_tqdm
        if device == "cuda":
            torch.cuda.empty_cache()
    sources = (sources * (ref.std() + 1e-8) + ref.mean()).cpu()

    # Loud masters give stems that peak above full scale. Clipping each stem cracked on hits;
    # one shared gain keeps the stems clean and still summing back to the original balance.
    peak = float(sources.abs().max())
    if peak > 0.99:
        sources = sources * (0.99 / peak)

    out_dir.mkdir(parents=True, exist_ok=True)
    paths: dict[str, Path] = {}
    for name, src in zip(net.sources, sources):
        p = out_dir / f"{name}.wav"
        # soundfile instead of torchaudio.save: works the same on Windows, Linux and macOS.
        # Float WAV: no 16-bit rounding before the MP3 encoder.
        sf.write(str(p), src.numpy().T, net.samplerate, subtype="FLOAT")
        paths[name] = p
    on_progress(1.0)
    return paths
