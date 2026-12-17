from __future__ import annotations

import pytest


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    """The per-IP request windows live in memory: every test starts with a clean slate."""
    from app import auth, guard

    guard.requests_window.clear()
    guard.uploads_window.clear()
    auth.clear_caches()
    yield
