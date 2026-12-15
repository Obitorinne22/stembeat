"""Owner-scoped job registry with finished metadata persisted beside the stems.

Only records carrying owner metadata are restored after a restart. Legacy records without
an owner are deliberately skipped rather than assigned to whichever account asks first.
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
        """Remember a finished job on disk. Best effort: the job still works without the file."""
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

    def restore(self, data_dir: Path) -> int:
        """Bring back the split tracks found on disk (after a restart). Returns how many.

        Only folders with a valid owner record are restored. Legacy folders without owner
        metadata are intentionally inaccessible through the authenticated API.
        """
        found = 0
        if not data_dir.is_dir():
            return 0
        for job_dir in data_dir.iterdir():
            stems = job_dir / "stems"
            if not job_dir.is_dir() or not all((stems / f"{s}.mp3").is_file() for s in STEMS):
                continue
            meta: dict = {}
            try:
                meta = json.loads((job_dir / META).read_text(encoding="utf-8"))
            except (OSError, ValueError):
                pass
            # Legacy data without an owner is intentionally not restored into the authenticated API.
            owner_id = meta.get("owner_id")
            if not isinstance(owner_id, str) or not owner_id:
                log.warning("skipping legacy job %s without owner metadata", job_dir.name)
                continue
            source_name = Path(str(meta.get("source", ""))).name
            sources = [job_dir / source_name] if source_name else sorted(job_dir.glob("source.*"))
            job = Job(
                id=job_dir.name,
                source=sources[0] if sources else job_dir / "source",
                owner_id=owner_id,
                status="done",
                progress=1.0,
                stage="Готово",
                stems_ready=list(STEMS),
                bpm=meta.get("bpm"),
                beat_offset=meta.get("beat_offset"),
                key=meta.get("key"),
                duration=meta.get("duration"),
                quality=meta.get("quality") if meta.get("quality") in QUALITIES else "fast",
            )
            with self._lock:
                self._jobs.setdefault(job.id, job)
            found += 1
        return found

    def delete(self, job_id: str) -> None:
        with self._lock:
            self._jobs.pop(job_id, None)


store = JobStore()
