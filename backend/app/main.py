"""StemBeat API: upload a track, split it into 4 stems with Demucs, return stems + BPM + key.

Endpoints
  POST   /jobs                       multipart file -> JobInfo
  GET    /jobs/{id}                  -> JobInfo (poll every ~1.5 s)
  DELETE /jobs/{id}                  cancel + delete files
  GET    /jobs/{id}/stems/{stem}.mp3 -> audio/mpeg; ?pitch=&reverb=&echo=&filter= renders Тон/Эффекты
  POST   /jobs/{id}/mix              {"volumes": {...}, "format", "fx": {...}} -> the mixed file
  GET    /health
"""

from __future__ import annotations

import logging
import shutil
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from pydantic import BaseModel, Field

from . import audio
from .config import settings
from .jobs import STEMS, JobInfo, store
from .worker import worker


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    # Tracks split before a restart keep working: without this their stems answered 404.
    restored = store.restore(settings.data_dir)
    if restored:
        logging.getLogger("uvicorn.error").info("StemBeat: restored %d split tracks", restored)
    worker.start()
    yield


app = FastAPI(title="StemBeat API", version="0.1.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

ALLOWED_EXT = {".mp3", ".m4a", ".aac", ".wav", ".flac", ".ogg", ".opus"}


@app.get("/health")
def health() -> dict:
    return {"ok": True, "queue": worker.queue_size(), "model": settings.model}


@app.post("/jobs", response_model=JobInfo)
async def create_job(file: UploadFile = File(...)) -> JobInfo:
    ext = Path(file.filename or "").suffix.lower()
    if ext not in ALLOWED_EXT:
        raise HTTPException(415, "Поддерживаются MP3, M4A, WAV, FLAC, OGG")

    job_id = uuid.uuid4().hex
    job_dir = settings.data_dir / job_id
    job_dir.mkdir(parents=True)
    src = job_dir / f"source{ext}"

    size = 0
    with src.open("wb") as out:
        while chunk := await file.read(1 << 20):
            size += len(chunk)
            if size > settings.max_upload_bytes:
                out.close()
                shutil.rmtree(job_dir, ignore_errors=True)
                raise HTTPException(413, "Файл больше 60 МБ")
            out.write(chunk)

    job = store.create(job_id, src)
    worker.submit(job_id)
    return job.info()


@app.get("/jobs/{job_id}", response_model=JobInfo)
def get_job(job_id: str) -> JobInfo:
    job = store.get(job_id)
    if not job:
        raise HTTPException(404, "Задача не найдена")
    return job.info()


@app.delete("/jobs/{job_id}")
def delete_job(job_id: str) -> dict:
    job = store.get(job_id)
    if not job:
        raise HTTPException(404, "Задача не найдена")
    job.cancelled = True
    store.delete(job_id)
    shutil.rmtree(settings.data_dir / job_id, ignore_errors=True)
    return {"ok": True}


@app.get("/jobs/{job_id}/stems/{stem_file}")
def get_stem(
    job_id: str,
    stem_file: str,
    pitch: int = 0,
    reverb: float = 0.0,
    echo: float = 0.0,
    filter: float = 0.5,
    high: float = 0.5,
    low: float = 0.5,
    pan: float = 0.5,
) -> FileResponse:
    name, _, ext = stem_file.partition(".")
    if name not in STEMS or ext != "mp3":
        raise HTTPException(404, "Нет такой дорожки")
    job = store.get(job_id)
    if not job or name not in job.stems_ready:
        raise HTTPException(404, "Дорожка ещё не готова")
    path = settings.data_dir / job_id / "stems" / f"{name}.mp3"
    fx = audio.Fx(pitch=pitch, reverb=reverb, echo=echo, filter=filter, bpm=job.bpm, high=high, low=low, pan=pan)
    if fx.any():
        cache = settings.data_dir / job_id / "fx"
        cache.mkdir(exist_ok=True)
        out = cache / f"{name}-{fx.color_key()}.mp3"
        if not out.exists():
            try:
                audio.render_stem(path, out, fx, settings.mp3_bitrate)
            except audio.UserError as e:
                raise HTTPException(500, str(e)) from e
        path = out
    return FileResponse(path, media_type="audio/mpeg", filename=f"{name}.mp3")


class FxRequest(BaseModel):
    pitch: int = 0
    reverb: float = 0.0
    echo: float = 0.0
    filter: float = 0.5
    limit: float = 0.6
    normalize: bool = False
    tempo: float = 1.0


class StripRequest(BaseModel):
    high: float = 0.5
    low: float = 0.5
    pan: float = 0.5


class MixRequest(BaseModel):
    volumes: dict[str, float] = Field(default_factory=dict)
    strips: dict[str, StripRequest] = Field(default_factory=dict)
    format: str = "mp3"
    fx: FxRequest | None = None


@app.post("/jobs/{job_id}/mix")
def mix_job(job_id: str, req: MixRequest) -> FileResponse:
    """Export: the user's mix (after mute/solo) as one file to save or share."""
    if req.format not in ("mp3", "wav"):
        raise HTTPException(400, "Формат: mp3 или wav")
    job = store.get(job_id)
    if not job or job.status != "done":
        raise HTTPException(404, "Трек ещё не готов")
    stems_dir = settings.data_dir / job_id / "stems"
    stems = {
        s: (stems_dir / f"{s}.mp3", max(0.0, min(1.5, float(req.volumes.get(s, 1.0)))))
        for s in STEMS
    }
    out = settings.data_dir / job_id / f"mix-{uuid.uuid4().hex[:8]}.{req.format}"
    try:
        fx = audio.Fx(**req.fx.model_dump(), bpm=job.bpm) if req.fx else None
        strips = {s: audio.strip_filters(**st.model_dump()) for s, st in req.strips.items() if s in STEMS}
        audio.mix(stems, out, settings.mp3_bitrate, fx, strips)
    except audio.UserError as e:
        raise HTTPException(400, str(e)) from e
    media = "audio/wav" if req.format == "wav" else "audio/mpeg"
    return FileResponse(out, media_type=media, filename=f"stembeat.{req.format}")
