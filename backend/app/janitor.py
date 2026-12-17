"""Deletes old files from the data volume so uploads and voice recordings are not kept forever.

What goes and when (all configurable in config.Settings):
  split tracks (source, stems, effect cache)  STEMBEAT_JOB_TTL_DAYS     default 30 days after upload
  vocal takes (personal voice recordings)     STEMBEAT_TAKE_TTL_DAYS    default 7 days
  one-off exports (mix-*.mp3/wav, studio/)    STEMBEAT_EXPORT_TTL_HOURS default 24 hours
  usage rows                                  60 days (every quota window is shorter)
Jobs still queued or splitting are never touched. The app already handles a track whose stems
are gone: it offers «Разделить заново» from the copy kept on the phone.
"""
from __future__ import annotations

import logging
import shutil
import threading
import time
from pathlib import Path

from .config import settings
from .jobs import store
from . import usage

log = logging.getLogger("stembeat.janitor")

INTERVAL_SECONDS = 60 * 60
DAY = 24 * 60 * 60
# Not job folders.
RESERVED = {"takes", "studio", "videos", "clips"}

on_saved = None  # set by modal_app: commit the volume after deleting


def _age(path: Path, now: float) -> float:
    try:
        return now - path.stat().st_mtime
    except OSError:
        return 0.0


def _job_age(job_dir: Path, now: float) -> float:
    """Since upload: the source file's time (job.json is rewritten on every status change)."""
    sources = sorted(job_dir.glob("source.*"))
    return _age(sources[0] if sources else job_dir, now)


def sweep(now: float | None = None) -> dict[str, int]:
    """One pass. Returns how many items of each kind were removed."""
    now = time.time() if now is None else now
    data = Path(settings.data_dir)
    removed = {"jobs": 0, "takes": 0, "exports": 0, "usage": 0}
    if not data.is_dir():
        return removed
    busy = {j.id for j in store.pending()}
    job_ttl = settings.job_ttl_days * DAY
    export_ttl = settings.export_ttl_hours * 60 * 60

    for job_dir in data.iterdir():
        if not job_dir.is_dir() or job_dir.name in RESERVED or job_dir.name in busy:
            continue
        if job_ttl > 0 and _job_age(job_dir, now) > job_ttl:
            store.delete(job_dir.name)
            usage.release(job_dir.name)
            shutil.rmtree(job_dir, ignore_errors=True)
            removed["jobs"] += 1
            continue
        if export_ttl > 0:
            for f in job_dir.glob("mix-*.*"):
                if _age(f, now) > export_ttl:
                    f.unlink(missing_ok=True)
                    removed["exports"] += 1

    takes = data / "takes"
    take_ttl = settings.take_ttl_days * DAY
    if take_ttl > 0 and takes.is_dir():
        for d in takes.iterdir():
            if d.is_dir() and _age(d, now) > take_ttl:
                shutil.rmtree(d, ignore_errors=True)
                removed["takes"] += 1

    studio = data / "studio"
    if export_ttl > 0 and studio.is_dir():
        for f in studio.iterdir():
            if f.is_file() and _age(f, now) > export_ttl:
                f.unlink(missing_ok=True)
                removed["exports"] += 1

    try:
        removed["usage"] = usage.prune(now=now)
    except Exception:  # noqa: BLE001 - quota bookkeeping must not stop file cleanup
        log.exception("usage prune failed")

    if any(removed.values()):
        log.info("janitor removed %s", removed)
        if on_saved:
            try:
                on_saved()
            except Exception:  # noqa: BLE001
                log.exception("could not persist cleanup")
    return removed


_thread: threading.Thread | None = None


def start() -> None:
    global _thread
    if _thread and _thread.is_alive():
        return

    def loop() -> None:
        while True:
            try:
                sweep()
            except Exception:  # noqa: BLE001 - keep the janitor alive
                log.exception("janitor sweep failed")
            time.sleep(INTERVAL_SECONDS)

    _thread = threading.Thread(target=loop, name="stembeat-janitor", daemon=True)
    _thread.start()
