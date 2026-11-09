"""API flow with Demucs/ffmpeg/librosa stubbed out, so it runs without a GPU."""

from __future__ import annotations

import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("STEMBEAT_DATA_DIR", str(tmp_path))
    import importlib

    from app import audio, config, jobs, main, worker

    importlib.reload(config)
    importlib.reload(jobs)
    importlib.reload(worker)
    importlib.reload(main)

    def fake_copy(src: Path, dst: Path, *_):
        dst.write_bytes(src.read_bytes() if src.exists() else b"x")
        return dst

    def fake_separate(wav, out_dir, model, device, on_progress):
        out_dir.mkdir(parents=True, exist_ok=True)
        paths = {}
        for i, name in enumerate(jobs.STEMS):
            p = out_dir / f"{name}.wav"
            p.write_bytes(name.encode())
            paths[name] = p
            on_progress((i + 1) / len(jobs.STEMS))
        return paths

    monkeypatch.setattr(audio, "to_wav", fake_copy)
    monkeypatch.setattr(audio, "to_mp3", fake_copy)
    monkeypatch.setattr(audio, "duration", lambda wav: 222.0)
    monkeypatch.setattr(audio, "analyze", lambda wav: (92.0, "A minor", 0.12))
    monkeypatch.setattr(audio, "separate", fake_separate)

    with TestClient(main.app) as c:
        yield c


def wait_done(client, job_id, timeout=5.0):
    end = time.time() + timeout
    while time.time() < end:
        info = client.get(f"/jobs/{job_id}").json()
        if info["status"] in ("done", "failed"):
            return info
        time.sleep(0.05)
    raise AssertionError("job did not finish")


def test_upload_split_and_download(client):
    res = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")})
    assert res.status_code == 200
    job = res.json()
    assert job["status"] in ("queued", "running", "done")

    info = wait_done(client, job["id"])
    assert info["status"] == "done"
    assert info["progress"] == 1.0
    assert info["stems_ready"] == ["vocals", "drums", "bass", "other"]
    assert info["bpm"] == 92.0 and info["beat_offset"] == 0.12 and info["key"] == "A minor" and info["duration"] == 222.0

    stem = client.get(f"/jobs/{job['id']}/stems/drums.mp3")
    assert stem.status_code == 200
    assert stem.headers["content-type"] == "audio/mpeg"
    assert stem.content == b"drums"


def test_rejects_unknown_format(client):
    res = client.post("/jobs", files={"file": ("notes.txt", b"hello", "text/plain")})
    assert res.status_code == 415


def test_unknown_stem_and_job(client):
    assert client.get("/jobs/nope").status_code == 404
    job = client.post("/jobs", files={"file": ("a.wav", b"RIFF", "audio/wav")}).json()
    wait_done(client, job["id"])
    assert client.get(f"/jobs/{job['id']}/stems/piano.mp3").status_code == 404


def test_cancel_deletes_job(client):
    job = client.post("/jobs", files={"file": ("a.m4a", b"x", "audio/mp4")}).json()
    assert client.delete(f"/jobs/{job['id']}").status_code == 200
    assert client.get(f"/jobs/{job['id']}").status_code == 404


def test_too_long_track_fails_with_message(client, monkeypatch):
    from app import audio

    monkeypatch.setattr(audio, "duration", lambda wav: 3600.0)
    job = client.post("/jobs", files={"file": ("long.mp3", b"x", "audio/mpeg")}).json()
    info = wait_done(client, job["id"])
    assert info["status"] == "failed"
    assert "длиннее" in info["error"]


def test_estimate_key_finds_a_minor():
    from app.audio import MINOR, estimate_key
    import numpy as np

    # A minor profile = minor profile rotated to A (index 9).
    assert estimate_key(np.roll(MINOR, 9).tolist()) == "A minor"
    assert estimate_key([0.0] * 12) is None


def test_mix_export(client, monkeypatch):
    from app import audio

    calls = {}

    def fake_mix(stems, dst, bitrate):
        calls["stems"] = {k: v for k, (_, v) in stems.items()}
        dst.write_bytes(b"MIX")
        return dst

    monkeypatch.setattr(audio, "mix", fake_mix)
    job_id = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")}).json()["id"]
    wait_done(client, job_id)

    res = client.post(f"/jobs/{job_id}/mix", json={"volumes": {"vocals": 0, "drums": 0.5}, "format": "wav"})
    assert res.status_code == 200
    assert res.headers["content-type"] == "audio/wav"
    assert res.content == b"MIX"
    assert calls["stems"] == {"vocals": 0.0, "drums": 0.5, "bass": 1.0, "other": 1.0}

    assert client.post(f"/jobs/{job_id}/mix", json={"format": "flac"}).status_code == 400
    assert client.post("/jobs/nope/mix", json={}).status_code == 404


def test_real_ffmpeg_mix(tmp_path):
    """Runs the real ffmpeg filter graph on generated tones."""
    import shutil
    import subprocess

    if not shutil.which("ffmpeg"):
        pytest.skip("no ffmpeg")
    from app import audio

    stems = {}
    for i, name in enumerate(("vocals", "drums", "bass", "other")):
        p = tmp_path / f"{name}.mp3"
        subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"sine=frequency={220 * (i + 1)}:duration=1", str(p)],
            check=True,
        )
        stems[name] = (p, 0.0 if name == "vocals" else 0.8)
    for ext in ("mp3", "wav"):
        out = audio.mix(stems, tmp_path / f"out.{ext}", "192k")
        assert out.stat().st_size > 1000
    with pytest.raises(audio.UserError):
        audio.mix({k: (p, 0.0) for k, (p, _) in stems.items()}, tmp_path / "x.mp3", "192k")
