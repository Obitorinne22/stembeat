"""Video clips for TikTok / Reels: a small job list next to the split jobs.

POST /jobs/{id}/video starts a render in the background and answers at once; the app polls
GET /videos/{vid} for progress and then downloads GET /videos/{vid}.mp4. Renders run one at a time
(a PC also splits tracks). In the cloud the picture is rendered in its own CPU container
(`remote_render`, set by modal_app.py); the mix and the cut stay here, next to the stems.
"""

from __future__ import annotations

import logging
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Callable, Iterator

from . import audio, video
from .config import settings

log = logging.getLogger("uvicorn.error")

# Cloud: (audio clip bytes, cover bytes or None, VideoMeta as dict) -> yields
# ("progress", 0..1) then ("done", mp4 bytes) or ("error", text).
remote_render: Callable[[bytes, bytes | None, dict], Iterator[tuple]] | None = None

KEEP_SECONDS = 6 * 3600  # finished videos are downloaded right away; old ones are cleaned up


@dataclass
class Clip:
    id: str
    owner_id: str
    status: str = "queued"  # queued | running | done | failed
    progress: float = 0.0
    error: str | None = None
    created: float = 0.0

    def info(self) -> dict:
        d = asdict(self)
        d.pop("created")
        d.pop("owner_id")
        d["progress"] = round(self.progress, 3)
        return d


_clips: dict[str, Clip] = {}
_lock = threading.Lock()
_pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="video")


def folder() -> Path:
    d = settings.data_dir / "videos"
    d.mkdir(parents=True, exist_ok=True)
    return d


def path(clip_id: str) -> Path:
    return folder() / f"{clip_id}.mp4"


def get(clip_id: str) -> Clip | None:
    with _lock:
        return _clips.get(clip_id)


def _cleanup() -> None:
    now = time.time()
    with _lock:
        old = [c.id for c in _clips.values() if now - c.created > KEEP_SECONDS]
        for cid in old:
            _clips.pop(cid, None)
    for cid in old:
        path(cid).unlink(missing_ok=True)


def start(
    stems: dict[str, tuple[Path, float]],
    fx: audio.Fx | None,
    meta: video.VideoMeta,
    length: float,
    cover: bytes | None,
    owner_id: str,
) -> Clip:
    _cleanup()
    clip = Clip(id=uuid.uuid4().hex[:12], owner_id=owner_id, created=time.time())
    with _lock:
        _clips[clip.id] = clip
    _pool.submit(_run, clip, stems, fx, meta, length, cover)
    return clip


def _run(clip: Clip, stems, fx, meta: video.VideoMeta, length: float, cover: bytes | None) -> None:
    work = folder() / f"{clip.id}-work"
    work.mkdir(exist_ok=True)
    try:
        clip.status = "running"
        clip.progress = 0.02
        full = audio.mix(stems, work / "mix.wav", settings.mp3_bitrate, fx)
        tempo = fx.tempo if fx else 1.0
        # The app sends the start in the track's own time; with Темп the mix is shorter or longer.
        meta.start = max(0.0, meta.start / (tempo or 1.0))
        if meta.bpm:
            meta.bpm *= tempo or 1.0
        clip_wav = video.cut_audio(full, work / "clip.wav", meta.start, length)
        clip.progress = 0.08

        def step(p: float) -> None:
            clip.progress = 0.08 + 0.9 * max(0.0, min(1.0, p))

        out = path(clip.id)
        if remote_render:
            gen = remote_render(clip_wav.read_bytes(), cover, asdict(meta))
            for event in gen:
                if event[0] == "progress":
                    step(float(event[1]))
                elif event[0] == "error":
                    raise audio.UserError(str(event[1]))
                elif event[0] == "done":
                    out.write_bytes(event[1])
                    break
            else:
                raise RuntimeError("облако не вернуло видео")
        else:
            video.render(clip_wav, out, meta, cover, step)
        clip.progress = 1.0
        clip.status = "done"
    except audio.UserError as e:
        clip.status, clip.error = "failed", str(e)
    except Exception as e:  # noqa: BLE001 - shown in the app as a reason
        log.exception("video %s failed", clip.id)
        clip.status, clip.error = "failed", f"Не удалось собрать видео ({type(e).__name__})"
    finally:
        for f in work.glob("*"):
            f.unlink(missing_ok=True)
        work.rmdir()
