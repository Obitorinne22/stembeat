"""StemBeat API: upload a track, split it into 4 stems with Demucs, return stems + BPM + key.

Endpoints
  POST   /jobs                       multipart file (audio, or a video: its sound is used) [+ quality=fast|clean|best] -> JobInfo
  GET    /jobs/{id}                  -> JobInfo (poll every ~1.5 s)
  DELETE /jobs/{id}                  cancel + delete files
  GET    /jobs/{id}/stems/{stem}.mp3 -> audio/mpeg; ?pitch=&reverb=&echo=&filter= renders Тон/Эффекты
  GET    /jobs/{id}/peaks            -> {"hop": s, "stems": {stem: [0..100, ...]}} loudness per stem (DJ waves)
  POST   /jobs/{id}/mix              {"volumes": {...}, "format", "fx": {...}} -> the mixed file
  POST   /takes                      multipart vocal take (Студия) -> {"id", "duration"}
  GET    /takes/{id}.mp3             ?trim_start=&trim_end=&job_id=&<VocalFx> -> the take with effects
  POST   /studio/mix                 {"job_id", "volumes", "takes": [...], "format"} -> beat + vocals
  POST   /jobs/{id}/video            multipart: options (JSON VideoRequest) + optional cover -> {"id", "status", ...}
  GET    /videos/{vid}               -> {"id", "status", "progress", "error"} (poll)
  GET    /videos/{vid}.mp4           -> the vertical video for TikTok / Reels
  POST   /scene/check                multipart file + kind [+ based_on] -> fingerprint check, upload, signed receipt
  POST   /interest/pro               {"source"} «Хочу Pro» tapped (Pro is not on sale yet)
  GET    /interest/pro               staff only: how many people want Pro
  GET    /health
"""

from __future__ import annotations

import json
import logging
import shutil
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from pydantic import BaseModel, Field

from starlette.datastructures import UploadFile
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import audio, clips, janitor, scene_check, speech, video, vocal
from .auth import LEGACY_USER_ID, Principal, ip_hash, principal_of, require_user
from .guard import GuardMiddleware
from .entitlements import is_pro_user, is_pro_user_sync, is_staff_user
from .config import settings
from .jobs import QUALITIES, STEMS, JobInfo, store
from .worker import worker
from . import usage
from .usage import ActiveJobLimit, DailyLimit, IpLimit, QuotaExceeded


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    # Tracks split before a restart keep working: without this their stems answered 404.
    restored = store.restore(settings.data_dir, LEGACY_USER_ID if settings.legacy_clients else None)
    usage.release_stale()
    clips.restore()
    if restored:
        logging.getLogger("uvicorn.error").info("StemBeat: restored %d tracks", restored)
    worker.start()
    # Uploads that were queued or splitting when the server stopped continue instead of vanishing.
    resumed = worker.resume_pending()
    if resumed:
        logging.getLogger("uvicorn.error").info("StemBeat: resumed %d unfinished splits", resumed)
    janitor.start()
    yield


# No public API browser in the cloud: the schema helps nobody but people probing the server.
_docs = {} if not settings.cloud else {"docs_url": None, "redoc_url": None, "openapi_url": None}
app = FastAPI(title="StemBeat API", version="0.2.0", lifespan=lifespan, **_docs)
app.add_middleware(CORSMiddleware, allow_origins=list(settings.cors_origins), allow_methods=["GET", "POST", "DELETE"], allow_headers=["Authorization", "Content-Type"])
# Added last = runs first: size caps, rate limits and the kill switch before anything is parsed.
app.add_middleware(GuardMiddleware)

ALLOWED_EXT = {".mp3", ".m4a", ".aac", ".wav", ".flac", ".ogg", ".opus"}
# A clip from the gallery or a concert recording: ffmpeg takes its sound, the picture is dropped.
VIDEO_EXT = {".mp4", ".mov", ".m4v", ".webm", ".mkv", ".3gp", ".avi"}


