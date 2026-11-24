"""Single GPU worker: one track at a time, FIFO. Scale out with more containers behind a queue later."""

from __future__ import annotations

import logging
import queue
import threading

from .config import settings
from .jobs import STEMS, store
from . import audio

log = logging.getLogger("stembeat.worker")


class Worker:
    def __init__(self) -> None:
        self._q: queue.Queue[str] = queue.Queue()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._thread = threading.Thread(target=self._loop, name="stembeat-worker", daemon=True)
        self._thread.start()

    def submit(self, job_id: str) -> None:
        self._q.put(job_id)

    def queue_size(self) -> int:
        return self._q.qsize()

    def _loop(self) -> None:
        while True:
            job_id = self._q.get()
            try:
                process(job_id)
            except Exception:  # noqa: BLE001 - keep the worker alive
                log.exception("job %s crashed", job_id)
            finally:
                self._q.task_done()


def process(job_id: str) -> None:
    job = store.get(job_id)
    if not job or job.cancelled:
        return
    job_dir = job.source.parent
    stems_dir = job_dir / "stems"

    def step(progress: float, stage: str) -> None:
        if job.cancelled:
            raise audio.Cancelled()
        job.progress = progress
        job.stage = stage

    try:
        job.status = "running"
        video = job.source.suffix.lower() in (".mp4", ".mov", ".m4v", ".webm", ".mkv", ".3gp", ".avi")
        step(0.03, "Достаём звук из видео" if video else "Слушаем трек")
        wav = audio.to_wav(job.source, job_dir / "input.wav")
        job.duration = audio.duration(wav)
        if job.duration > settings.max_duration_sec:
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

        def on_separation(p: float) -> None:
            # Demucs reports one 0..1 progress for the whole split; map it onto 10%..85%.
            idx = min(int(p * len(STEMS)), len(STEMS) - 1)
            step(0.1 + 0.75 * p, stage_by_stem[STEMS[idx]])

        raw = audio.separate(wav, job_dir / "demucs", settings.model, settings.device, on_separation)
        analyzer.join()
        if "error" in analysis:
            raise analysis["error"]
        job.bpm, job.key, job.beat_offset = analysis["result"]

        stems_dir.mkdir(exist_ok=True)
        for i, name in enumerate(STEMS):
            step(0.86 + 0.13 * i / len(STEMS), "Сохраняем дорожки")
            audio.to_mp3(raw[name], stems_dir / f"{name}.mp3", settings.mp3_bitrate)
            job.stems_ready.append(name)

        job.progress = 1.0
        job.stage = "Готово"
        job.status = "done"
        job.save()
    except audio.Cancelled:
        log.info("job %s cancelled", job_id)
    except audio.UserError as e:
        job.status, job.error, job.stage = "failed", str(e), "Не получилось"
    except Exception as e:  # noqa: BLE001
        log.exception("job %s failed", job_id)
        job.status, job.error, job.stage = "failed", "Не удалось обработать файл", "Не получилось"
        job.error = f"{job.error}: {type(e).__name__}"


worker = Worker()
