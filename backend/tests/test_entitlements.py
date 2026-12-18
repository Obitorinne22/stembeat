from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from app import entitlements


def test_entitlement_expiration_is_checked():
    active = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
    expired = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    assert entitlements._active_entitlement({
        "subscriber": {"entitlements": {"pro": {"expires_date": active}}}
    })
    assert not entitlements._active_entitlement({
        "subscriber": {"entitlements": {"pro": {"expires_date": expired}}}
    })
    assert entitlements._active_entitlement({
        "subscriber": {"entitlements": {"pro": {"expires_date": None}}}
    })


def test_missing_revenuecat_key_does_not_grant_pro(monkeypatch):
    monkeypatch.setattr(entitlements, "settings", SimpleNamespace(
        auth_disabled=False,
        supabase_url="",
        supabase_anon_key="",
        revenuecat_secret_api_key="",
    ))
    entitlements.clear_cache()
    assert asyncio.run(entitlements.is_pro_user("11111111-1111-4111-8111-111111111111")) is False


def test_staff_profile_grants_pro_without_revenuecat(monkeypatch):
    class Response:
        is_success = True

        @staticmethod
        def json():
            return [{"is_staff": True}]

    class Client:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def get(self, url, **kwargs):
            assert url.endswith("/rest/v1/profiles")
            assert kwargs["headers"] == {"apikey": "anon"}
            return Response()

    monkeypatch.setattr(entitlements, "settings", SimpleNamespace(
        auth_disabled=False,
        supabase_url="https://example.supabase.co",
        supabase_anon_key="anon",
        revenuecat_secret_api_key="",
    ))
    monkeypatch.setattr(entitlements.httpx, "AsyncClient", Client)
    entitlements.clear_cache()
    assert asyncio.run(entitlements.is_pro_user("11111111-1111-4111-8111-111111111111")) is True


def test_revenuecat_active_entitlement_grants_pro(monkeypatch):
    expected_id = "11111111-1111-4111-8111-111111111111"
    expiry = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()

    class Response:
        is_success = True

        def __init__(self, payload):
            self.payload = payload

        def json(self):
            return self.payload

    class Client:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def get(self, url, **kwargs):
            if url.endswith("/rest/v1/profiles"):
                assert kwargs["headers"] == {"apikey": "anon"}
                return Response([])
            assert url.endswith("/v1/subscribers/" + expected_id)
            assert kwargs["headers"]["Authorization"] == "Bearer sk_test"
            return Response({"subscriber": {"entitlements": {"pro": {"expires_date": expiry}}}})

    monkeypatch.setattr(entitlements, "settings", SimpleNamespace(
        auth_disabled=False,
        supabase_url="https://example.supabase.co",
        supabase_anon_key="anon",
        revenuecat_secret_api_key="sk_test",
    ))
    monkeypatch.setattr(entitlements.httpx, "AsyncClient", Client)
    entitlements.clear_cache()
    assert asyncio.run(entitlements.is_pro_user(expected_id)) is True
