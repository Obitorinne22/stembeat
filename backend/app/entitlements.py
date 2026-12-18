"""Server-side Pro entitlement lookup.

Supabase Auth UUIDs are also used as RevenueCat App User IDs by the mobile client.
Staff status is read from the public profiles table; paid Pro is checked through
RevenueCat's server-side subscriber endpoint. Missing RevenueCat configuration
never grants Pro based on a client flag.
"""
from __future__ import annotations

import threading
import time
from datetime import datetime, timezone
from urllib.parse import quote

import httpx

from .config import settings

_CACHE_SECONDS = 60.0
_cache: dict[str, tuple[float, bool]] = {}
_lock = threading.Lock()


def _cached(user_id: str) -> bool | None:
    with _lock:
        item = _cache.get(user_id)
        if not item:
            return None
        at, value = item
        if time.monotonic() - at > _CACHE_SECONDS:
            _cache.pop(user_id, None)
            return None
        return value


def _remember(user_id: str, value: bool) -> bool:
    with _lock:
        _cache[user_id] = (time.monotonic(), value)
    return value


def _active_entitlement(payload: dict) -> bool:
    subscriber = payload.get("subscriber") or {}
    entitlements = subscriber.get("entitlements") or {}
    pro = entitlements.get("pro")
    if not isinstance(pro, dict):
        return False
    if "expires_date" not in pro:
        return False
    expires = pro.get("expires_date")
    grace = pro.get("grace_period_expires_date")
    if expires is None:
        return True  # lifetime entitlement
    try:
        expiry = datetime.fromisoformat(str(expires).replace("Z", "+00:00"))
        if expiry.tzinfo is None:
            expiry = expiry.replace(tzinfo=timezone.utc)
        if expiry > datetime.now(timezone.utc):
            return True
        if grace:
            grace_expiry = datetime.fromisoformat(str(grace).replace("Z", "+00:00"))
            if grace_expiry.tzinfo is None:
                grace_expiry = grace_expiry.replace(tzinfo=timezone.utc)
            return grace_expiry > datetime.now(timezone.utc)
    except ValueError:
        return False
    return False


def _staff_from_response(response: httpx.Response) -> bool:
    if not response.is_success:
        return False
    try:
        rows = response.json()
        return bool(rows and rows[0].get("is_staff"))
    except (TypeError, ValueError, IndexError, AttributeError):
        return False


async def is_pro_user(user_id: str) -> bool:
    cached = _cached(user_id)
    if cached is not None:
        return cached
    if settings.auth_disabled:
        return _remember(user_id, True)
    if not settings.supabase_url or not settings.supabase_anon_key:
        return _remember(user_id, False)

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(4.0, connect=2.0)) as client:
            staff = await client.get(
                f"{settings.supabase_url}/rest/v1/profiles",
                params={"id": f"eq.{user_id}", "select": "is_staff"},
                headers={"apikey": settings.supabase_anon_key},
            )
            if _staff_from_response(staff):
                return _remember(user_id, True)

            if not settings.revenuecat_secret_api_key:
                return _remember(user_id, False)

            subscriber = await client.get(
                "https://api.revenuecat.com/v1/subscribers/" + quote(user_id, safe=""),
                headers={"Authorization": "Bearer " + settings.revenuecat_secret_api_key},
            )
            if not subscriber.is_success:
                return _remember(user_id, False)
            return _remember(user_id, _active_entitlement(subscriber.json()))
    except (httpx.HTTPError, ValueError, TypeError):
        # Fail closed to Free; the request still has the Free quota and features.
        return _remember(user_id, False)


def is_pro_user_sync(user_id: str) -> bool:
    """Sync counterpart for FastAPI sync routes executed in its worker threadpool."""
    cached = _cached(user_id)
    if cached is not None:
        return cached
    if settings.auth_disabled:
        return _remember(user_id, True)
    if not settings.supabase_url or not settings.supabase_anon_key:
        return _remember(user_id, False)

    try:
        with httpx.Client(timeout=httpx.Timeout(4.0, connect=2.0)) as client:
            staff = client.get(
                f"{settings.supabase_url}/rest/v1/profiles",
                params={"id": f"eq.{user_id}", "select": "is_staff"},
                headers={"apikey": settings.supabase_anon_key},
            )
            if _staff_from_response(staff):
                return _remember(user_id, True)

            if not settings.revenuecat_secret_api_key:
                return _remember(user_id, False)

            subscriber = client.get(
                "https://api.revenuecat.com/v1/subscribers/" + quote(user_id, safe=""),
                headers={"Authorization": "Bearer " + settings.revenuecat_secret_api_key},
            )
            if not subscriber.is_success:
                return _remember(user_id, False)
            return _remember(user_id, _active_entitlement(subscriber.json()))
    except (httpx.HTTPError, ValueError, TypeError):
        return _remember(user_id, False)


def clear_cache() -> None:
    with _lock:
        _cache.clear()


async def is_staff_user(user_id: str) -> bool:
    """profiles.is_staff (team accounts). Not cached: used only by rare admin reads."""
    if settings.auth_disabled:
        return True
    if not settings.supabase_url or not settings.supabase_anon_key:
        return False
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(4.0, connect=2.0)) as client:
            response = await client.get(
                f"{settings.supabase_url}/rest/v1/profiles",
                params={"id": f"eq.{user_id}", "select": "is_staff"},
                headers={"apikey": settings.supabase_anon_key},
            )
        return _staff_from_response(response)
    except (httpx.HTTPError, ValueError, TypeError):
        return False
