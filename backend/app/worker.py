"""Single GPU worker: one track at a time, FIFO. Scale out with more containers behind a queue later."""

from __future__ import annotations

import logging
import queue
import threading
from pathlib import Path
from typing import Callable, Iterator

from .config import settings
from .jobs import STEMS, store
from . import audio, usage
from .audio import Cancelled

log = logging.getLogger("stembeat.worker")


class Worker:
    def __init__(self) -> None:
        self._q: queue.Queue[str] = queue.Queue(maxsize=settings.max_queue_size)
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._thread = threading.Thread(target=self._loop, name="stembeat-worker", daemon=True)
        self._thread.start()

    def submit(self, job_id: str) -> bool:
        try:
            self._q.put_nowait(job_id)
            return True
        except queue.Full:
            return False

    def queue_size(self) -> int:
        return self._q.qsize()

    def resume_pending(self) -> int:
        """Put jobs restored as queued/running back in line; those that do not fit fail clearly."""
        resumed = 0
        for job in store.pending():
            job.status, job.progress, job.stage = "queued", 0.0, "В очереди"
            if self.submit(job.id):
                resumed += 1
            else:
                job.status, job.stage = "failed", "Не получилось"
                job.error = "Сервер перезапустился и очередь переполнена. Загрузи трек ещё раз"
                usage.release(job.id)
                job.save()
        return resumed

    def _loop(self) -> None:
        while True:
            job_id = self._q.get()
            try:
                process(job_id)
            except Exception:  # noqa: BLE001 - keep the worker alive
                log.exception("job %s crashed", job_id)
            finally:
                self._q.task_done()


# Cloud (Modal): the GPU lives in another container. `remote_split` is set by modal_app.py to a
# generator that takes (source bytes, extension, quality) and yields ("progress", p, stage) events, then one
# ("done", meta, {stem: mp3 bytes}) or ("error", message). Without it the split runs right here.
remote_split: Callable[[bytes, str, str], Iterator[tuple]] | None = None
# Called after a finished job's files are written (Modal: commit the volume so they survive).
on_saved: Callable[[], None] | None = None

VIDEO_SUFFIXES = (".mp4", ".mov", ".m4v", ".webm", ".mkv", ".3gp", ".avi")


def split(job_dir: Path, source: Path, step: Callable[[float, str], None], quality: str = "fast") -> dict:
    """Source file -> stems/*.mp3 in `job_dir`. Returns duration, bpm, key, beat_offset.

    The same code runs on the PC (start-server.bat) and inside the cloud GPU container.
    quality: «fast» htdemucs, «clean» htdemucs with two shifted passes, «best» htdemucs_ft. The lead vocal step (backing voices into
    «Остальное») runs for «clean» / «best» only when settings.backing_to_beat is on: by default
    every voice stays in «Вокал», so muting it leaves no singing in the beat."""
    video = source.suffix.lower() in VIDEO_SUFFIXES
    step(0.03, "Достаём звук из видео" if video else "Слушаем трек")
    wav = audio.to_wav(source, job_dir / "input.wav")
    seconds = audio.duration(wav)
    if seconds > settings.max_duration_sec:
        raise audio.UserError(f"Трек длиннее {settings.max_duration_sec // 60} минут")

    step(0.08, "Считаем темп и тональность")
    # Tempo and key run on the CPU while Demucs splits (on the GPU when there is one).
    analysis: dict = {}

    def analyze() -> None:
        try:
            analysis["result"] = audio.analyze(wav)
        except Exception as e:  # noqa: BLE001
            analysis["error"] = e

    analyzer = threading.Thread(target=analyze, daemon=True)
    analyzer.start()

    stage_by_stem = {
        "vocals": "Вытаскиваем вокал",
        "drums": "Отделяем ударные",
        "bass": "Отделяем бас",
        "other": "Собираем остальное",
    }

    lead_only = quality in ("clean", "best") and settings.backing_to_beat
    model = settings.best_model if quality == "best" else settings.model
    # Demucs reports one 0..1 progress for the whole split; map it onto 10%..85% (..72% when the
    # lead vocal step follows: on a CPU it takes about a third of Demucs' time).
    span = 0.62 if lead_only else 0.75

    def on_separation(p: float) -> None:
        idx = min(int(p * len(STEMS)), len(STEMS) - 1)
        step(0.1 + span * p, stage_by_stem[STEMS[idx]])

    if quality == "clean":
        raw = audio.separate(wav, job_dir / "demucs", model, settings.device, on_separation, careful=True)
    else:
        raw = audio.separate(wav, job_dir / "demucs", model, settings.device, on_separation)
    if lead_only:
        step(0.1 + span, "Отделяем ведущий вокал")
        keep_lead_vocal(raw, lambda p: step(0.1 + span + (0.75 - span) * p, "Отделяем ведущий вокал"))
    analyzer.join()
    if "error" in analysis:
        raise analysis["error"]
    bpm, key, beat_offset = analysis["result"]

    stems_dir = job_dir / "stems"
    stems_dir.mkdir(exist_ok=True)
    for i, name in enumerate(STEMS):
        step(0.86 + 0.13 * i / len(STEMS), "Сохраняем дорожки")
        audio.to_mp3(raw[name], stems_dir / f"{name}.mp3", settings.mp3_bitrate)
    return {"duration": seconds, "bpm": bpm, "key": key, "beat_offset": beat_offset}


