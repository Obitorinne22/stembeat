"""Студия: the user's recorded vocal takes. Clean-up, effects, pitch correction and the final mix
of the takes over the split track's stems.

A take is recorded on the phone (M4A) and uploaded once; each look of it (trim + effects) is rendered
here with ffmpeg (and numpy for «Автотюн») and cached, so the phone only plays MP3 files. That keeps
the studio working in Expo Go: no native audio engine on the phone is needed.
"""

from __future__ import annotations

import hashlib
import json
import re
import subprocess
from pathlib import Path

from pydantic import BaseModel, Field

from .audio import NOTES, UserError, _cut, _ffmpeg, probe_seconds, room_reverb

SR = 44100

# Scale steps from the key's tonic: «Автотюн» snaps to these notes when the track's key is known.
MAJOR_STEPS = (0, 2, 4, 5, 7, 9, 11)
MINOR_STEPS = (0, 2, 3, 5, 7, 8, 10)


class VocalFx(BaseModel):
    """What the studio's «Эффекты» sheet sends. Neutral values leave the take as recorded."""

    gain: float = Field(0.0, ge=-12, le=12)  # dB
    clean: float = Field(0.0, ge=0, le=1)  # noise reduction
    comp: float = Field(0.0, ge=0, le=1)  # compressor amount
    low: float = Field(0.0, ge=-12, le=12)  # dB, low shelf (body)
    presence: float = Field(0.0, ge=-12, le=12)  # dB around 3 kHz (clarity)
    air: float = Field(0.0, ge=-12, le=12)  # dB, high shelf
    deess: float = Field(0.0, ge=0, le=1)
    reverb: float = Field(0.0, ge=0, le=1)
    echo: float = Field(0.0, ge=0, le=1)
    double: float = Field(0.0, ge=0, le=1)  # chorus-like doubling
    tune: float = Field(0.0, ge=0, le=1)  # pitch correction strength; 1 = hard (robotic)
    pitch: int = Field(0, ge=-12, le=12)  # semitones, tempo kept
    radio: bool = False  # band-limited «рация» sound

    def key(self) -> str:
        return hashlib.sha1(json.dumps(self.model_dump(), sort_keys=True).encode()).hexdigest()[:12]

    def chain(self, bpm: float | None) -> list[str]:
        """ffmpeg filters after trimming and pitch correction, in a studio order:
        clean → EQ → compress → de-ess → colour → space → level."""
        f: list[str] = ["highpass=f=80"]  # handling rumble and plosives: always on for voice
        if self.clean > 0.01:
            f.append(f"afftdn=nr={6 + 24 * self.clean:.1f}:nf=-40")
        if self.low:
            f.append(f"bass=g={self.low:.1f}:f=180")
        if self.presence:
            f.append(f"equalizer=f=3200:t=q:w=1.1:g={self.presence:.1f}")
        if self.air:
            f.append(f"treble=g={self.air:.1f}:f=9000")
        if self.comp > 0.01:
            c = self.comp
            threshold = 10 ** ((-10 - 18 * c) / 20)
            f.append(
                f"acompressor=threshold={threshold:.4f}:ratio={2 + 6 * c:.1f}:attack=5:release=90:makeup={1 + 3 * c:.2f}"
            )
        if self.deess > 0.01:
            f.append(f"deesser=i={0.2 + 0.6 * self.deess:.2f}:m=0.5:f=0.5")
        if self.radio:
            f += ["highpass=f=500", "lowpass=f=3200", "acompressor=threshold=0.1:ratio=6:makeup=3"]
        if self.double > 0.01:
            d = self.double
            f.append(f"chorus=0.7:0.9:25|38:{0.45 * d:.2f}|{0.35 * d:.2f}:0.25|0.4:2|2.6")
        if self.echo > 0.01:
            ms = 60000 / bpm * 0.75 if bpm and 40 < bpm < 250 else 375
            f.append(f"aecho=0.85:0.9:{ms:.0f}|{2 * ms:.0f}:{0.5 * self.echo:.3f}|{0.25 * self.echo:.3f}")
        # Reverb comes after this chain (render() convolves with a room, like the live engine),
        # and the gain after that, so «Громче» does not change how big the room sounds.
        return f


class Take(BaseModel):
    """One take placed on the track: where it starts (seconds into the beat) and what part is used."""

    id: str
    start: float = 0.0
    trim_start: float = Field(0.0, ge=0)
    trim_end: float | None = None
    volume: float = Field(1.0, ge=0, le=2)
    fx: VocalFx = Field(default_factory=VocalFx)


