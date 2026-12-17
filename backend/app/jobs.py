"""Owner-scoped job registry, persisted in job.json beside each upload.

job.json is written when a job is queued and again when it finishes or fails, so a restart
(a deploy, Modal scaling the API container down) loses nothing: finished and failed jobs are
restored as they were, queued/running ones go back to the queue (worker.resume_pending).
Only records carrying owner metadata are restored. Legacy records without an owner are
deliberately skipped rather than assigned to whichever account asks first.
"""

from __future__ import annotations

import json
import logging
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

from pydantic import BaseModel

log = logging.getLogger("stembeat.jobs")

META = "job.json"
STEMS = ("vocals", "drums", "bass", "other")
Status = Literal["queued", "running", "done", "failed"]

# How hard the split tries. «fast» is what every track got before (htdemucs). «clean» adds the lead
# vocal step (app.lead): backing vocals, ad-libs and vocal samples of the beat move from «Вокал» to
# «Остальное», so «Бит» and «Минус» keep them. «best» does that on htdemucs_ft (4 models, ~4x slower).
Quality = Literal["fast", "clean", "best"]
QUALITIES: tuple[str, ...] = ("fast", "clean", "best")


class JobInfo(BaseModel):
    id: str
    status: Status
    progress: float
    stage: str
    stems_ready: list[str]
    bpm: float | None
    beat_offset: float | None
    key: str | None
    duration: float | None
    error: str | None
    quality: Quality = "fast"


@dataclass
class Job:
    id: str
    source: Path
    owner_id: str
    status: Status = "queued"
    progress: float = 0.0
    stage: str = "В очереди"
    stems_ready: list[str] = field(default_factory=list)
    bpm: float | None = None
    beat_offset: float | None = None
    key: str | None = None
    duration: float | None = None
    error: str | None = None
    quality: Quality = "fast"
    cancelled: bool = False

    def info(self) -> JobInfo:
        return JobInfo(
            id=self.id,
            status=self.status,
            progress=round(self.progress, 3),
            stage=self.stage,
            stems_ready=list(self.stems_ready),
            bpm=self.bpm,
            beat_offset=self.beat_offset,
            key=self.key,
            duration=self.duration,
            error=self.error,
            quality=self.quality,
        )

    def save(self) -> None:
        """Remember the job on disk. Best effort: the job still works without the file."""
        try:
            (self.source.parent / META).write_text(
                json.dumps({**self.info().model_dump(), "source": self.source.name, "owner_id": self.owner_id}, ensure_ascii=False),
                encoding="utf-8",
            )
        except OSError:
            log.exception("could not save job %s", self.id)


class JobStore:
    def __init__(self) -> None:
        self._jobs: dict[str, Job] = {}
        self._lock = threading.Lock()

    def create(self, job_id: str, source: Path, owner_id: str, quality: Quality = "fast") -> Job:
        job = Job(id=job_id, source=source, owner_id=owner_id, quality=quality)
        with self._lock:
            self._jobs[job_id] = job
        return job

    def get(self, job_id: str) -> Job | None:
        with self._lock:
            return self._jobs.get(job_id)

    def restore(self, data_dir: Path, legacy_owner: str | None = None) -> int:
        """Bring back the split tracks found on disk (after a restart). Returns how many.

        Only folders with a valid owner record are restored. Legacy folders without owner
        metadata are intentionally inaccessible through the authenticated API, unless
        `legacy_owner` is given (transition mode for old app builds): then the split tracks
        those builds made before the update keep working for them, and only for them.
        """
        found = 0
        if not data_dir.is_dir():
            return 0
        for job_dir in data_dir.iterdir():
            if not job_dir.is_dir():
                continue
            stems = job_dir / "stems"
            split_done = all((stems / f"{s}.mp3").is_file() for s in STEMS)
            meta: dict = {}
            try:
                meta = json.loads((job_dir / META).read_text(encoding="utf-8"))
            except (OSError, ValueError):
                pass
            if not split_done and not meta:
                continue
            # Legacy data without an owner is intentionally not restored into the authenticated API.
            owner_id = meta.get("owner_id")
            if (not isinstance(owner_id, str) or not owner_id) and legacy_owner and split_done:
                owner_id = legacy_owner
            if not isinstance(owner_id, str) or not owner_id:
                log.warning("skipping legacy job %s without owner metadata", job_dir.name)
                continue
            source_name = Path(str(meta.get("source", ""))).name
            sources = [job_dir / source_name] if source_name else sorted(job_dir.glob("source.*"))
            source = sources[0] if sources else job_dir / "source"
            quality = meta.get("quality") if meta.get("quality") in QUALITIES else "fast"
            if split_done:
                job = Job(
                    id=job_dir.name,
                    source=source,
                    owner_id=owner_id,
                    status="done",
                    progress=1.0,
                    stage="Готово",
                    stems_ready=list(STEMS),
                    bpm=meta.get("bpm"),
                    beat_offset=meta.get("beat_offset"),
                    key=meta.get("key"),
                    duration=meta.get("duration"),
                    quality=quality,
                )
            elif meta.get("status") == "failed":
                job = Job(
                    id=job_dir.name,
                    source=source,
                    owner_id=owner_id,
                    status="failed",
                    stage="Не получилось",
                    error=str(meta.get("error") or "Не удалось обработать файл"),
                    quality=quality,
                )
            elif source.is_file():
                # Queued or splitting when the server stopped: back in line (worker.resume_pending).
                job = Job(id=job_dir.name, source=source, owner_id=owner_id, stage="В очереди", quality=quality)
            else:
                job = Job(
                    id=job_dir.name,
                    source=source,
                    owner_id=owner_id,
                    status="failed",
                    stage="Не получилось",
                    error="Сервер перезапустился, а файл не сохранился. Загрузи трек ещё раз",
                    quality=quality,
                )
            with self._lock:
                self._jobs.setdefault(job.id, job)
            found += 1
        return found

    def pending(self) -> list[Job]:
        """Jobs waiting for the worker (oldest first), e.g. after a restart."""
        with self._lock:
            jobs = [j for j in self._jobs.values() if j.status in ("queued", "running") and not j.cancelled]
        return sorted(jobs, key=lambda j: j.source.stat().st_mtime if j.source.exists() else 0.0)

    def all(self) -> list[Job]:
        with self._lock:
            return list(self._jobs.values())

    def delete(self, job_id: str) -> None:
        with self._lock:
            self._jobs.pop(job_id, None)


store = JobStore()
