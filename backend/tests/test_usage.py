from __future__ import annotations

from types import SimpleNamespace

import pytest

from app import usage


@pytest.fixture()
def quota_db(tmp_path, monkeypatch):
    monkeypatch.setattr(usage, "settings", SimpleNamespace(data_dir=tmp_path, free_splits_per_ip_day=10, daily_split_limit=150))
    return tmp_path


def test_free_user_gets_three_upload_reservations(quota_db):
    now = 1_800_000_000.0
    for i in range(3):
        job_id = f"job-{i}"
        usage.reserve(job_id, "user-a", "free", now=now + i)
        usage.complete(job_id)

    with pytest.raises(usage.QuotaExceeded) as exc:
        usage.reserve("job-4", "user-a", "free", now=now + 4)

    assert exc.value.reset_at == now + usage.WINDOW_SECONDS


def test_failed_or_cancelled_reservation_does_not_consume_quota(quota_db):
    now = 1_800_000_000.0
    usage.reserve("job-1", "user-a", "free", now=now)
    usage.complete("job-1")
    usage.reserve("job-2", "user-a", "free", now=now + 1)
    usage.release("job-2")
    usage.reserve("job-3", "user-a", "free", now=now + 2)
    usage.complete("job-3")
    usage.reserve("job-4", "user-a", "free", now=now + 3)


def test_completed_uploads_continue_to_count(quota_db):
    now = 1_800_000_000.0
    usage.reserve("job-1", "user-a", "free", now=now)
    usage.complete("job-1")
    usage.reserve("job-2", "user-a", "free", now=now + 1)
    usage.complete("job-2")
    usage.reserve("job-3", "user-a", "free", now=now + 2)
    usage.complete("job-3")

    with pytest.raises(usage.QuotaExceeded):
        usage.reserve("job-4", "user-a", "free", now=now + 3)

    # Completed usage is immutable under release (e.g. a later delete).
    usage.release("job-1")
    with pytest.raises(usage.QuotaExceeded):
        usage.reserve("job-5", "user-a", "free", now=now + 4)


def test_pro_uploads_do_not_consume_free_quota(quota_db):
    now = 1_800_000_000.0
    for i in range(8):
        job_id = f"pro-{i}"
        usage.reserve(job_id, "user-pro", "pro", now=now + i)
        usage.complete(job_id)
    for i in range(3):
        job_id = f"free-{i}"
        usage.reserve(job_id, "user-free", "free", now=now + i)
        usage.complete(job_id)

    with pytest.raises(usage.QuotaExceeded):
        usage.reserve("free-4", "user-free", "free", now=now + 4)


def test_stale_reservations_are_released_after_restart(quota_db):
    now = 1_800_000_000.0
    usage.reserve("old-job", "user-a", "free", now=now)
    usage.release_stale(now=now + usage.RESERVATION_TTL_SECONDS + 1)
    for i in range(3):
        job_id = f"new-{i}"
        usage.reserve(job_id, "user-a", "free", now=now + usage.RESERVATION_TTL_SECONDS + 2 + i)
        usage.complete(job_id)


def test_each_account_can_have_at_most_two_active_jobs(quota_db):
    now = 1_800_000_000.0
    usage.reserve("active-1", "user-a", "pro", now=now)
    usage.reserve("active-2", "user-a", "pro", now=now + 1)
    with pytest.raises(usage.ActiveJobLimit):
        usage.reserve("active-3", "user-a", "pro", now=now + 2)
    usage.complete("active-1")
    usage.reserve("active-3", "user-a", "pro", now=now + 3)


def test_free_splits_are_limited_per_network(quota_db, monkeypatch):
    """New accounts (or anonymous guests) from one network cannot multiply the Free quota."""
    monkeypatch.setattr(usage, "settings", SimpleNamespace(data_dir=quota_db, free_splits_per_ip_day=4, daily_split_limit=150))
    now = 1_800_000_000.0
    for i in range(4):
        usage.reserve(f"job-{i}", f"user-{i}", "free", now=now + i, ip_key="net-1")
        usage.complete(f"job-{i}")
    with pytest.raises(usage.IpLimit) as exc:
        usage.reserve("job-x", "user-new", "free", now=now + 10, ip_key="net-1")
    assert exc.value.reset_at == now + usage.DAY_SECONDS
    # Another network and Pro are not affected; the window slides after a day.
    usage.reserve("job-y", "user-new", "free", now=now + 11, ip_key="net-2")
    usage.reserve("job-z", "user-pro", "pro", now=now + 12, ip_key="net-1")
    usage.complete("job-z")
    usage.reserve("job-later", "user-new", "free", now=now + usage.DAY_SECONDS + 1, ip_key="net-1")


def test_daily_spend_guard_stops_all_new_splits(quota_db, monkeypatch):
    monkeypatch.setattr(usage, "settings", SimpleNamespace(data_dir=quota_db, free_splits_per_ip_day=0, daily_split_limit=3))
    day = 1_800_000_000.0 - (1_800_000_000.0 % usage.DAY_SECONDS)
    for i in range(3):
        usage.reserve(f"job-{i}", f"user-{i}", "pro", now=day + 100 + i)
        usage.complete(f"job-{i}")
    with pytest.raises(usage.DailyLimit) as exc:
        usage.reserve("job-x", "user-x", "pro", now=day + 200)
    assert exc.value.reset_at == day + usage.DAY_SECONDS
    usage.reserve("job-next-day", "user-x", "pro", now=day + usage.DAY_SECONDS + 1)


def test_old_database_gets_ip_column(quota_db):
    import sqlite3

    conn = sqlite3.connect(quota_db / "usage.sqlite3")
    conn.execute(
        "CREATE TABLE processing_usage (job_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, plan TEXT NOT NULL, "
        "status TEXT NOT NULL, created_at REAL NOT NULL)"
    )
    conn.execute("INSERT INTO processing_usage VALUES ('old', 'user-a', 'free', 'completed', 1800000000.0)")
    conn.commit()
    conn.close()
    usage.reserve("new", "user-a", "free", now=1_800_000_001.0, ip_key="net-1")
    usage.complete("new")
    with pytest.raises(usage.QuotaExceeded):
        usage.reserve("a", "user-a", "free", now=1_800_000_002.0)
        usage.complete("a")
        usage.reserve("b", "user-a", "free", now=1_800_000_003.0)


def test_prune_forgets_old_rows(quota_db):
    usage.reserve("old", "user-a", "free", now=1_000.0)
    usage.complete("old")
    assert usage.prune(older_than_seconds=10, now=2_000.0) == 1
