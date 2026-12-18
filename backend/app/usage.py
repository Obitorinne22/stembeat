"""Transactional upload reservations and rolling Free quota on the existing data volume.

Free users may have three active/completed new splits in any rolling 24-hour window
(STEMBEAT_FREE_SPLITS_PER_DAY; founder's decision 2026-12-18: free up to a daily limit).
Reservations count while a split is running and are released on failure/cancellation.
Pro submissions are recorded but do not consume the Free quota.
"""
from __future__ import annotations

import sqlite3
import time
from pathlib import Path

from .config import settings

WINDOW_SECONDS = 24 * 60 * 60


def free_per_window() -> int:
    return int(getattr(settings, "free_splits_per_day", 3))
RESERVATION_TTL_SECONDS = 2 * 60 * 60
DAY_SECONDS = 24 * 60 * 60


class QuotaExceeded(Exception):
    def __init__(self, reset_at: float):
        self.reset_at = reset_at
        super().__init__(f"Лимит на сегодня исчерпан: {free_per_window()} новых трека в сутки бесплатно. Pro скоро.")


class IpLimit(Exception):
    def __init__(self, reset_at: float):
        self.reset_at = reset_at
        super().__init__("С этой сети сегодня уже загрузили много треков. Попробуй завтра или войди в Pro.")


class DailyLimit(Exception):
    def __init__(self, reset_at: float):
        self.reset_at = reset_at
        super().__init__("Сервис на сегодня загружен до предела. Попробуй завтра.")


class ActiveJobLimit(Exception):
    def __init__(self):
        super().__init__("У тебя уже есть две задачи в очереди. Дождись завершения одной из них.")


