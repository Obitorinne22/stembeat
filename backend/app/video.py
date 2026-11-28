"""Vertical video for TikTok / Reels / Shorts: the Hella Sound record spinning to the user's mix.

1080x1920, 30 fps, H.264 + AAC, up to 60 s. Same look as the app: near-black, the record with its
4-quarter stem label (or the cover), stem-colored glow that pulses on the track's beat, the title in
Oswald, a thin waveform and progress line, and the HELLA SOUND wordmark (red S).

Pillow draws the still layers (and one beat of the glow pulse) once; ffmpeg spins the record,
loops the pulse, draws the waveform and encodes.
Text sits inside the area TikTok and Reels leave free (their buttons cover the right edge and the
bottom ~20 % of the frame).
"""

from __future__ import annotations

import io
import math
import os
import re
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

from .audio import UserError

W, H = 1080, 1920
FPS = 30
VINYL = 820  # record diameter
CY = 760  # record centre (y)
GLOW = 1240  # glow layer size around the record
SPIN_SEC = 1.8  # one turn, as in the app while playing (33 1/3 rpm)
MAX_SECONDS = 60.0

FONTS = Path(os.getenv("STEMBEAT_FONTS") or Path(__file__).parent / "fonts")
STEMS = ("vocals", "drums", "bass", "other")
STEM_COLOR = {"vocals": "#FF4D8D", "drums": "#FFB020", "bass": "#7C5CFF", "other": "#3DD6FF"}
QUADRANT_START = {"vocals": -90, "drums": 0, "bass": 90, "other": 180}
BLOB_OFFSET = {"vocals": (0, -1), "drums": (1, 0), "bass": (0, 1), "other": (-1, 0)}
# Hella Sound palette (2026-11-26): toner black, paper white, one signal red; no neon glow.
BG = (10, 10, 10)
VINYL_BASE = (18, 18, 18)
VINYL_GROOVE = (26, 26, 26)
PAPER = (237, 235, 230)
RED = (227, 38, 43)
TEXT2 = (155, 152, 144)
NEON_GLOW = False  # the old stem-colored glow behind the record


@dataclass
class VideoMeta:
    title: str
    label: str | None = None  # «Бит», «Минус», «Свой микс»…
    author: str | None = None  # nickname without @
    bpm: float | None = None
    key: str | None = None
    beat_offset: float | None = None
    mix: dict[str, float] = field(default_factory=dict)  # 0..1.5 per stem: label quarters + glow
    start: float = 0.0  # where the clip starts in the track (for the beat phase)
    wordmark: bool = True  # HELLA SOUND on top; Pro videos go without it


def _font(name: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONTS / name), size)


def _rgb(hex_color: str) -> tuple[int, int, int]:
    h = hex_color.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def _level(meta: VideoMeta, stem: str) -> float:
    return max(0.0, min(1.0, float(meta.mix.get(stem, 1.0))))


# ------------------------------------------------------------------ still layers


