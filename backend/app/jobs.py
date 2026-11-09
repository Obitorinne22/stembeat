"""In-memory job registry. Swap for Postgres (Supabase) when auth and accounts land."""

from __future__ import annotations

import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

from pydantic import BaseModel

STEMS = ("vocals", "drums", "bass", "other")
Status = Literal["queued", "running", "done", "failed"]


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


@dataclass
class Job:
    id: str
    source: Path
    status: Status = "queued"
    progress: float = 0.0
    stage: str = "В очереди"
    stems_ready: list[str] = field(default_factory=list)
    bpm: float | None = None
    beat_offset: float | None = None
    key: str | None = None
    duration: float | None = None
    error: str | None = None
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
        )


class JobStore:
    def __init__(self) -> None:
        self._jobs: dict[str, Job] = {}
        self._lock = threading.Lock()

    def create(self, job_id: str, source: Path) -> Job:
        job = Job(id=job_id, source=source)
        with self._lock:
            self._jobs[job_id] = job
        return job

    def get(self, job_id: str) -> Job | None:
        with self._lock:
            return self._jobs.get(job_id)

    def delete(self, job_id: str) -> None:
        with self._lock:
            self._jobs.pop(job_id, None)


store = JobStore()
