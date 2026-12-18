"""Server hardening: local token checks, guests, old builds, upload gating, limits, restarts, TTL."""
from __future__ import annotations

import asyncio
import dataclasses
import json
import os
import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient

from test_api import _auth_settings, client, wait_done  # noqa: F401 - fixtures

USER = "11111111-1111-4111-8111-111111111111"
URL = "https://example.supabase.co"


# ------------------------------------------------------------------ token verification


def _es256_key():
    private = ec.generate_private_key(ec.SECP256R1())
    public_jwk = json.loads(jwt.algorithms.ECAlgorithm.to_jwk(private.public_key()))
    public_jwk.update({"kid": "key-1", "alg": "ES256", "use": "sig"})
    return private, public_jwk


def _claims(**extra):
    now = int(time.time())
    claims = {"sub": USER, "role": "authenticated", "aud": "authenticated", "iss": f"{URL}/auth/v1", "iat": now, "exp": now + 3600}
    claims.update(extra)
    return claims


class _JwksClient:
    """Serves the project's JWKS; fails the test if anything else (Supabase Auth) is asked."""

    calls: list[str] = []
    jwks: dict = {}

    def __init__(self, **_):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_):
        return None

    async def get(self, url, headers=None):
        _JwksClient.calls.append(url)
        assert url == f"{URL}/auth/v1/.well-known/jwks.json", url
        jwks = _JwksClient.jwks

        class R:
            is_success = True
            status_code = 200

            @staticmethod
            def json():
                return jwks

        return R()


@pytest.fixture()
def jwks_project(monkeypatch):
    from app import auth

    private, public_jwk = _es256_key()
    _JwksClient.calls = []
    _JwksClient.jwks = {"keys": [public_jwk]}
    monkeypatch.setattr(auth, "settings", _auth_settings())
    monkeypatch.setattr(auth.httpx, "AsyncClient", _JwksClient)
    return private


def _sign(private, **claims):
    return jwt.encode(_claims(**claims), private, algorithm="ES256", headers={"kid": "key-1"})


def test_asymmetric_token_is_verified_locally_with_cached_jwks(jwks_project):
    from app import auth

    token = _sign(jwks_project)
    for _ in range(5):
        principal = asyncio.run(auth.authenticate(f"Bearer {token}"))
        assert principal.user_id == USER and not principal.anonymous and not principal.legacy
    assert len(_JwksClient.calls) == 1  # one JWKS fetch, no per-request Supabase Auth call


def test_anonymous_guest_token_is_marked(jwks_project):
    from app import auth

    principal = asyncio.run(auth.authenticate(f"Bearer {_sign(jwks_project, is_anonymous=True)}"))
    assert principal.user_id == USER and principal.anonymous


@pytest.mark.parametrize(
    "claims",
    [
        {"exp": int(time.time()) - 3600},  # expired
        {"iss": "https://evil.example/auth/v1"},  # another project
        {"aud": "something-else"},
        {"role": "anon"},  # the public anon key itself is not a user
        {"sub": "not-a-uuid"},
    ],
)
def test_bad_tokens_are_refused(jwks_project, claims):
    from app import auth

    with pytest.raises(auth.AuthError) as exc:
        asyncio.run(auth.authenticate(f"Bearer {_sign(jwks_project, **claims)}"))
    assert exc.value.status == 401


def test_token_signed_by_another_key_is_refused(jwks_project):
    from app import auth

    other, _ = _es256_key()
    with pytest.raises(auth.AuthError):
        asyncio.run(auth.authenticate(f"Bearer {_sign(other)}"))


def test_hs256_project_secret_is_verified_without_network(monkeypatch):
    from app import auth

    secret = "project-jwt-secret-at-least-32-bytes-long"
    monkeypatch.setattr(auth, "settings", _auth_settings(supabase_jwt_secret=secret))

    class NoNetwork:
        def __init__(self, **_):
            raise AssertionError("must not call Supabase")

    monkeypatch.setattr(auth.httpx, "AsyncClient", NoNetwork)
    token = jwt.encode(_claims(), secret, algorithm="HS256")
    assert asyncio.run(auth.authenticate(f"Bearer {token}")).user_id == USER
    forged = jwt.encode(_claims(), "x" * 40, algorithm="HS256")
    with pytest.raises(auth.AuthError):
        asyncio.run(auth.authenticate(f"Bearer {forged}"))