def _connect() -> sqlite3.Connection:
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(Path(settings.data_dir) / "usage.sqlite3", timeout=5.0)
    conn.execute("PRAGMA busy_timeout=5000")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS processing_usage (
            job_id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            plan TEXT NOT NULL CHECK (plan IN ('free', 'pro')),
            status TEXT NOT NULL CHECK (status IN ('reserved', 'completed', 'released')),
            created_at REAL NOT NULL
        )
        """
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_processing_usage_user_created "
        "ON processing_usage(user_id, created_at, status, plan)"
    )
    columns = {row[1] for row in conn.execute("PRAGMA table_info(processing_usage)")}
    if "ip_key" not in columns:  # databases created before the per-IP limit
        try:
            conn.execute("ALTER TABLE processing_usage ADD COLUMN ip_key TEXT")
        except sqlite3.OperationalError as e:  # another connection added it first
            if "duplicate column" not in str(e):
                raise
    conn.execute("CREATE INDEX IF NOT EXISTS idx_processing_usage_ip ON processing_usage(ip_key, created_at)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_processing_usage_created ON processing_usage(created_at)")
    return conn


def _day_start(ts: float) -> float:
    return ts - (ts % DAY_SECONDS)


def reserve(job_id: str, user_id: str, plan: str, now: float | None = None, ip_key: str | None = None) -> None:
    """Count a new split for `user_id` (the quota key: an account, or ip:<hash> for old builds).

    Raises ActiveJobLimit, QuotaExceeded (Free, per account), IpLimit (Free, per network) or
    DailyLimit (the whole service's spend guard for the UTC day)."""
    if plan not in ("free", "pro"):
        raise ValueError("plan must be free or pro")
    current = time.time() if now is None else now
    conn = _connect()
    try:
        conn.execute("BEGIN IMMEDIATE")
        conn.execute(
            "UPDATE processing_usage SET status='released' "
            "WHERE status='reserved' AND created_at < ?",
            (current - RESERVATION_TTL_SECONDS,),
        )
        active = conn.execute(
            "SELECT COUNT(*) FROM processing_usage WHERE user_id=? AND status='reserved'",
            (user_id,),
        ).fetchone()[0]
        if active >= 2:
            conn.commit()
            raise ActiveJobLimit()
        if plan == "free":
            rows = conn.execute(
                "SELECT created_at FROM processing_usage "
                "WHERE user_id=? AND plan='free' AND status IN ('reserved','completed') AND created_at >= ? "
                "ORDER BY created_at ASC",
                (user_id, current - WINDOW_SECONDS),
            ).fetchall()
            if len(rows) >= free_per_window():
                conn.commit()
                raise QuotaExceeded(float(rows[0][0]) + WINDOW_SECONDS)
        if plan == "free" and ip_key and settings.free_splits_per_ip_day > 0:
            rows = conn.execute(
                "SELECT created_at FROM processing_usage "
                "WHERE ip_key=? AND plan='free' AND status IN ('reserved','completed') AND created_at >= ? "
                "ORDER BY created_at ASC",
                (ip_key, current - DAY_SECONDS),
            ).fetchall()
            if len(rows) >= settings.free_splits_per_ip_day:
                conn.commit()
                raise IpLimit(float(rows[0][0]) + DAY_SECONDS)
        if settings.daily_split_limit > 0:
            today = conn.execute(
                "SELECT COUNT(*) FROM processing_usage WHERE status IN ('reserved','completed') AND created_at >= ?",
                (_day_start(current),),
            ).fetchone()[0]
            if today >= settings.daily_split_limit:
                conn.commit()
                raise DailyLimit(_day_start(current) + DAY_SECONDS)
        conn.execute(
            "INSERT INTO processing_usage(job_id,user_id,plan,status,created_at,ip_key) VALUES(?,?,?,?,?,?)",
            (job_id, user_id, plan, "reserved", current, ip_key),
        )
        conn.commit()
    except (QuotaExceeded, IpLimit, DailyLimit):
        raise
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def complete(job_id: str) -> None:
    conn = _connect()
    try:
        conn.execute(
            "UPDATE processing_usage SET status='completed' WHERE job_id=? AND status='reserved'",
            (job_id,),
        )
        conn.commit()
    finally:
        conn.close()


def release(job_id: str) -> None:
    conn = _connect()
    try:
        conn.execute(
            "UPDATE processing_usage SET status='released' WHERE job_id=? AND status='reserved'",
            (job_id,),
        )
        conn.commit()
    finally:
        conn.close()


def release_stale(now: float | None = None) -> int:
    current = time.time() if now is None else now
    conn = _connect()
    try:
        cur = conn.execute(
            "UPDATE processing_usage SET status='released' "
            "WHERE status='reserved' AND created_at < ?",
            (current - RESERVATION_TTL_SECONDS,),
        )
        conn.commit()
        return cur.rowcount
    finally:
        conn.close()


def prune(older_than_seconds: float = 60 * DAY_SECONDS, now: float | None = None) -> int:
    """Forget usage rows long past every quota window."""
    current = time.time() if now is None else now
    conn = _connect()
    try:
        cur = conn.execute("DELETE FROM processing_usage WHERE created_at < ?", (current - older_than_seconds,))
        conn.commit()
        return cur.rowcount
    finally:
        conn.close()


def _interest_table(conn: sqlite3.Connection) -> None:
    conn.execute(
        "CREATE TABLE IF NOT EXISTS pro_interest ("
        "user_id TEXT NOT NULL, source TEXT NOT NULL, anonymous INTEGER NOT NULL, created_at REAL NOT NULL)"
    )


def record_pro_interest(user_id: str, source: str, anonymous: bool, now: float | None = None) -> None:
    """«Хочу Pro» tapped (Pro is not on sale yet): demand signal for the founder."""
    conn = _connect()
    try:
        _interest_table(conn)
        conn.execute(
            "INSERT INTO pro_interest(user_id, source, anonymous, created_at) VALUES(?,?,?,?)",
            (user_id, source[:40], 1 if anonymous else 0, time.time() if now is None else now),
        )
        conn.commit()
    finally:
        conn.close()


def pro_interest_summary() -> dict:
    conn = _connect()
    try:
        _interest_table(conn)
        taps, people = conn.execute("SELECT COUNT(*), COUNT(DISTINCT user_id) FROM pro_interest").fetchone()
        by_source = dict(conn.execute("SELECT source, COUNT(DISTINCT user_id) FROM pro_interest GROUP BY source").fetchall())
        limit_hits = conn.execute(
            "SELECT COUNT(DISTINCT user_id) FROM pro_interest WHERE source='limit'"
        ).fetchone()[0]
        return {"taps": taps, "people": people, "people_by_source": by_source, "people_at_limit": limit_hits}
    finally:
        conn.close()