def background(cover: Image.Image | None) -> Image.Image:
    """Near-black; with a cover, the cover blurred and dimmed far behind everything."""
    bg = Image.new("RGB", (W, H), BG)
    if cover is not None:
        c = ImageOps.fit(cover.convert("RGB"), (W // 4, H // 4), Image.LANCZOS)
        c = c.filter(ImageFilter.GaussianBlur(14)).resize((W, H), Image.BICUBIC)
        bg = Image.blend(bg, c, 0.32)
    # Fade to black at the top and the bottom so the text and the app buttons stay readable.
    shade = Image.new("L", (1, H))
    for y in range(H):
        t = y / H
        a = max(0.0, 1 - t / 0.18) * 0.7 + max(0.0, (t - 0.62) / 0.38) * 0.85
        shade.putpixel((0, y), int(255 * min(1.0, a)))
    black = Image.new("RGB", (W, H), BG)
    return Image.composite(black, bg, shade.resize((W, H)))


def glow(meta: VideoMeta) -> Image.Image:
    if not NEON_GLOW:
        return Image.new("RGBA", (GLOW // 4, GLOW // 4), (0, 0, 0, 0))
    """Four soft stem-colored blobs, each toward its quarter, as bright as the stem is loud."""
    s = GLOW // 4  # drawn small, blurred, scaled up by ffmpeg
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    r = VINYL / 4 * 0.56
    off = VINYL / 4 * 0.16
    for stem in STEMS:
        lvl = _level(meta, stem)
        if lvl < 0.02:
            continue
        blob = Image.new("RGBA", (s, s), (0, 0, 0, 0))
        d = ImageDraw.Draw(blob)
        cx = s / 2 + BLOB_OFFSET[stem][0] * off
        cy = s / 2 + BLOB_OFFSET[stem][1] * off
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(*_rgb(STEM_COLOR[stem]), int(140 * (0.35 + 0.65 * lvl))))
        img = Image.alpha_composite(img, blob.filter(ImageFilter.GaussianBlur(s * 0.07)))
    return img


def record(meta: VideoMeta, cover: Image.Image | None) -> Image.Image:
    """The disc: grooves, stem label (or the cover) and the hole. Drawn 2x and scaled down (smooth edges)."""
    k = 2
    n = VINYL * k
    c = n / 2
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse((0, 0, n - 1, n - 1), fill=(*VINYL_BASE, 255), outline=(*PAPER, 215), width=4 * k)
    label_r = n * 0.18
    gr = c - 10 * k
    while gr > label_r + 14 * k:
        d.ellipse((c - gr, c - gr, c + gr, c + gr), outline=(*VINYL_GROOVE, 255), width=k)
        gr -= 7 * k
    box = (c - label_r, c - label_r, c + label_r, c + label_r)
    if cover is not None:
        side = int(label_r * 2)
        art = ImageOps.fit(cover.convert("RGBA"), (side, side), Image.LANCZOS)
        mask = Image.new("L", (side, side), 0)
        ImageDraw.Draw(mask).ellipse((0, 0, side - 1, side - 1), fill=255)
        img.paste(art, (int(c - label_r), int(c - label_r)), mask)
    else:
        # Each quarter: a dim backing, filled from the centre with the stem's volume (area follows the fader).
        for stem in STEMS:
            a0 = QUADRANT_START[stem]
            # Opaque mix of the stem color over the disc (a translucent fill would cut a hole to the glow).
            dim = tuple(round(b + (s - b) * 0.15) for s, b in zip(_rgb(STEM_COLOR[stem]), VINYL_BASE))
            d.pieslice(box, a0, a0 + 90, fill=(*dim, 255))
            lvl = _level(meta, stem)
            if lvl > 0.005:
                rr = label_r * math.sqrt(lvl)
                d.pieslice((c - rr, c - rr, c + rr, c + rr), a0, a0 + 90, fill=(*_rgb(STEM_COLOR[stem]), 255))
    ring = label_r + 10 * k
    d.ellipse((c - ring, c - ring, c + ring, c + ring), outline=(255, 255, 255, 20), width=k)
    hole = n * 0.018
    d.ellipse((c - hole, c - hole, c + hole, c + hole), fill=(*BG, 255), outline=(255, 255, 255, 51), width=k)
    # Red needle mark at the rim, turning with the record (as on the app's platters).
    nw = 6 * k
    d.rounded_rectangle((c - nw, 8 * k, c + nw, 8 * k + n * 0.15), radius=nw, fill=(*RED, 255))
    return img.resize((VINYL, VINYL), Image.LANCZOS)


def _spaced(d: ImageDraw.ImageDraw, xy: tuple[float, float], text: str, font, fill, spacing: float, anchor_center=True):
    """Text with letter spacing (Oswald headings are tracked out in the app)."""
    widths = [d.textlength(ch, font=font) for ch in text]
    total = sum(widths) + spacing * max(0, len(text) - 1)
    x = xy[0] - total / 2 if anchor_center else xy[0]
    for ch, w in zip(text, widths):
        d.text((x, xy[1]), ch, font=font, fill=fill, anchor="ls")
        x += w + spacing
    return total


def _wrap(d: ImageDraw.ImageDraw, text: str, font, max_w: float, max_lines: int) -> list[str]:
    words = text.split()
    lines: list[str] = []
    cur = ""
    for w in words:
        nxt = f"{cur} {w}".strip()
        if d.textlength(nxt, font=font) <= max_w or not cur:
            cur = nxt
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        last = lines[-1]
        while last and d.textlength(last + "…", font=font) > max_w:
            last = last[:-1].rstrip()
        lines[-1] = last + "…"
    # A single word longer than the line: cut it.
    out = []
    for ln in lines:
        while d.textlength(ln, font=font) > max_w and len(ln) > 2:
            ln = ln[:-2] + "…"
        out.append(ln)
    return out


def foreground(meta: VideoMeta) -> Image.Image:
    """Wordmark on top, the still sheen over the record, title / author / BPM under it."""
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # Wordmark: HELLA SOUND, top centre, the S of SOUND in red (Free videos only).
    if meta.wordmark:
        mark = _font("Oswald_500Medium.ttf", 52)
        text = "HELLA SOUND"
        sp = 4
        widths = [d.textlength(ch, font=mark) for ch in text]
        x = W / 2 - (sum(widths) + sp * (len(text) - 1)) / 2
        for i, (ch, w) in enumerate(zip(text, widths)):
            d.text((x, 178), ch, font=mark, fill=(*(RED if i == 6 else PAPER), 255), anchor="ls")
            x += w + sp

    # Sheen: two soft diagonal light bands that stay still while the record turns under them.
    sheen = Image.new("L", (VINYL, VINYL), 0)
    sd = ImageDraw.Draw(sheen)
    grad = Image.new("L", (VINYL * 2, 1))
    for x in range(VINYL * 2):
        t = x / (VINYL * 2)
        v = max(0.0, 1 - abs(t - 0.3) / 0.12) * 0.12 + max(0.0, 1 - abs(t - 0.72) / 0.12) * 0.07
        grad.putpixel((x, 0), int(255 * v))
    grad = grad.resize((VINYL * 2, VINYL * 2)).rotate(-45, resample=Image.BICUBIC)
    grad = grad.crop((VINYL // 2, VINYL // 2, VINYL // 2 + VINYL, VINYL // 2 + VINYL))
    sd.ellipse((2, 2, VINYL - 3, VINYL - 3), fill=255)
    alpha = Image.composite(grad, Image.new("L", (VINYL, VINYL), 0), sheen)
    white = Image.new("RGBA", (VINYL, VINYL), (255, 255, 255, 0))
    white.putalpha(alpha)
    img.alpha_composite(white, (W // 2 - VINYL // 2, CY - VINYL // 2))

    # Title: Oswald uppercase, up to two lines.
    y = CY + VINYL // 2 + 150
    title_font = _font("Oswald_500Medium.ttf", 82)
    lines = _wrap(d, (meta.title or "Без названия").upper(), title_font, W - 200, 2)
    for ln in lines:
        _spaced(d, (W / 2, y), ln, title_font, (*PAPER, 255), 3)
        y += 92

    # Chip (preset) + author.
    sub_font = _font("Manrope_600SemiBold.ttf", 36)
    parts = []
    if meta.author:
        parts.append(f"@{meta.author}")
    if meta.label:
        parts.append(meta.label)
    if parts:
        d.text((W / 2, y + 4), " · ".join(parts), font=sub_font, fill=(*TEXT2, 255), anchor="ms")
        y += 58

    facts = []
    if meta.bpm:
        facts.append(f"{round(meta.bpm)} BPM")
    if meta.key:
        facts.append(meta.key.upper())
    if facts:
        num = _font("Manrope_700Bold.ttf", 30)
        _spaced(d, (W / 2, y + 4), "  ·  ".join(facts), num, (255, 255, 255, 170), 3)
    return img


# ------------------------------------------------------------------ ffmpeg


# A still picture decoded once and repeated in memory (re-reading a 1080x1920 PNG every frame was
# most of the render time).
HOLD = f"loop=loop=-1:size=1:start=0,setpts=N/{FPS}/TB"
PULSE_FRAMES = 16  # glow frames drawn per beat


def glow_frames(g: Image.Image, meta: VideoMeta, folder: Path) -> float:
    """One beat of the glow pulse as a short image sequence, started at the clip's beat phase.
    Returns the frame rate that makes the sequence last exactly one beat (ffmpeg loops it)."""
    bps = (meta.bpm if meta.bpm and meta.bpm > 40 else 92) / 60
    phase0 = ((meta.start - (meta.beat_offset or 0.0)) * bps) % 1
    alpha = g.getchannel("A")
    for i in range(PULSE_FRAMES):
        ph = (phase0 + i / PULSE_FRAMES) % 1
        k = 0.5 + 0.5 * math.exp(-5 * ph)  # kick-like: brightest on the beat, fading before the next
        f = g.copy()
        f.putalpha(alpha.point(lambda v, k=k: int(v * k)))
        f.save(folder / f"glow{i:02d}.png")
    return PULSE_FRAMES * bps


def _graph(seconds: float, glow_on: bool) -> str:
    gx, gy = W // 2 - GLOW // 2, CY - GLOW // 2
    vx, vy = W // 2 - VINYL // 2, CY - VINYL // 2
    wave_w, wave_h, wave_y = 860, 110, 1590
    bar_y = wave_y + wave_h + 26
    # The main picture stays yuv420p and each layer is blended straight into it (several times
    # faster than compositing in RGBA at 1080x1920).
    parts = [
        f"[0:v]format=yuv420p,{HOLD}[bg]",
        f"[2:v]format=rgba,{HOLD},rotate=a=t*2*PI/{SPIN_SEC}:c=none:ow=iw:oh=ih[disc]",
    ]
    if glow_on:
        parts += [
            f"[1:v]fps={FPS},scale={GLOW}:{GLOW}:flags=bicubic[glow]",
            f"[bg][glow]overlay={gx}:{gy}:format=yuv420:shortest=1[b1]",
        ]
    else:
        parts.append("[bg]null[b1]")
    parts += [
        f"[b1][disc]overlay={vx}:{vy}:format=yuv420[b2]",
        "[4:a]asplit=2[aout][awave]",
        f"[awave]showwaves=s={wave_w}x{wave_h}:mode=cline:rate={FPS}:colors=white:scale=sqrt:draw=full,format=rgba,"
        "colorchannelmixer=aa=0.55[wave]",
        f"[b2][wave]overlay={(W - wave_w) // 2}:{wave_y}:format=yuv420[b3]",
        f"color=c=white@0.16:s={wave_w}x4:r={FPS},format=rgba[track]",
        f"color=c=white:s={wave_w}x4:r={FPS},format=rgba[fill]",
        f"[track][fill]overlay=x='-{wave_w}+{wave_w}*t/{seconds:.3f}':y=0:shortest=1[bar]",
        f"[b3][bar]overlay={(W - wave_w) // 2}:{bar_y}:format=yuv420:shortest=1[b4]",
        f"[3:v]format=rgba,{HOLD}[fg]",
        "[b4][fg]overlay=0:0:format=yuv420:shortest=1,format=yuv420p[v]",
    ]
    return ";".join(parts)


def render(
    audio_clip: Path,
    out: Path,
    meta: VideoMeta,
    cover_bytes: bytes | None = None,
    on_progress: Callable[[float], None] | None = None,
) -> Path:
    """Render the video for an audio clip that is already cut to length (≤ 60 s)."""
    seconds = _probe(audio_clip)
    if not seconds:
        raise UserError("Не удалось прочитать звук для видео")
    seconds = min(seconds, MAX_SECONDS)
    cover = None
    if cover_bytes:
        try:
            cover = Image.open(io.BytesIO(cover_bytes))
            cover.load()
        except Exception:  # a broken cover should not stop the video
            cover = None
    with tempfile.TemporaryDirectory() as tmp:
        t = Path(tmp)
        background(cover).save(t / "bg.png")
        g = glow(meta)
        glow_fps = glow_frames(g, meta, t)
        record(meta, cover).save(t / "disc.png")
        foreground(meta).save(t / "fg.png")
        glow_on = g.getbbox() is not None
        cmd = [
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-nostats", "-progress", "pipe:1",
            "-framerate", str(FPS), "-i", str(t / "bg.png"),
            "-stream_loop", "-1", "-framerate", f"{glow_fps:.5f}", "-i", str(t / "glow%02d.png"),
            "-framerate", str(FPS), "-i", str(t / "disc.png"),
            "-framerate", str(FPS), "-i", str(t / "fg.png"),
            "-i", str(audio_clip),
            "-filter_complex", _graph(seconds, glow_on),
            "-map", "[v]", "-map", "[aout]",
            "-t", f"{seconds:.3f}",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-profile:v", "high", "-level", "4.1",
            "-pix_fmt", "yuv420p", "-r", str(FPS), "-g", str(FPS * 2),
            "-c:a", "aac", "-b:a", "192k", "-ar", "44100",
            "-movflags", "+faststart",
            str(out),
        ]
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        assert proc.stdout is not None
        for line in proc.stdout:
            m = re.match(r"out_time_us=(\d+)", line.strip())
            if m and on_progress:
                on_progress(min(1.0, int(m.group(1)) / 1e6 / seconds))
        err = proc.stderr.read() if proc.stderr else ""
        if proc.wait() != 0:
            raise UserError("Не удалось собрать видео") from RuntimeError(err[-800:])
    return out


def cut_audio(src: Path, dst: Path, start: float, length: float) -> Path:
    """The part of the mix that goes into the video, with short fades so it does not click."""
    length = max(3.0, min(MAX_SECONDS, length))
    total = _probe(src) or 0
    if total and start > total - 3:
        start = max(0.0, total - length)
    end = min(total, start + length) if total else start + length
    length = max(1.0, end - start)
    fade_out = max(0.0, length - 1.2)
    res = subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{start:.3f}", "-t", f"{length:.3f}",
            "-i", str(src), "-af", f"afade=t=in:d=0.25,afade=t=out:st={fade_out:.3f}:d=1.2",
            "-ac", "2", "-ar", "44100", str(dst),
        ],
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        raise UserError("Не удалось вырезать кусок трека") from RuntimeError(res.stderr[-500:])
    return dst


def _probe(p: Path) -> float | None:
    res = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)],
        capture_output=True,
        text=True,
    )
    try:
        return float(res.stdout.strip())
    except ValueError:
        return None