def test_legacy_mode_serves_old_builds_but_never_downgrades_bad_tokens(monkeypatch):
    from app import auth

    monkeypatch.setattr(auth, "settings", _auth_settings(legacy_clients=True))
    principal = asyncio.run(auth.authenticate(None, "1.2.3.4"))
    assert principal.legacy and principal.user_id == auth.LEGACY_USER_ID
    assert principal.quota_key.startswith("ip:") and "1.2.3.4" not in principal.quota_key
    with pytest.raises(auth.AuthError):
        asyncio.run(auth.authenticate("Bearer garbage", "1.2.3.4"))


def test_legacy_mode_is_off_by_default(monkeypatch):
    from app import auth

    monkeypatch.setattr(auth, "settings", _auth_settings())
    with pytest.raises(auth.AuthError) as exc:
        asyncio.run(auth.authenticate(None))
    assert exc.value.status == 401


# ------------------------------------------------------------------ the API with real auth


@pytest.fixture()
def secured(client, monkeypatch):  # noqa: F811 - pytest fixture
    """The test client without the auth override: requests go through auth.authenticate."""
    from app import auth, main

    main.app.dependency_overrides.pop(main.require_user, None)
    secret = "project-jwt-secret-at-least-32-bytes-long"
    monkeypatch.setattr(auth, "settings", _auth_settings(supabase_jwt_secret=secret))
    return client, (lambda **c: {"Authorization": "Bearer " + jwt.encode(_claims(**c), secret, algorithm="HS256")})


def test_upload_is_refused_before_the_body_is_parsed(secured, monkeypatch, tmp_path):
    from starlette.requests import Request

    client, _ = secured
    parsed = []
    original = Request.form

    def spy(self, *a, **k):
        parsed.append(True)
        return original(self, *a, **k)

    monkeypatch.setattr(Request, "form", spy)
    res = client.post("/jobs", files={"file": ("song.mp3", b"ID3" + b"x" * 4096, "audio/mpeg")})
    assert res.status_code == 401
    assert parsed == []
    assert not any(p.is_dir() and p.name not in ("videos",) for p in tmp_path.iterdir())


def test_signed_in_upload_works_and_is_private(secured):
    client, headers = secured
    res = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")}, headers=headers())
    assert res.status_code == 200, res.text
    job_id = res.json()["id"]
    end = time.time() + 5
    while client.get(f"/jobs/{job_id}", headers=headers()).json()["status"] not in ("done", "failed"):
        assert time.time() < end
        time.sleep(0.05)
    other = headers(sub="22222222-2222-4222-8222-222222222222")
    assert client.get(f"/jobs/{job_id}", headers=other).status_code == 404
    assert client.get(f"/jobs/{job_id}").status_code == 401


def test_anonymous_guest_is_free_even_if_lookup_says_pro(secured, monkeypatch):
    from app import main

    client, headers = secured

    async def always_pro(_):
        return True

    monkeypatch.setattr(main, "is_pro_user", always_pro)
    monkeypatch.setattr(main, "is_pro_user_sync", lambda _user_id: True)
    guest = headers(is_anonymous=True)
    ok = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")}, data={"quality": "clean"}, headers=guest)
    assert ok.status_code == 200
    job_id = ok.json()["id"]
    end = time.time() + 5
    while client.get(f"/jobs/{job_id}", headers=guest).json()["status"] not in ("done", "failed"):
        assert time.time() < end
        time.sleep(0.05)
    # WAV export is still Pro-only, and a guest is Free even when the entitlement lookup says Pro.
    wav = client.post(f"/jobs/{job_id}/mix", json={"format": "wav"}, headers=guest)
    assert wav.status_code == 403


def test_old_build_without_token_works_in_legacy_mode(secured):
    from app import auth

    client, headers = secured
    auth.settings.legacy_clients = True  # a SimpleNamespace from `secured`, restored after the test
    res = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")})
    assert res.status_code == 200, res.text
    job_id = res.json()["id"]
    assert client.get(f"/jobs/{job_id}").status_code == 200
    # A signed-in user cannot read the shared legacy jobs.
    assert client.get(f"/jobs/{job_id}", headers=headers()).status_code == 404


# ------------------------------------------------------------------ guard: size, rate, kill switch


@pytest.fixture()
def guard_settings(monkeypatch):
    from app import guard, main

    def apply(**changes):
        monkeypatch.setattr(guard, "settings", dataclasses.replace(main.settings, **changes))

    return apply


def test_oversized_upload_is_refused_from_content_length(client, guard_settings):  # noqa: F811
    guard_settings(max_upload_bytes=1024, max_video_upload_bytes=1024)
    res = client.post("/jobs", files={"file": ("song.mp3", b"x" * (3 * 1024 * 1024), "audio/mpeg")})
    assert res.status_code == 413