def _owned_job(job_id: str, user_id: str):
    """Return a job only to its owner; hide foreign and legacy resources behind 404."""
    job = store.get(job_id)
    if not job or job.owner_id != user_id:
        raise HTTPException(404, "Задача не найдена")
    return job


def _require_take_owner(take_dir: Path, user_id: str) -> None:
    """Legacy takes without owner metadata are not accessible after auth is enabled."""
    try:
        metadata = json.loads((take_dir / "owner.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        metadata = {}
    # Transition mode: takes recorded by old builds (no owner.json) stay theirs.
    owner = metadata.get("owner_id") or (LEGACY_USER_ID if settings.legacy_clients else None)
    if owner != user_id:
        raise HTTPException(404, "Дубль не найден")


async def _form(request: Request, max_files: int = 1):
    """The multipart form, parsed only now: after authentication (FastAPI parses File/Form
    parameters before dependencies run, which let anyone upload before being refused)."""
    try:
        return await request.form(max_files=max_files, max_fields=10, max_part_size=256 * 1024)
    except StarletteHTTPException:
        raise  # e.g. 413 from the guard's body counter
    except Exception as e:  # noqa: BLE001 - malformed body
        raise HTTPException(400, "Не удалось прочитать загрузку") from e


def _upload(form, name: str) -> UploadFile | None:
    value = form.get(name)
    return value if isinstance(value, UploadFile) else None


def _text(form, name: str, default: str) -> str:
    value = form.get(name)
    return value if isinstance(value, str) else default


async def _is_pro(principal: Principal) -> bool:
    if settings.auth_disabled:
        return True
    if principal.legacy or principal.anonymous:
        return False  # guests and old builds are always Free
    return await is_pro_user(principal.user_id)


def _is_pro_sync(principal: Principal) -> bool:
    if settings.auth_disabled:
        return True
    if principal.legacy or principal.anonymous:
        return False
    return is_pro_user_sync(principal.user_id)


class InterestRequest(BaseModel):
    source: str = Field(default="pro", max_length=40)


@app.post("/interest/pro")
def pro_interest(req: InterestRequest, request: Request, user_id: str = Depends(require_user)) -> dict:
    """Counts who taps «Хочу Pro» and from where (limit, wav, quality, ...): the demand signal."""
    principal = principal_of(request, user_id)
    who = principal.quota_key  # old builds: per network, never the raw address
    usage.record_pro_interest(who, req.source, principal.anonymous or principal.legacy)
    return {"ok": True}


@app.get("/interest/pro")
async def pro_interest_summary(user_id: str = Depends(require_user)) -> dict:
    if not await is_staff_user(user_id):
        raise HTTPException(404, "Not found")
    return usage.pro_interest_summary()


@app.get("/health")
def health() -> dict:
    return {
        "ok": True,
        "queue": worker.queue_size(),
        "model": settings.model,
        "cloud": settings.cloud,
        "qualities": list(QUALITIES),
    }


@app.post("/jobs", response_model=JobInfo)
async def create_job(request: Request, user_id: str = Depends(require_user)) -> JobInfo:
    principal = principal_of(request, user_id)
    if worker.queue_size() >= settings.max_queue_size:
        raise HTTPException(503, "Очередь обработки заполнена. Попробуй позже.", headers={"Retry-After": "30"})
    form = await _form(request)
    try:
        return await _create_job(form, principal)
    finally:
        await form.close()


async def _create_job(form, principal: Principal) -> JobInfo:
    user_id = principal.user_id
    file = _upload(form, "file")
    if file is None:
        raise HTTPException(422, "Нет файла")
    quality = _text(form, "quality", "fast")
    if quality not in QUALITIES:
        raise HTTPException(422, "Качество: fast, clean или best")
    is_pro = await _is_pro(principal)
    ext = Path(file.filename or "").suffix.lower()
    if ext not in ALLOWED_EXT | VIDEO_EXT:
        raise HTTPException(415, "Поддерживаются MP3, M4A, WAV, FLAC, OGG и видео MP4, MOV")
    video = ext in VIDEO_EXT
    limit = settings.max_video_upload_bytes if video else settings.max_upload_bytes

    job_id = uuid.uuid4().hex
    try:
        usage.reserve(
            job_id,
            principal.quota_key,
            "pro" if is_pro else "free",
            # Per-network cap only where accounts cost nothing: anonymous guests and old builds.
            ip_key=ip_hash(principal.ip) if principal.ip and (principal.anonymous or principal.legacy) else None,
        )
    except ActiveJobLimit as e:
        raise HTTPException(429, str(e), headers={"Retry-After": "30"}) from e
    except (QuotaExceeded, IpLimit) as e:
        retry_after = max(1, int(e.reset_at - time.time()))
        raise HTTPException(429, str(e), headers={"Retry-After": str(retry_after)}) from e
    except DailyLimit as e:
        retry_after = max(1, int(e.reset_at - time.time()))
        raise HTTPException(503, str(e), headers={"Retry-After": str(retry_after)}) from e

    job_dir = settings.data_dir / job_id
    src = job_dir / f"source{ext}"
    try:
        job_dir.mkdir(parents=True)
        size = 0
        with src.open("wb") as out:
            while chunk := await file.read(1 << 20):
                size += len(chunk)
                if size > limit:
                    raise HTTPException(413, f"{'Видео' if video else 'Файл'} больше {limit // (1024 * 1024)} МБ")
                out.write(chunk)
    except Exception:
        usage.release(job_id)
        shutil.rmtree(job_dir, ignore_errors=True)
        raise

    job = store.create(job_id, src, user_id, quality)  # type: ignore[arg-type]
    job.save()  # queued work survives a restart (worker.resume_pending)
    if not worker.submit(job_id):
        usage.release(job_id)
        store.delete(job_id)
        shutil.rmtree(job_dir, ignore_errors=True)
        raise HTTPException(503, "Очередь обработки заполнена. Попробуй позже.", headers={"Retry-After": "30"})
    return job.info()


SCENE_EXT = {".mp3": "mp3", ".wav": "wav", ".m4a": "m4a", ".mp4": "m4a", ".aac": "aac"}


@app.post("/scene/check")
async def scene_check_upload(request: Request, user_id: str = Depends(require_user)) -> dict:
    """Before a post goes on «Сцена»: fingerprint, compare with «Сцена», upload, sign a receipt
    (app/scene_check.py). Needs a real account: the upload is made with the caller's token."""
    principal = principal_of(request, user_id)
    if principal.legacy or principal.anonymous or settings.auth_disabled:
        raise HTTPException(401, "Войди в аккаунт, чтобы выкладывать на Сцену")
    if not settings.supabase_url or not settings.supabase_anon_key:
        raise HTTPException(503, "Сцена не настроена на сервере")
    token = (request.headers.get("authorization") or "").partition(" ")[2]
    form = await _form(request)
    try:
        file = _upload(form, "file")
        if file is None:
            raise HTTPException(422, "Нет файла")
        kind = _text(form, "kind", "own")
        if kind not in scene_check.KINDS:
            raise HTTPException(422, "Неизвестная отметка о правах")
        based_on = _text(form, "based_on", "") or None
        ext = SCENE_EXT.get(Path(file.filename or "").suffix.lower())
        if ext is None:
            raise HTTPException(415, "Поддерживаются MP3, WAV, M4A и AAC")
        data = bytearray()
        while chunk := await file.read(1 << 20):
            data.extend(chunk)
            if len(data) > settings.max_scene_upload_bytes:
                raise HTTPException(413, "Файл слишком большой (до 50 МБ)")
    finally:
        await form.close()
    work = settings.data_dir / "scene" / uuid.uuid4().hex
    work.mkdir(parents=True, exist_ok=True)
    src = work / f"source.{ext}"
    src.write_bytes(data)
    try:
        return await run_in_threadpool(
            scene_check.check,
            user_id=user_id, token=token, src=src, data=bytes(data), ext=ext, kind=kind, based_on=based_on,
        )
    except scene_check.CheckError as e:
        raise HTTPException(e.status, e.detail) from e
    finally:
        shutil.rmtree(work, ignore_errors=True)


@app.get("/jobs/{job_id}", response_model=JobInfo)
def get_job(job_id: str, user_id: str = Depends(require_user)) -> JobInfo:
    job = _owned_job(job_id, user_id)
    if not job:
        raise HTTPException(404, "Задача не найдена")
    return job.info()


@app.delete("/jobs/{job_id}")
def delete_job(job_id: str, user_id: str = Depends(require_user)) -> dict:
    job = _owned_job(job_id, user_id)
    if not job:
        raise HTTPException(404, "Задача не найдена")
    job.cancelled = True
    usage.release(job_id)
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
    user_id: str = Depends(require_user),
) -> FileResponse:
    name, _, ext = stem_file.partition(".")
    if name not in STEMS or ext != "mp3":
        raise HTTPException(404, "Нет такой дорожки")
    job = _owned_job(job_id, user_id)
    if name not in job.stems_ready:
        raise HTTPException(404, "Дорожка ещё не готова")
    path = settings.data_dir / job_id / "stems" / f"{name}.mp3"
    fx = audio.Fx(pitch=pitch, reverb=reverb, echo=echo, filter=filter, bpm=job.bpm)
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


@app.get("/jobs/{job_id}/peaks")
def get_peaks(job_id: str, hop: float = audio.PEAK_HOP, user_id: str = Depends(require_user)) -> dict:
    """Loudness of each stem every `hop` seconds, for the DJ console's coloured waveforms. Cached.

    The console asks for a fine hop (10 ms) so the zoomed-in wave shows single hits.
    """
    import json

    job = _owned_job(job_id, user_id)
    if job.status != "done":
        raise HTTPException(404, "Трек ещё не разделён")
    hop = min(0.1, max(0.01, hop))
    default = abs(hop - audio.PEAK_HOP) < 1e-6
    cache = settings.data_dir / job_id / ("peaks.json" if default else f"peaks-{round(hop * 1000)}ms.json")
    if cache.exists():
        return json.loads(cache.read_text())
    stems_dir = settings.data_dir / job_id / "stems"
    out = {"hop": hop, "stems": {}}
    for name in job.stems_ready:
        try:
            out["stems"][name] = audio.peaks(stems_dir / f"{name}.mp3", hop)
        except Exception as e:  # a broken stem should not take the whole console down
            logging.getLogger("uvicorn.error").warning("peaks failed for %s/%s: %s", job_id, name, e)
            out["stems"][name] = []
    cache.write_text(json.dumps(out))
    return out


class FxRequest(BaseModel):
    pitch: int = 0
    reverb: float = 0.0
    echo: float = 0.0
    filter: float = 0.5
    limit: float = 0.6
    normalize: bool = False
    tempo: float = 1.0
    # «Эквалайзер»: {"gains": [10 x dB], "trim": dB}; None = off.
    eq: dict | None = None


class MixRequest(BaseModel):
    volumes: dict[str, float] = Field(default_factory=dict)
    format: str = "mp3"
    fx: FxRequest | None = None


@app.post("/jobs/{job_id}/mix")
def mix_job(job_id: str, req: MixRequest, request: Request, user_id: str = Depends(require_user)) -> FileResponse:
    """Export: the user's mix (after mute/solo) as one file to save or share."""
    if req.format not in ("mp3", "wav"):
        raise HTTPException(400, "Формат: mp3 или wav")
    job = _owned_job(job_id, user_id)
    if req.format == "wav" and not _is_pro_sync(principal_of(request, user_id)):
        raise HTTPException(403, "Экспорт WAV доступен в Pro")
    if job.status != "done":
        raise HTTPException(404, "Трек ещё не готов")
    stems_dir = settings.data_dir / job_id / "stems"
    stems = {
        s: (stems_dir / f"{s}.mp3", max(0.0, min(1.5, float(req.volumes.get(s, 1.0)))))
        for s in STEMS
    }
    out = settings.data_dir / job_id / f"mix-{uuid.uuid4().hex[:8]}.{req.format}"
    try:
        fx = audio.Fx(**req.fx.model_dump(), bpm=job.bpm) if req.fx else None
        audio.mix(stems, out, settings.mp3_bitrate, fx)
    except audio.UserError as e:
        raise HTTPException(400, str(e)) from e
    media = "audio/wav" if req.format == "wav" else "audio/mpeg"
    return FileResponse(out, media_type=media, filename=f"stembeat.{req.format}")


# ------------------------------------------------------------------ Студия: vocal takes

TAKE_EXT = ALLOWED_EXT | {".caf", ".3gp", ".webm", ".mp4"}


def _take_dir(take_id: str) -> Path:
    if not take_id.isalnum() or len(take_id) > 40:
        raise HTTPException(404, "Дубль не найден")
    return settings.data_dir / "takes" / take_id


@app.post("/takes")
async def create_take(request: Request, user_id: str = Depends(require_user)) -> dict:
    """A vocal take recorded on the phone. Kept as mono WAV; effects are rendered on request."""
    form = await _form(request)
    try:
        file = _upload(form, "file")
        if file is None:
            raise HTTPException(422, "Нет файла")
        return await _create_take(file, user_id)
    finally:
        await form.close()


async def _create_take(file: UploadFile, user_id: str) -> dict:
    ext = Path(file.filename or "").suffix.lower() or ".m4a"
    if ext not in TAKE_EXT:
        raise HTTPException(415, "Неизвестный формат записи")
    take_id = uuid.uuid4().hex
    d = _take_dir(take_id)
    d.mkdir(parents=True)
    src = d / f"source{ext}"
    size = 0
    with src.open("wb") as out:
        while chunk := await file.read(1 << 20):
            size += len(chunk)
            if size > settings.max_upload_bytes:
                out.close()
                shutil.rmtree(d, ignore_errors=True)
                raise HTTPException(413, "Запись больше 60 МБ")
            out.write(chunk)
    try:
        seconds = vocal.prepare(src, d / "take.wav")
        if seconds > settings.max_duration_sec:
            shutil.rmtree(d, ignore_errors=True)
            raise HTTPException(413, f"Запись длиннее {settings.max_duration_sec // 60} минут")
        (d / "owner.json").write_text(json.dumps({"owner_id": user_id}), encoding="utf-8")
    except audio.UserError as e:
        shutil.rmtree(d, ignore_errors=True)
        raise HTTPException(400, "Не удалось прочитать запись") from e
    except OSError as e:
        shutil.rmtree(d, ignore_errors=True)
        raise HTTPException(500, "Не удалось сохранить запись") from e
    return {"id": take_id, "duration": seconds}


def _job_meta(job_id: str | None, key: str | None, user_id: str) -> tuple[float | None, str | None]:
    """The beat's tempo (echo in time) and key («Автотюн» notes). The app sends the key itself when
    the beat is transposed with «Тон»."""
    job = _owned_job(job_id, user_id) if job_id else None
    return (job.bpm if job else None), (key or (job.key if job else None))


@app.get("/takes/{take_file}")
def get_take(
    take_file: str,
    trim_start: float = 0.0,
    trim_end: float | None = None,
    job_id: str | None = None,
    key: str | None = None,
    fx: vocal.VocalFx = Depends(),
    user_id: str = Depends(require_user),
) -> FileResponse:
    take_id, _, ext = take_file.partition(".")
    if ext != "mp3":
        raise HTTPException(404, "Дубль не найден")
    d = _take_dir(take_id)
    _require_take_owner(d, user_id)
    if not (d / "take.wav").exists():
        raise HTTPException(404, "Дубль не найден на сервере")
    bpm, key = _job_meta(job_id, key, user_id)
    take = vocal.Take(id=take_id, trim_start=max(0.0, trim_start), trim_end=trim_end, fx=fx)
    try:
        path = vocal.render(d, take, bpm, key, "mp3", settings.mp3_bitrate)
    except audio.UserError as e:
        raise HTTPException(500, str(e)) from e
    return FileResponse(path, media_type="audio/mpeg", filename="take.mp3")


class TranscribeRequest(BaseModel):
    trim_start: float = Field(0.0, ge=0)
    trim_end: float | None = Field(None, gt=0)
    # «ru», «en»…; empty = Whisper guesses.
    language: str | None = Field(None, max_length=5)
    # The lyrics typed so far: Whisper spells names and slang the way the artist writes them.
    hint: str = Field("", max_length=2000)


@app.post("/takes/{take_id}/transcribe")
def transcribe_take(take_id: str, req: TranscribeRequest, user_id: str = Depends(require_user)) -> dict:
    """«Распознать текст»: the take's words, a line per sung phrase, times from trim_start."""
    d = _take_dir(take_id)
    _require_take_owner(d, user_id)
    if not (d / "take.wav").exists():
        raise HTTPException(404, "Дубль не найден на сервере")
    try:
        speech.allow(user_id)
    except speech.TooMany as e:
        raise HTTPException(429, str(e)) from e
    try:
        return speech.transcribe(d / "take.wav", req.trim_start, req.trim_end, req.language, req.hint)
    except audio.UserError as e:
        raise HTTPException(500, str(e)) from e


class StudioMixRequest(BaseModel):
    job_id: str | None = None
    volumes: dict[str, float] = Field(default_factory=dict)
    takes: list[vocal.Take] = Field(default_factory=list)
    format: str = "mp3"
    key: str | None = None
    # Тон and Эффекты of the beat as heard in the app (tempo is not used: takes are placed in seconds).
    beat_fx: FxRequest | None = None
    # «Свести»: level the voice against the beat and master the song loud (vocal.mix polish).
    polish: bool = False


@app.post("/studio/mix")
def studio_mix(req: StudioMixRequest, request: Request, user_id: str = Depends(require_user)) -> FileResponse:
    """«Свести»: the beat (stems at the studio's volumes) with the vocal takes on top."""
    if req.format not in ("mp3", "wav"):
        raise HTTPException(400, "Формат: mp3 или wav")
    bpm, key = _job_meta(req.job_id, req.key, user_id)
    if req.job_id:
        _owned_job(req.job_id, user_id)
    for take in req.takes:
        _require_take_owner(_take_dir(take.id), user_id)
    if req.format == "wav" and not _is_pro_sync(principal_of(request, user_id)):
        raise HTTPException(403, "Экспорт WAV доступен в Pro")
    beat: list[tuple[Path, float]] = []
    if req.job_id:
        job = _owned_job(req.job_id, user_id)
        if job.status != "done":
            raise HTTPException(404, "Трек ещё не готов")
        fx = audio.Fx(**{**req.beat_fx.model_dump(), "tempo": 1.0}, bpm=job.bpm) if req.beat_fx else None
        if fx:
            fx.eq_in_color = True
        for s in STEMS:
            path = settings.data_dir / req.job_id / "stems" / f"{s}.mp3"
            if fx and fx.color():
                # The same cached files the app plays (GET /jobs/{id}/stems/...?pitch=...).
                cache = settings.data_dir / req.job_id / "fx"
                cache.mkdir(exist_ok=True)
                out = cache / f"{s}-{fx.color_key()}.mp3"
                if not out.exists():
                    audio.render_stem(path, out, fx, settings.mp3_bitrate)
                path = out
            beat.append((path, max(0.0, min(1.5, float(req.volumes.get(s, 1.0))))))
    takes: list[tuple[Path, float, float]] = []
    for t in req.takes:
        d = _take_dir(t.id)
        _require_take_owner(d, user_id)
        if not (d / "take.wav").exists():
            raise HTTPException(404, "Дубль не найден на сервере")
        try:
            path = vocal.render(d, t, bpm, key, "wav", settings.mp3_bitrate)
        except audio.UserError as e:
            raise HTTPException(500, str(e)) from e
        takes.append((path, t.start + t.trim_start, t.volume))
    out_dir = settings.data_dir / "studio"
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / f"mix-{uuid.uuid4().hex[:8]}.{req.format}"
    try:
        vocal.mix(beat, takes, out, settings.mp3_bitrate, polish=req.polish)
    except audio.UserError as e:
        raise HTTPException(400, str(e)) from e
    media = "audio/wav" if req.format == "wav" else "audio/mpeg"
    return FileResponse(out, media_type=media, filename=f"stembeat-studio.{req.format}")


# ------------------------------------------------------------------ Видео для TikTok / Reels


class VideoRequest(BaseModel):
    volumes: dict[str, float] = Field(default_factory=dict)
    fx: FxRequest | None = None
    start: float = 0.0  # seconds into the track
    length: float = 30.0  # 5..60 s
    title: str = ""
    label: str | None = None
    author: str | None = None
    wordmark: bool = True  # Pro: False, the video goes without the HELLA SOUND mark


MAX_COVER_BYTES = 8 * 1024 * 1024


@app.post("/jobs/{job_id}/video")
async def start_video(job_id: str, request: Request, user_id: str = Depends(require_user)) -> dict:
    """Starts rendering the vertical video of the user's mix; poll GET /videos/{vid}."""
    job = _owned_job(job_id, user_id)
    form = await _form(request)
    try:
        options = _text(form, "options", "{}")
        cover = _upload(form, "cover")
        cover_bytes = None
        if cover is not None:
            cover_bytes = await cover.read(MAX_COVER_BYTES + 1)
            if len(cover_bytes) > MAX_COVER_BYTES:
                cover_bytes = None  # too big for a cover: the video goes without it
    finally:
        await form.close()
    if job.status != "done":
        raise HTTPException(404, "Трек ещё не готов")
    try:
        req = VideoRequest.model_validate_json(options or "{}")
    except ValueError as e:
        raise HTTPException(400, "Неверные настройки видео") from e
    is_pro = await _is_pro(principal_of(request, user_id))
    stems_dir = settings.data_dir / job_id / "stems"
    volumes = {s: max(0.0, min(1.5, float(req.volumes.get(s, 1.0)))) for s in STEMS}
    if all(v <= 0 for v in volumes.values()):
        raise HTTPException(400, "Все дорожки выключены")
    stems = {s: (stems_dir / f"{s}.mp3", volumes[s]) for s in STEMS}
    fx = audio.Fx(**req.fx.model_dump(), bpm=job.bpm) if req.fx else None
    meta = video.VideoMeta(
        title=req.title.strip()[:120] or "Без названия",
        label=(req.label or "").strip()[:40] or None,
        author=(req.author or "").strip().lstrip("@")[:40] or None,
        bpm=job.bpm,
        key=job.key,
        beat_offset=job.beat_offset,
        mix=volumes,
        start=max(0.0, float(req.start)),
        wordmark=req.wordmark if is_pro else True
    )
    length = max(5.0, min(video.MAX_SECONDS, float(req.length)))
    try:
        return clips.start(stems, fx, meta, length, cover_bytes, owner_id=user_id).info()
    except clips.ClipQueueFull as e:
        raise HTTPException(429, str(e), headers={"Retry-After": "60"}) from e


def _clip_id(vid: str) -> str:
    if not vid.isalnum() or len(vid) > 40:
        raise HTTPException(404, "Видео не найдено")
    return vid


@app.get("/videos/{vid}.mp4")
def get_video_file(vid: str, user_id: str = Depends(require_user)) -> FileResponse:
    p = clips.path(_clip_id(vid))
    clip = clips.get(vid)
    if not clip or clip.owner_id != user_id or not p.exists() or clip.status != "done":
        raise HTTPException(404, "Видео не найдено")
    return FileResponse(p, media_type="video/mp4", filename="stembeat.mp4")


@app.get("/videos/{vid}")
def get_video(vid: str, user_id: str = Depends(require_user)) -> dict:
    clip = clips.get(_clip_id(vid))
    if not clip or clip.owner_id != user_id:
        raise HTTPException(404, "Видео не найдено, начни заново")
    return clip.info()
