"""«Сцена» check before publishing: fingerprints, matching rules, receipts, the endpoint."""
from __future__ import annotations

import base64
import dataclasses
import hashlib
import hmac
import json
import shutil
import subprocess

import numpy as np
import pytest

from app import scene_check as sc
from test_api import client  # noqa: F401 - fixture

USER = "11111111-1111-4111-8111-111111111111"
OTHER = "22222222-2222-4222-8222-222222222222"


def _has_chromaprint() -> bool:
    if shutil.which("fpcalc"):
        return True
    if not shutil.which("ffmpeg"):
        return False
    out = subprocess.run(["ffmpeg", "-hide_banner", "-muxers"], capture_output=True, text=True)
    return "chromaprint" in out.stdout


def _tone(path, expr, seconds=40):
    subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"aevalsrc={expr}:s=44100:d={seconds}", "-ac", "2", str(path)],
        check=True,
    )
    return path


@pytest.mark.skipif(not _has_chromaprint(), reason="needs fpcalc or ffmpeg with chromaprint")
def test_same_recording_matches_even_reencoded_and_trimmed(tmp_path):
    a = _tone(tmp_path / "a.wav", "0.4*sin(2*PI*(220+110*sin(t*0.7))*t)*(1+sin(t*3))/2+0.1*sin(2*PI*660*t*(1+0.1*sin(t)))")
    b = _tone(tmp_path / "b.wav", "0.4*sin(2*PI*(330+50*sin(t*1.3))*t)*abs(sin(t*2))+0.2*sin(2*PI*90*t)")
    copy = tmp_path / "copy.mp3"
    subprocess.run(["ffmpeg", "-v", "error", "-i", str(a), "-ss", "3", "-b:a", "128k", str(copy)], check=True)
    fa, _ = sc.fingerprint(a)
    fb, _ = sc.fingerprint(b)
    fc, _ = sc.fingerprint(copy)
    assert sc.similarity(fa, fc)[0] >= sc.MATCH_SCORE
    assert sc.similarity(fa, fb)[0] < sc.MATCH_SCORE
    others = [{"post_id": "p-a", "user_id": OTHER, "fp": sc.encode_fp(fa)}, {"post_id": "p-b", "user_id": OTHER, "fp": sc.encode_fp(fb)}]
    matches = sc.find_matches(fc, others, USER)
    assert [m.post_id for m in matches] == ["p-a"]
    # The same file from its own author is not a match.
    assert sc.find_matches(fc, [{**others[0], "user_id": USER}], USER) == []


def _match(post="p1", coverage=0.9):
    return sc.Match(post, OTHER, 0.95, 120.0, coverage)


def test_decide_sends_another_accounts_recording_to_review():
    assert sc.decide("own", [_match()], None)[0] == "review"
    assert sc.decide("derived", [_match()], None)[0] == "review"
    assert sc.decide("own", [], None) == ("passed", None)


def test_decide_lets_an_open_beat_through_only_when_credited():
    assert sc.decide("open_beat", [_match("beat")], "beat")[0] == "passed"
    assert sc.decide("own", [_match("beat")], "beat")[0] == "review"
    assert sc.decide("open_beat", [_match("other")], "beat")[0] == "review"


def test_decide_allows_one_track_inside_a_long_set():
    assert sc.decide("set", [_match(coverage=0.2)], None)[0] == "passed"
    assert sc.decide("set", [_match(coverage=0.8)], None)[0] == "review"
    assert sc.decide("own", [_match(coverage=0.3)], None)[0] == "passed"


def _body(receipt: str) -> dict:
    payload = receipt.split(".")[0]
    return json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))


def test_receipt_is_signed_with_the_shared_key(monkeypatch):
    monkeypatch.setattr(sc, "settings", dataclasses.replace(sc.settings, scene_check_key="k3y"))
    fp = np.array([1, 2, 3], dtype=np.uint32)
    r = sc.receipt(user_id=USER, path=f"{USER}/x.mp3", verdict="passed", kind="own", fp=fp, duration=1.0, match=None, now=1000)
    payload, sig = r.split(".")
    assert sig == hmac.new(b"k3y", payload.encode(), hashlib.sha256).hexdigest()
    body = _body(r)
    assert body["uid"] == USER and body["path"] == f"{USER}/x.mp3" and body["kinds"] == ["own"]
    assert body["exp"] == 1000 + sc.RECEIPT_TTL
    assert np.array_equal(sc.decode_fp(body["fp"]), fp)


def test_receipt_without_a_key_is_marked_unsigned(monkeypatch):
    monkeypatch.setattr(sc, "settings", dataclasses.replace(sc.settings, scene_check_key=""))
    r = sc.receipt(user_id=USER, path="p", verdict="review", kind="own", fp=np.array([1], dtype=np.uint32), duration=1, match=_match())
    assert r.endswith(".unsigned") and _body(r)["match_post"] == "p1"


@pytest.fixture
def scene(client, monkeypatch):  # noqa: F811
    from app import main

    configured = dataclasses.replace(main.settings, supabase_url="https://example.supabase.co", supabase_anon_key="anon", scene_check_key="k3y")
    monkeypatch.setattr(main, "settings", configured)
    monkeypatch.setattr(sc, "settings", configured)
    calls = {}
    monkeypatch.setattr(sc, "fingerprint", lambda path: (np.arange(400, dtype=np.uint32), 50.0))
    monkeypatch.setattr(sc, "scene_fingerprints", lambda token: calls.setdefault("others", []))

    def fake_upload(token, user_id, data, ext):
        calls["upload"] = (token, user_id, data, ext)
        return f"{user_id}/abc.{ext}"

    monkeypatch.setattr(sc, "upload", fake_upload)
    return calls


def test_check_uploads_the_checked_file_and_returns_a_receipt(client, scene):  # noqa: F811
    res = client.post(
        "/scene/check",
        files={"file": ("mix.mp3", b"ID3fake", "audio/mpeg")},
        data={"kind": "own"},
        headers={"Authorization": "Bearer user-token"},
    )
    assert res.status_code == 200, res.text
    out = res.json()
    assert out["verdict"] == "passed" and out["audioPath"] == f"{USER}/abc.mp3" and out["signed"]
    assert scene["upload"] == ("user-token", USER, b"ID3fake", "mp3")
    assert _body(out["receipt"])["path"] == out["audioPath"]


def test_check_flags_a_copy_of_another_accounts_post(client, scene):  # noqa: F811
    scene["others"] = [{"post_id": "theirs", "user_id": OTHER, "fp": sc.encode_fp(np.arange(400, dtype=np.uint32))}]
    res = client.post("/scene/check", files={"file": ("mix.m4a", b"x", "audio/mp4")}, data={"kind": "own"}, headers={"Authorization": "Bearer t"})
    assert res.status_code == 200, res.text
    assert res.json()["verdict"] == "review" and res.json()["match"]["postId"] == "theirs"


def test_check_refuses_unknown_labels_and_formats(client, scene):  # noqa: F811
    bad_kind = client.post("/scene/check", files={"file": ("a.mp3", b"x")}, data={"kind": "mine"}, headers={"Authorization": "Bearer t"})
    assert bad_kind.status_code == 422
    bad_ext = client.post("/scene/check", files={"file": ("a.flac", b"x")}, data={"kind": "own"}, headers={"Authorization": "Bearer t"})
    assert bad_ext.status_code == 415