def test_streamed_body_over_the_limit_is_cut(client, guard_settings):  # noqa: F811
    guard_settings(max_upload_bytes=1024, max_video_upload_bytes=1024)

    def chunks():
        for _ in range(4):
            yield b"x" * (1024 * 1024)

    res = client.post("/takes", content=chunks(), headers={"Content-Type": "multipart/form-data; boundary=abc"})
    assert res.status_code == 413


def test_json_endpoints_take_small_bodies_only(client):  # noqa: F811
    res = client.post("/studio/mix", content=b"{" + b" " * (2 * 1024 * 1024) + b"}", headers={"Content-Type": "application/json"})
    assert res.status_code == 413


def test_requests_per_ip_are_rate_limited(client, guard_settings):  # noqa: F811
    guard_settings(requests_per_minute=5)
    codes = [client.get("/health").status_code for _ in range(7)]
    assert codes[:5] == [200] * 5 and codes[5] == 429


def test_uploads_per_hour_are_limited(client, guard_settings):  # noqa: F811
    guard_settings(uploads_per_hour=2)
    codes = [client.post("/takes", files={"file": ("t.txt", b"x", "text/plain")}).status_code for _ in range(3)]
    assert codes[2] == 429 and 429 not in codes[:2]


def test_kill_switch_refuses_new_work_but_keeps_reading(client, guard_settings):  # noqa: F811
    job_id = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")}).json()["id"]
    wait_done(client, job_id)
    guard_settings(paused=True)
    assert client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")}).status_code == 503
    assert client.get(f"/jobs/{job_id}").status_code == 200
    assert client.get(f"/jobs/{job_id}/stems/drums.mp3").status_code == 200


def test_daily_spend_guard_answers_503(client, monkeypatch):  # noqa: F811
    from app import main, usage

    monkeypatch.setattr(usage, "settings", dataclasses.replace(main.settings, daily_split_limit=1))
    assert client.post("/jobs", files={"file": ("a.mp3", b"ID3fake", "audio/mpeg")}).status_code == 200
    res = client.post("/jobs", files={"file": ("b.mp3", b"ID3fake", "audio/mpeg")})
    assert res.status_code == 503 and "Retry-After" in res.headers


# ------------------------------------------------------------------ restarts and file lifetime


def test_queued_job_survives_restart(tmp_path):
    from app import jobs, worker

    job_dir = tmp_path / "abc123"
    job_dir.mkdir()
    (job_dir / "source.mp3").write_bytes(b"ID3fake")
    store = jobs.JobStore()
    job = store.create("abc123", job_dir / "source.mp3", USER, "clean")
    job.status = "running"
    job.save()

    fresh = jobs.JobStore()
    assert fresh.restore(tmp_path) == 1
    restored = fresh.get("abc123")
    assert restored.status == "queued" and restored.owner_id == USER and restored.quality == "clean"
    assert [j.id for j in fresh.pending()] == ["abc123"]

    w = worker.Worker()
    monkey_store = worker.store
    worker.store = fresh
    try:
        assert w.resume_pending() == 1
        assert w.queue_size() == 1
    finally:
        worker.store = monkey_store


def test_old_ownerless_tracks_stay_with_old_builds_only_in_legacy_mode(tmp_path):
    from app import jobs

    stems = tmp_path / "oldjob" / "stems"
    stems.mkdir(parents=True)
    for name in jobs.STEMS:
        (stems / f"{name}.mp3").write_bytes(b"x")
    assert jobs.JobStore().restore(tmp_path) == 0
    store = jobs.JobStore()
    assert store.restore(tmp_path, legacy_owner="legacy") == 1
    assert store.get("oldjob").owner_id == "legacy"


def test_failed_job_survives_restart_as_failed(tmp_path):
    from app import jobs

    job_dir = tmp_path / "bad1"
    job_dir.mkdir()
    store = jobs.JobStore()
    job = store.create("bad1", job_dir / "source.mp3", USER)
    job.status, job.error = "failed", "Трек длиннее 10 минут"
    job.save()
    fresh = jobs.JobStore()
    fresh.restore(tmp_path)
    assert fresh.get("bad1").status == "failed" and fresh.get("bad1").error == "Трек длиннее 10 минут"
    assert fresh.pending() == []


def test_unfinished_job_whose_file_is_gone_fails_clearly(tmp_path):
    from app import jobs

    job_dir = tmp_path / "gone1"
    job_dir.mkdir()
    store = jobs.JobStore()
    store.create("gone1", job_dir / "source.mp3", USER).save()
    fresh = jobs.JobStore()
    fresh.restore(tmp_path)
    assert fresh.get("gone1").status == "failed" and "Загрузи" in fresh.get("gone1").error


