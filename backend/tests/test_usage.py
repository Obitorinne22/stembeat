from __future__ import annotations

from types import SimpleNamespace

import pytest

from app import usage


@pytest.fixture()
def quota_db(tmp_path, monkeypatch):
    monkeypatch.setattr(usage, "settings", SimpleNamespace(data_dir=tmp_path))
    return tmp_path


def test_free_user_gets_three_upload_reservations(quota_db):
    now = 1_800_000_000.0
    for i in range(3):
        usage.reserve(f"job-{i}", "user-a", "free", now=now + i)

    with pytest.raises(usage.QuotaExceeded) as exc:
        usage.reserve("job-4", "user-a", "free", now=now + 4)

    assert exc.value.reset_at == now + usage.WINDOW_SECONDS


def test_failed_or_cancelled_reservation_does_not_consume_quota(quota_db):
    now = 1_800_000_000.0
    usage.reserve("job-1", "user-a", "free", now=now)
    usage.reserve("job-2", "user-a", "free", now=now + 1)
    usage.reserve("job-3", "user-a", "free", now=now + 2)
    usage.release("job-2")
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
        usage.reserve(f"pro-{i}", "user-pro", "pro", now=now + i)
    for i in range(3):
        usage.reserve(f"free-{i}", "user-free", "free", now=now + i)

    with pytest.raises(usage.QuotaExceeded):
        usage.reserve("free-4", "user-free", "free", now=now + 4)


def test_stale_reservations_are_released_after_restart(quota_db):
    now = 1_800_000_000.0
    usage.reserve("old-job", "user-a", "free", now=now)
    usage.release_stale(now=now + usage.RESERVATION_TTL_SECONDS + 1)
    for i in range(3):
        usage.reserve(f"new-{i}", "user-a", "free", now=now + usage.RESERVATION_TTL_SECONDS + 2 + i)


def test_each_account_can_have_at_most_two_active_jobs(quota_db):
    now = 1_800_000_000.0
    usage.reserve("active-1", "user-a", "pro", now=now)
    usage.reserve("active-2", "user-a", "pro", now=now + 1)
    with pytest.raises(usage.ActiveJobLimit):
        usage.reserve("active-3", "user-a", "pro", now=now + 2)
    usage.complete("active-1")
    usage.reserve("active-3", "user-a", "pro", now=now + 3)