def keep_lead_vocal(raw: dict[str, Path], on_progress: Callable[[float], None]) -> bool:
    """Rewrites the Demucs stems in place: `vocals` keeps only the lead voice, the rest of what
    sings (backing vocals, ad-libs, a vocal sample in the beat) joins `other`. The four stems still
    sum to the original. False (stems untouched) when the lead model cannot run, e.g. a PC offline
    on its first «clean» track: the user still gets the plain split instead of an error."""
    import soundfile as sf

    from . import lead

    try:
        stems = {}
        sr = 44100
        for name in STEMS:
            data, sr = sf.read(str(raw[name]), dtype="float32", always_2d=True)
            stems[name] = data.T
        voice, rest = lead.split_lead(stems["vocals"], on_progress)
    except Cancelled:
        raise
    except Exception:  # noqa: BLE001 - a missing model must not cost the user the track
        log.exception("lead vocal step failed, keeping all vocals in «Вокал»")
        return False
    stems["vocals"] = voice
    stems["other"] = stems["other"] + rest
    # Same rule as audio.separate: one shared gain when a stem would clip, so the balance stays.
    peak = max(float(abs(x).max()) for x in stems.values())
    gain = 0.99 / peak if peak > 0.99 else 1.0
    for name in STEMS:
        sf.write(str(raw[name]), (stems[name] * gain).T, sr, subtype="FLOAT")
    return True


def _split_remote(job_dir: Path, source: Path, step: Callable[[float, str], None], quality: str = "fast") -> dict:
    assert remote_split is not None
    send = source
    if source.suffix.lower() in VIDEO_SUFFIXES:
        # Only the sound goes to the GPU: a clip can be 200 MB, its sound as FLAC a fraction of it.
        step(0.02, "Достаём звук из видео")
        send = audio.to_wav(source, job_dir / "sound.flac")
    step(0.03, "Запускаем разделение")
    gen = remote_split(send.read_bytes(), send.suffix.lower(), quality)
    try:
        for event in gen:
            if event[0] == "progress":
                step(float(event[1]), str(event[2]))
            elif event[0] == "error":
                raise audio.UserError(str(event[1]))
            elif event[0] == "done":
                meta, files = event[1], event[2]
                stems_dir = job_dir / "stems"
                stems_dir.mkdir(exist_ok=True)
                for name in STEMS:
                    (stems_dir / f"{name}.mp3").write_bytes(files[name])
                return meta
    finally:
        close = getattr(gen, "close", None)
        if close:
            close()
    raise RuntimeError("GPU worker finished without stems")


def process(job_id: str) -> None:
    job = store.get(job_id)
    if not job or job.cancelled:
        usage.release(job_id)
        return

    def step(progress: float, stage: str) -> None:
        if job.cancelled:
            raise audio.Cancelled()
        job.progress = progress
        job.stage = stage

    try:
        job.status = "running"
        job.save()
        run = _split_remote if remote_split else split
        meta = run(job.source.parent, job.source, step, job.quality)
        job.duration, job.bpm, job.key, job.beat_offset = (
            meta.get("duration"), meta.get("bpm"), meta.get("key"), meta.get("beat_offset"),
        )
        job.stems_ready = list(STEMS)
        job.progress = 1.0
        job.stage = "Готово"
        job.status = "done"
        job.save()
        try:
            usage.complete(job_id)
        except Exception:  # noqa: BLE001 - stale reservations expire safely on restart
            log.exception("could not complete usage reservation for job %s", job_id)
        if on_saved:
            try:
                on_saved()
            except Exception:  # noqa: BLE001 - the files are written, persistence is best effort
                log.exception("could not persist job %s", job_id)
    except audio.Cancelled:
        usage.release(job_id)
        log.info("job %s cancelled", job_id)
    except audio.UserError as e:
        usage.release(job_id)
        job.status, job.error, job.stage = "failed", str(e), "Не получилось"
        job.save()
    except Exception as e:  # noqa: BLE001
        usage.release(job_id)
        log.exception("job %s failed", job_id)
        job.status, job.error, job.stage = "failed", "Не удалось обработать файл", "Не получилось"
        job.error = f"{job.error}: {type(e).__name__}"
        job.save()


worker = Worker()