# ------------------------------------------------------------------ pitch correction


def scale_pcs(key: str | None) -> list[int]:
    """Pitch classes of the track's key («A minor»), or all 12 when it is unknown."""
    if not key:
        return list(range(12))
    parts = key.split()
    if not parts or parts[0] not in NOTES:
        return list(range(12))
    tonic = NOTES.index(parts[0])
    steps = MINOR_STEPS if len(parts) > 1 and parts[1].lower().startswith("min") else MAJOR_STEPS
    return sorted((tonic + s) % 12 for s in steps)


def snap_midi(midi: float, pcs: list[int]) -> float:
    """Nearest note of the scale to a (fractional) MIDI pitch."""
    import math

    base = math.floor(midi) - 12
    best, dist = midi, 99.0
    for n in range(base, base + 25):
        if n % 12 in pcs and abs(n - midi) < dist:
            best, dist = float(n), abs(n - midi)
    return best


def autotune(y, sr: int, strength: float, key: str | None, shift: int = 0):
    """Snap a mono vocal to the notes of the key with TD-PSOLA, plus an optional transpose.

    strength 1 corrects instantly (the hard, robotic sound), lower values glide slowly and keep more
    of the natural movement. Unvoiced parts (breaths, «с», «ш») are passed through untouched.
    """
    import librosa
    import numpy as np

    y = np.asarray(y, dtype=np.float32)
    if y.size < sr // 10:
        return y
    hop = 256
    # Pitch is tracked on a 4× downsampled copy: same frames, a few times faster (pyin is the slow part).
    small = librosa.resample(y, orig_sr=sr, target_sr=sr // 4)
    # pyin (coarse, 1/2 semitone states) says where the voice sings; yin gives the exact pitch there.
    kw = dict(fmin=70, fmax=900, sr=sr // 4, frame_length=512, hop_length=hop // 4, center=True)
    _, voiced, _ = librosa.pyin(small, resolution=0.5, fill_na=np.nan, **kw)
    f0 = librosa.yin(small, **kw)
    m = min(len(f0), len(voiced))
    f0, voiced = f0[:m], voiced[:m]
    n = len(f0)
    midi = np.where(voiced & np.isfinite(f0), librosa.hz_to_midi(np.nan_to_num(f0, nan=1.0)), np.nan)
    pcs = scale_pcs(key)

    # Per-frame correction in semitones, smoothed: «retune speed» follows the strength.
    corr = np.zeros(n, dtype=np.float64)
    alpha = 0.08 + 0.92 * strength**2  # 1 → instant
    cur = 0.0
    for i in range(n):
        if np.isnan(midi[i]):
            cur = 0.0
            corr[i] = shift
            continue
        target = snap_midi(midi[i], pcs) - midi[i]
        cur += alpha * (target - cur)
        corr[i] = cur * min(1.0, strength * 1.5) + shift

    ratio = 2.0 ** (corr / 12.0)  # >1 raises the pitch
    period = np.where(np.isnan(midi), np.nan, sr / np.nan_to_num(f0, nan=1.0))

    def at(arr, t):
        return arr[min(n - 1, max(0, int(t / hop)))]

    # Analysis marks: one per pitch period in voiced parts, every 5 ms elsewhere.
    unvoiced_step = int(sr * 0.005)
    marks = []
    t = 0
    while t < len(y):
        marks.append(t)
        p = at(period, t)
        t += int(p) if np.isfinite(p) and p > 20 else unvoiced_step
    marks = np.asarray(marks)

    out = np.zeros(len(y) + 4096, dtype=np.float64)
    norm = np.zeros_like(out)
    s = 0.0
    while s < len(y):
        p = at(period, s)
        voiced_here = np.isfinite(p) and p > 20
        a_period = int(p) if voiced_here else unvoiced_step
        r = at(ratio, s) if voiced_here else 1.0
        # Nearest analysis mark to this synthesis time: keeps the timing, changes only the pitch.
        k = int(np.clip(np.searchsorted(marks, s), 1, len(marks) - 1))
        m = marks[k] if abs(marks[k] - s) < abs(marks[k - 1] - s) else marks[k - 1]
        half = a_period
        lo, hi = max(0, m - half), min(len(y), m + half)
        grain = y[lo:hi]
        if grain.size > 4:
            w = np.hanning(2 * half + 1)[half - (m - lo) : half + (hi - m)]
            pos = int(s) - (m - lo)
            if pos >= 0:
                out[pos : pos + grain.size] += grain * w
                norm[pos : pos + grain.size] += w
        s += a_period / r if voiced_here else unvoiced_step
    norm[norm < 1e-3] = 1.0
    res = (out / norm)[: len(y)]
    return np.clip(res, -1.0, 1.0).astype(np.float32)


# ------------------------------------------------------------------ rendering


def prepare(src: Path, wav: Path) -> float:
    """The uploaded take as mono 44.1 kHz WAV. Returns its length in seconds."""
    _ffmpeg("-i", str(src), "-ac", "1", "-ar", str(SR), "-vn", str(wav))
    return probe_seconds(wav) or 0.0


def render(take_dir: Path, take: Take, bpm: float | None, key: str | None, ext: str, bitrate: str) -> Path:
    """The take trimmed and through its effects, cached by its settings.
    MP3 for listening in the app, WAV for the mix. The file starts at trim_start."""
    raw = take_dir / "take.wav"
    if not raw.exists():
        raise UserError("Дубль не найден на сервере")
    end = take.trim_end
    tag = f"r2-{take.fx.key()}-{take.trim_start:.2f}-{end or 0:.2f}-{key or ''}-{round(bpm or 0)}"
    out = take_dir / f"fx-{hashlib.sha1(tag.encode()).hexdigest()[:12]}.{ext}"
    if out.exists():
        return out

    trim = f"atrim=start={take.trim_start:.3f}" + (f":end={end:.3f}" if end else "") + ",asetpts=PTS-STARTPTS"
    source = raw
    fx = take.fx
    pitch_left = fx.pitch
    if fx.tune > 0.01:
        # Trim first so the correction only works on what is used, then numpy.
        import soundfile as sf

        cut = take_dir / f"cut-{hashlib.sha1(tag.encode()).hexdigest()[:8]}.wav"
        _ffmpeg("-i", str(raw), "-af", trim, str(cut))
        y, sr = sf.read(str(cut), dtype="float32", always_2d=False)
        if getattr(y, "ndim", 1) > 1:
            y = y.mean(axis=1)
        tuned = take_dir / f"tuned-{hashlib.sha1(tag.encode()).hexdigest()[:8]}.wav"
        sf.write(str(tuned), autotune(y, sr, fx.tune, key, fx.pitch), sr, subtype="PCM_16")
        cut.unlink(missing_ok=True)
        source, trim, pitch_left = tuned, "", 0

    chain = [trim] if trim else []
    if pitch_left:
        ratio = 2 ** (pitch_left / 12)
        chain += [f"asetrate={SR * ratio:.2f}", f"aresample={SR}", f"atempo={1 / ratio:.6f}"]
    chain += fx.chain(bpm)
    length = (end or probe_seconds(raw) or 0) - take.trim_start
    # Echo and reverb tails ring out a little past the take's end.
    tail = 2.5 if (fx.reverb > 0.01 or fx.echo > 0.01) else 0.0
    codec = ["-codec:a", "pcm_s16le"] if ext == "wav" else ["-codec:a", "libmp3lame", "-b:a", bitrate]
    tmp = out.with_name(out.stem + ".part" + out.suffix)
    if length > 0:
        chain.append("apad")
    post = f"volume={fx.gain:.1f}dB" if fx.gain else "anull"
    if fx.reverb > 0.01:
        graph = room_reverb(f"[0:a]{','.join(chain)}", fx.reverb, 0.5, post, "out")
    else:
        graph = f"[0:a]{','.join(chain + [post])}[out]"
    _ffmpeg(
        "-i", str(source), "-filter_complex", graph, "-map", "[out]", *_cut(length + tail if length > 0 else None),
        "-ar", str(SR), "-ac", "2", *codec, str(tmp),
    )
    tmp.replace(out)
    if source != raw:
        source.unlink(missing_ok=True)
    return out


def loudness(p: Path) -> float | None:
    """Integrated loudness (LUFS, EBU R128) of a file, or None for silence / an unreadable file."""
    res = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostats", "-i", str(p), "-af", "ebur128=framelog=quiet", "-f", "null", "-"],
        capture_output=True,
        text=True,
    )
    found = re.findall(r"I:\s+(-?[\d.]+) LUFS", res.stderr)
    if not found:
        return None
    value = float(found[-1])
    return value if value > -70 else None


# «Свести» with polish: the voice sits this much above the beat, and the song ends at this loudness
# (about what streaming rap and pop is mastered to).
VOICE_OVER_BEAT_LU = 1.5
MASTER_LUFS = -10.0


def _bus(inputs: list[tuple[Path, float, float]], dst: Path) -> Path:
    """Files (path, start seconds, volume) summed into one WAV, for measuring."""
    args: list[str] = []
    chains: list[str] = []
    for i, (p, start, v) in enumerate(inputs):
        args += ["-i", str(p)]
        ms = max(0, int(round(start * 1000)))
        chains.append(f"[{i}:a]adelay={ms}|{ms},volume={v:.3f}[a{i}]")
    labels = "".join(f"[a{i}]" for i in range(len(inputs)))
    chains.append(f"{labels}amix=inputs={len(inputs)}:normalize=0:dropout_transition=0[out]")
    _ffmpeg(*args, "-filter_complex", ";".join(chains), "-map", "[out]", "-ar", str(SR), "-codec:a", "pcm_s16le", str(dst))
    return dst


def voice_gain(beat: list[tuple[Path, float]], takes: list[tuple[Path, float, float]], work: Path) -> float:
    """dB to add to the takes so the voice sits VOICE_OVER_BEAT_LU above the beat (-9..+12)."""
    beat_on = [(p, 0.0, v) for p, v in beat if v > 0]
    takes_on = [t for t in takes if t[2] > 0]
    if not beat_on or not takes_on:
        return 0.0
    b = loudness(_bus(beat_on, work / "beat-bus.wav"))
    v = loudness(_bus(takes_on, work / "voice-bus.wav"))
    (work / "beat-bus.wav").unlink(missing_ok=True)
    (work / "voice-bus.wav").unlink(missing_ok=True)
    if b is None or v is None:
        return 0.0
    return max(-9.0, min(12.0, b + VOICE_OVER_BEAT_LU - v))


def mix(
    beat: list[tuple[Path, float]],
    takes: list[tuple[Path, float, float]],
    dst: Path,
    bitrate: str,
    master: bool = True,
    polish: bool = False,
) -> Path:
    """Beat stems (path, volume) and rendered takes (path, start seconds, volume) into one file.
    The length is the beat's, or the last take's end without a beat.
    polish («Свести» in the app): the voice is levelled against the beat and the song is brought up
    to MASTER_LUFS, so a take recorded quietly on a phone still comes out loud and on top."""
    if polish:
        g = 10 ** (voice_gain(beat, takes, dst.parent) / 20)
        takes = [(p, start, min(4.0, v * g)) for p, start, v in takes]
    inputs: list[Path] = []
    chains: list[str] = []
    for p, v in beat:
        if v <= 0:
            continue
        i = len(inputs)
        inputs.append(p)
        chains.append(f"[{i}:a]volume={v:.3f}[a{i}]")
    for p, start, v in takes:
        if v <= 0:
            continue
        i = len(inputs)
        inputs.append(p)
        ms = max(0, int(round(start * 1000)))
        chains.append(f"[{i}:a]adelay={ms}|{ms},volume={v:.3f}[a{i}]")
    if not inputs:
        raise UserError("Нечего сводить: все дорожки и дубли выключены")
    labels = "".join(f"[a{i}]" for i in range(len(inputs)))
    post = ["alimiter=limit=0.95"]
    if master:
        post.insert(0, "acompressor=threshold=0.25:ratio=2:attack=20:release=200")
    chains.append(f"{labels}amix=inputs={len(inputs)}:normalize=0:dropout_transition=0,{','.join(post)}[out]")
    if beat:
        length = probe_seconds(beat[0][0])
    else:
        length = max((start + (probe_seconds(p) or 0) for p, start, _ in takes), default=None)
    args: list[str] = []
    for p in inputs:
        args += ["-i", str(p)]
    codec = ["-codec:a", "pcm_s16le"] if dst.suffix == ".wav" else ["-codec:a", "libmp3lame", "-b:a", bitrate]
    if not polish:
        _ffmpeg(*args, "-filter_complex", ";".join(chains), "-map", "[out]", *_cut(length), "-ar", str(SR), *codec, str(dst))
        return dst
    # Mix to WAV, measure, then bring the whole song up to MASTER_LUFS under a -1 dB ceiling.
    tmp = dst.with_name(dst.stem + ".pre.wav")
    _ffmpeg(*args, "-filter_complex", ";".join(chains), "-map", "[out]", *_cut(length), "-ar", str(SR), "-codec:a", "pcm_s16le", str(tmp))
    level = loudness(tmp)
    gain = max(-6.0, min(9.0, MASTER_LUFS - level)) if level is not None else 0.0
    _ffmpeg("-i", str(tmp), "-af", f"volume={gain:.2f}dB,alimiter=limit=0.89:attack=3:release=60:level=0", "-ar", str(SR), *codec, str(dst))
    tmp.unlink(missing_ok=True)
    return dst