def test_upload_writes_job_record_at_once(client, tmp_path, monkeypatch):  # noqa: F811
    from app import main

    monkeypatch.setattr(main.worker, "submit", lambda _job_id: True)  # never processed
    job_id = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")}).json()["id"]
    meta = json.loads((tmp_path / job_id / "job.json").read_text(encoding="utf-8"))
    assert meta["status"] == "queued" and meta["owner_id"] == USER


def _age(path, days):
    t = time.time() - days * 86400
    os.utime(path, (t, t))


def test_janitor_removes_old_files_only(tmp_path, monkeypatch):
    from app import config, jobs, janitor, usage

    settings = dataclasses.replace(config.Settings(), data_dir=tmp_path, job_ttl_days=30, take_ttl_days=7, export_ttl_hours=24)
    monkeypatch.setattr(janitor, "settings", settings)
    monkeypatch.setattr(usage, "settings", settings)
    store = jobs.JobStore()
    monkeypatch.setattr(janitor, "store", store)

    def job(name, days, status="done"):
        d = tmp_path / name
        (d / "stems").mkdir(parents=True)
        src = d / "source.mp3"
        src.write_bytes(b"x")
        _age(src, days)
        j = store.create(name, src, USER)
        j.status = status
        return d

    old = job("old", 31)
    fresh = job("fresh", 2)
    busy = job("busy", 40, status="running")
    export = fresh / "mix-1234.mp3"
    export.write_bytes(b"x")
    _age(export, 2)
    takes = tmp_path / "takes"
    (takes / "oldtake").mkdir(parents=True)
    (takes / "newtake").mkdir(parents=True)
    _age(takes / "oldtake", 8)
    studio = tmp_path / "studio"
    studio.mkdir()
    (studio / "mix-a.wav").write_bytes(b"x")
    _age(studio / "mix-a.wav", 2)

    removed = janitor.sweep()
    assert not old.exists() and store.get("old") is None
    assert fresh.exists() and not export.exists()
    assert busy.exists()  # never delete work in progress
    assert not (takes / "oldtake").exists() and (takes / "newtake").exists()
    assert not (studio / "mix-a.wav").exists()
    assert removed["jobs"] == 1 and removed["takes"] == 1 and removed["exports"] == 2


def test_rate_window_counts_sessions_separately(client, guard_settings):  # noqa: F811
    """A wrong client address behind a proxy must not throttle all signed-in users together."""
    guard_settings(requests_per_minute=3)
    a = {"Authorization": "Bearer token-a"}
    b = {"Authorization": "Bearer token-b"}
    assert [client.get("/health", headers=a).status_code for _ in range(4)][-1] == 429
    assert client.get("/health", headers=b).status_code == 200


def test_network_cap_applies_to_guests_not_accounts(secured, monkeypatch):
    from app import main, usage

    client, headers = secured
    monkeypatch.setattr(usage, "settings", dataclasses.replace(main.settings, free_splits_per_ip_day=1))
    up = lambda h: client.post("/jobs", files={"file": ("a.mp3", b"ID3fake", "audio/mpeg")}, headers=h).status_code  # noqa: E731
    assert up(headers(sub="33333333-3333-4333-8333-333333333333", is_anonymous=True)) == 200
    assert up(headers(sub="44444444-4444-4444-8444-444444444444", is_anonymous=True)) == 429
    assert up(headers(sub="55555555-5555-4555-8555-555555555555")) == 200


def test_free_limit_is_per_day_and_pro_interest_is_counted(client, monkeypatch):  # noqa: F811
    from app import main

    for i in range(3):
        res = client.post("/jobs", files={"file": (f"{i}.mp3", b"ID3fake", "audio/mpeg")})
        assert res.status_code == 200
        wait_done(client, res.json()["id"])
    res = client.post("/jobs", files={"file": ("4.mp3", b"ID3fake", "audio/mpeg")})
    assert res.status_code == 429 and "сегодня" in res.json()["detail"]
    assert 0 < int(res.headers["Retry-After"]) <= 24 * 3600

    assert client.post("/interest/pro", json={"source": "limit"}).status_code == 200
    assert client.post("/interest/pro", json={"source": "limit"}).status_code == 200

    async def not_staff(_):
        return False

    monkeypatch.setattr(main, "is_staff_user", not_staff)
    assert client.get("/interest/pro").status_code == 404

    async def staff(_):
        return True

    monkeypatch.setattr(main, "is_staff_user", staff)
    summary = client.get("/interest/pro").json()
    assert summary["taps"] == 2 and summary["people"] == 1 and summary["people_at_limit"] == 1

