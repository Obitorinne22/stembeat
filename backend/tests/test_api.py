"""API flow with Demucs/ffmpeg/librosa stubbed out, so it runs without a GPU."""

from __future__ import annotations

import asyncio
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("STEMBEAT_DATA_DIR", str(tmp_path))
    import importlib

    from app import audio, clips, config, entitlements, jobs, main, usage, worker

    importlib.reload(config)
    importlib.reload(jobs)
    importlib.reload(worker)
    importlib.reload(main)
    entitlements.clear_cache()
    monkeypatch.setattr(entitlements, "settings", main.settings)
    monkeypatch.setattr(usage, "settings", main.settings)
    monkeypatch.setattr(clips, "settings", main.settings)
    clips._clips.clear()
    clips.on_saved = None

    def fake_copy(src: Path, dst: Path, *_):
        dst.write_bytes(src.read_bytes() if src.exists() else b"x")
        return dst

    def fake_separate(wav, out_dir, model, device, on_progress, **_kw):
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

    main.app.dependency_overrides[main.require_user] = lambda: "11111111-1111-4111-8111-111111111111"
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
    from app import audio, main

    monkeypatch.setattr(main, "is_pro_user_sync", lambda _user_id: True)
    calls = {}

    def fake_mix(stems, dst, bitrate, fx=None):
        calls["stems"] = {k: v for k, (_, v) in stems.items()}
        calls["fx"] = fx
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
    assert calls["fx"] is None

    res = client.post(f"/jobs/{job_id}/mix", json={"format": "mp3", "fx": {"pitch": 2, "echo": 0.5, "tempo": 0.9}})
    assert res.status_code == 200
    assert calls["fx"].pitch == 2 and calls["fx"].tempo == 0.9 and calls["fx"].bpm == 92.0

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


def test_fx_chain_is_neutral_by_default():
    from app.audio import Fx

    assert Fx().color() == []
    assert Fx(filter=0.51).color() == []
    chain = Fx(pitch=-2, reverb=0.4, echo=0.3, filter=0.2, bpm=120).color()
    assert chain[0].startswith("asetrate=") and chain[2].startswith("atempo=")
    assert any(c.startswith("aecho=0.85:0.9:375") for c in chain)  # dotted eighth at 120 BPM
    assert any(c.startswith("lowpass=") for c in chain)
    assert Fx(filter=0.9).color()[-1].startswith("highpass=")
    assert Fx(pitch=1).color_key() != Fx(pitch=2).color_key()


def test_fx_stem_render_is_cached(client, monkeypatch):
    from app import audio

    renders = []

    def fake_render(src, dst, fx, bitrate):
        renders.append(fx.pitch)
        dst.write_bytes(b"FX")
        return dst

    monkeypatch.setattr(audio, "render_stem", fake_render)
    job_id = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")}).json()["id"]
    wait_done(client, job_id)

    plain = client.get(f"/jobs/{job_id}/stems/vocals.mp3")
    assert plain.status_code == 200 and renders == []
    a = client.get(f"/jobs/{job_id}/stems/vocals.mp3?pitch=2")
    b = client.get(f"/jobs/{job_id}/stems/vocals.mp3?pitch=2")
    assert a.content == b"FX" and b.content == b"FX"
    assert renders == [2]


def test_real_ffmpeg_fx(tmp_path):
    """The Тон/Эффекты filter graph runs in real ffmpeg, on one stem and on the mix."""
    import shutil
    import subprocess

    if not shutil.which("ffmpeg"):
        pytest.skip("no ffmpeg")
    from app import audio

    src = tmp_path / "v.mp3"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", str(src)], check=True)
    def length(p):
        r = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)],
            capture_output=True, text=True, check=True,
        )
        return float(r.stdout)

    fx = audio.Fx(pitch=3, reverb=0.5, echo=0.5, filter=0.8, limit=0.2, normalize=True, tempo=1.25, bpm=100)
    out = audio.render_stem(src, tmp_path / "v-fx.mp3", fx, "192k")
    assert out.stat().st_size > 1000
    assert abs(length(out) - 2.0) < 0.2  # pitch keeps the length
    mixed = audio.mix({"vocals": (src, 1.0)}, tmp_path / "m.wav", "192k", fx)
    assert abs(length(mixed) - 1.6) < 0.2  # tempo 1.25 shortens it


def test_split_tracks_survive_restart(client, tmp_path):
    """After a restart the stems of an already split track are still served."""
    import importlib

    from app import jobs, main, worker

    job_id = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")}).json()["id"]
    wait_done(client, job_id)
    # A track split before job.json existed: only its stems are on disk.
    old = tmp_path / "oldjob" / "stems"
    old.mkdir(parents=True)
    for name in jobs.STEMS:
        (old / f"{name}.mp3").write_bytes(b"x")

    importlib.reload(jobs)
    importlib.reload(worker)
    importlib.reload(main)
    main.app.dependency_overrides[main.require_user] = lambda: "11111111-1111-4111-8111-111111111111"
    with TestClient(main.app) as fresh:
        info = fresh.get(f"/jobs/{job_id}").json()
        assert info["status"] == "done" and info["bpm"] == 92.0 and info["key"] == "A minor"
        assert fresh.get(f"/jobs/{job_id}/stems/vocals.mp3").status_code == 200
        assert fresh.get("/jobs/oldjob/stems/bass.mp3").status_code == 404
        assert fresh.get("/jobs/nope").status_code == 404


def test_peaks_for_dj_waves_are_cached(client, monkeypatch):
    from app import audio

    calls = []

    def fake_peaks(path, hop=0.05):
        calls.append(path.name)
        return [0, 50, 100]

    monkeypatch.setattr(audio, "peaks", fake_peaks)
    job = client.post("/jobs", files={"file": ("a.mp3", b"x", "audio/mpeg")}).json()
    wait_done(client, job["id"])
    res = client.get(f"/jobs/{job['id']}/peaks")
    assert res.status_code == 200
    body = res.json()
    assert body["hop"] == 0.05
    assert body["stems"]["drums"] == [0, 50, 100]
    assert sorted(body["stems"]) == ["bass", "drums", "other", "vocals"]
    client.get(f"/jobs/{job['id']}/peaks")
    assert len(calls) == 4  # second request came from the cache
    assert client.get("/jobs/nope/peaks").status_code == 404


def test_video_upload_is_split_like_audio(client):
    res = client.post("/jobs", files={"file": ("concert.MOV", b"\x00\x00\x00\x18ftypqt", "video/quicktime")})
    assert res.status_code == 200
    info = wait_done(client, res.json()["id"])
    assert info["status"] == "done"
    assert sorted(info["stems_ready"]) == sorted(["vocals", "drums", "bass", "other"])


def test_real_ffmpeg_sound_from_video(tmp_path):
    """A real MP4 (picture + tone): its sound becomes the WAV; a silent video says so plainly."""
    import shutil
    import subprocess

    from app import audio

    if not shutil.which("ffmpeg"):
        pytest.skip("ffmpeg not installed")
    lavfi = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=64x64:d=2"]
    clip = tmp_path / "clip.mp4"
    subprocess.run(
        [*lavfi, "-f", "lavfi", "-i", "sine=f=440:d=2", "-shortest", "-c:v", "libx264", "-c:a", "aac", str(clip)],
        check=True,
    )
    wav = audio.to_wav(clip, tmp_path / "input.wav")
    secs = audio.probe_seconds(wav)
    assert secs and 1.5 < secs < 2.5

    mute = tmp_path / "mute.mp4"
    subprocess.run([*lavfi, "-c:v", "libx264", str(mute)], check=True)
    with pytest.raises(audio.UserError, match="нет звука"):
        audio.to_wav(mute, tmp_path / "mute.wav")


def test_split_on_remote_gpu(client, monkeypatch):
    """Cloud mode: the split runs in another container and streams progress, then the stems."""
    from app import jobs, main, worker

    async def pro_user(_user_id):
        return True

    monkeypatch.setattr(main, "is_pro_user", pro_user)

    seen: list[str] = []

    def fake_remote(source: bytes, ext: str, quality: str):
        assert source == b"ID3fake" and ext == ".mp3" and quality == "best"
        yield ("progress", 0.5, "Отделяем бас")
        meta = {"duration": 200.0, "bpm": 120.0, "key": "C major", "beat_offset": 0.25}
        yield ("done", meta, {name: name.encode() for name in jobs.STEMS})
        seen.append("finished")

    worker.remote_split = fake_remote
    saved: list[bool] = []
    worker.on_saved = lambda: saved.append(True)
    try:
        res = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")}, data={"quality": "best"})
        info = wait_done(client, res.json()["id"])
        assert info["status"] == "done", info
        assert info["quality"] == "best"
        assert (info["bpm"], info["key"], info["duration"]) == (120.0, "C major", 200.0)
        assert client.get(f"/jobs/{info['id']}/stems/bass.mp3").content == b"bass"
        deadline = time.time() + 2
        while not saved and time.time() < deadline:
            time.sleep(0.01)
        assert saved == [True]
    finally:
        worker.remote_split = None
        worker.on_saved = None


def test_remote_split_error_reaches_the_app(client):
    from app import worker

    def fake_remote(source: bytes, ext: str, quality: str):
        yield ("error", "Трек длиннее 10 минут")

    worker.remote_split = fake_remote
    try:
        res = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")})
        info = wait_done(client, res.json()["id"])
        assert (info["status"], info["error"]) == ("failed", "Трек длиннее 10 минут")
    finally:
        worker.remote_split = None


def test_job_resources_are_isolated_between_users(client):
    from app import main

    job_id = client.post("/jobs", files={"file": ("private.mp3", b"ID3fake", "audio/mpeg")}).json()["id"]
    wait_done(client, job_id)

    main.app.dependency_overrides[main.require_user] = lambda: "22222222-2222-4222-8222-222222222222"
    assert client.get(f"/jobs/{job_id}").status_code == 404
    assert client.get(f"/jobs/{job_id}/stems/vocals.mp3").status_code == 404
    assert client.get(f"/jobs/{job_id}/peaks").status_code == 404
    assert client.post(f"/jobs/{job_id}/mix", json={"format": "mp3"}).status_code == 404
    assert client.delete(f"/jobs/{job_id}").status_code == 404


def test_legacy_job_without_owner_is_not_restored(tmp_path):
    from app.jobs import JobStore, STEMS

    old = tmp_path / "legacy-job" / "stems"
    old.mkdir(parents=True)
    for name in STEMS:
        (old / f"{name}.mp3").write_bytes(b"old")
    store = JobStore()
    assert store.restore(tmp_path) == 0
    assert store.get("legacy-job") is None


def _auth_settings(**extra):
    from types import SimpleNamespace

    base = dict(
        auth_disabled=False,
        legacy_clients=False,
        trust_proxy=False,
        supabase_url="https://example.supabase.co",
        supabase_anon_key="public-anon-key",
        supabase_jwt_secret="",
    )
    base.update(extra)
    return SimpleNamespace(**base)


def test_supabase_auth_requires_bearer_token(monkeypatch):
    from app import auth

    monkeypatch.setattr(auth, "settings", _auth_settings())
    with pytest.raises(auth.AuthError) as exc:
        asyncio.run(auth.authenticate(None))
    assert exc.value.status == 401


def test_supabase_auth_resolves_user_id(monkeypatch):
    import jwt

    from app import auth

    expected = "11111111-1111-4111-8111-111111111111"
    # A project without a JWT secret configured: the token is checked by Supabase Auth itself.
    token = jwt.encode({"sub": expected, "role": "authenticated"}, "unknown-secret-xxxxxxxxxxxxxxxxxxxxxxxx", algorithm="HS256")
    calls = []

    class FakeResponse:
        status_code = 200
        is_success = True

        @staticmethod
        def json():
            return {"id": expected}

    class FakeClient:
        def __init__(self, **kwargs):
            assert kwargs["timeout"].connect == 2.0

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def get(self, url, headers):
            calls.append(url)
            assert url == "https://example.supabase.co/auth/v1/user"
            assert headers["apikey"] == "public-anon-key"
            assert headers["Authorization"] == f"Bearer {token}"
            return FakeResponse()

    auth.clear_caches()
    monkeypatch.setattr(auth, "settings", _auth_settings())
    monkeypatch.setattr(auth.httpx, "AsyncClient", FakeClient)
    assert asyncio.run(auth.authenticate(f"Bearer {token}")).user_id == expected
    # Polling every 1.5 s must not ask Supabase every time.
    assert asyncio.run(auth.authenticate(f"Bearer {token}")).user_id == expected
    assert len(calls) == 1


def test_video_status_and_file_are_private_to_owner(client, tmp_path):
    from app import clips, main

    clip_id = "privateclip01"
    clips._clips[clip_id] = clips.Clip(
        id=clip_id,
        owner_id="11111111-1111-4111-8111-111111111111",
        status="done",
        progress=1.0,
        created=time.time(),
    )
    main.app.dependency_overrides[main.require_user] = lambda: "22222222-2222-4222-8222-222222222222"
    assert client.get(f"/videos/{clip_id}").status_code == 404
    assert client.get(f"/videos/{clip_id}.mp4").status_code == 404



def test_free_user_can_request_best_quality(client, monkeypatch):
    from app import main

    monkeypatch.setattr(main, "is_pro_user_sync", lambda _user_id: False)

    async def not_pro(_user_id):
        return False

    monkeypatch.setattr(main, "is_pro_user", not_pro)
    response = client.post(
        "/jobs",
        files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")},
        data={"quality": "best"},
    )
    assert response.status_code == 200, response.text
    assert response.json()["quality"] == "best"


def test_free_user_cannot_export_wav(client, monkeypatch):
    from app import main

    monkeypatch.setattr(main, "is_pro_user_sync", lambda _user_id: False)
    job_id = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")}).json()["id"]
    wait_done(client, job_id)
    response = client.post(f"/jobs/{job_id}/mix", json={"format": "wav"})
    assert response.status_code == 403


def test_api_fails_closed_when_supabase_auth_is_not_configured(client, monkeypatch):
    from app import auth, main

    monkeypatch.setattr(auth, "settings", _auth_settings(supabase_url="", supabase_anon_key=""))
    main.app.dependency_overrides.pop(main.require_user, None)
    response = client.get("/jobs/not-a-real-job")
    assert response.status_code == 503


def test_api_rejects_upload_when_global_queue_is_full(client, monkeypatch):
    from app import main

    monkeypatch.setattr(main.worker, "submit", lambda _job_id: False)
    response = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")})
    assert response.status_code == 503


def test_api_rejects_more_than_two_active_jobs_per_account(client):
    from app import usage

    user_id = "11111111-1111-4111-8111-111111111111"
    usage.reserve("queued-a", user_id, "pro")
    usage.reserve("queued-b", user_id, "pro")
    response = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")})
    assert response.status_code == 429


def test_cors_rejects_untrusted_origin(client):
    response = client.options(
        "/jobs",
        headers={
            "Origin": "https://untrusted.example",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )
    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers


def test_cors_allows_configured_expo_origin(client):
    response = client.options(
        "/jobs",
        headers={
            "Origin": "http://localhost:8081",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:8081"


def test_video_sound_reaches_the_split_like_mp3(tmp_path):
    """MP4 / MOV with the same music as an MP3: the splitter gets the same 44.1 kHz stereo sound
    (left and right kept apart, same spectrum), so Demucs splits a video exactly as well as the
    MP3. The quality is then only as good as the sound inside the video."""
    import shutil
    import subprocess

    import numpy as np
    import soundfile as sf

    from app import audio

    if not shutil.which("ffmpeg"):
        pytest.skip("ffmpeg not installed")
    sr, n = 44100, 44100 * 3
    t = np.arange(n) / sr
    left = 0.3 * np.sin(2 * np.pi * 220 * t) + 0.1 * np.sin(2 * np.pi * 3300 * t)
    right = 0.3 * np.sin(2 * np.pi * 660 * t) + 0.1 * np.sin(2 * np.pi * 5100 * t)
    src = tmp_path / "src.wav"
    sf.write(str(src), np.stack([left, right]).T.astype(np.float32), sr)
    ff = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y"]
    mp3 = tmp_path / "song.mp3"
    subprocess.run([*ff, "-i", str(src), "-b:a", "320k", str(mp3)], check=True)
    videos = []
    for name, rate in (("clip.mp4", "256k"), ("clip.mov", "128k")):
        v = tmp_path / name
        subprocess.run(
            [*ff, "-f", "lavfi", "-i", "color=c=black:s=64x64:d=3", "-i", str(src), "-shortest",
             "-c:v", "libx264", "-c:a", "aac", "-b:a", rate, str(v)],
            check=True,
        )
        videos.append(v)

    def spectrum(p):
        data, rate = sf.read(str(audio.to_wav(p, tmp_path / f"{p.name}.wav")), always_2d=True)
        assert rate == 44100 and data.shape[1] == 2
        mid = data[sr // 2 : sr // 2 + sr]  # one second away from the encoders' edges
        return np.stack([np.abs(np.fft.rfft(mid[:, ch])) for ch in (0, 1)])

    ref = spectrum(mp3)
    for v in videos:
        spec = spectrum(v)
        for ch in (0, 1):
            assert np.corrcoef(spec[ch], ref[ch])[0, 1] > 0.99, (v.name, ch)
        # Left stays left: the 220 Hz tone is in the left channel only.
        assert spec[0][220] > 20 * spec[1][220] and spec[1][660] > 20 * spec[0][660]


def test_cloud_sends_the_videos_sound_losslessly(client, monkeypatch, tmp_path):
    """Cloud mode: only the video's sound goes to the GPU worker, as FLAC (lossless), with the same
    quality setting as an MP3 upload."""
    from app import audio, worker

    sent = {}

    def fake_to_wav(src, dst, *_):
        dst.write_bytes(b"fLaC sound")
        return dst

    def remote(data, ext, quality):
        sent.update(data=data, ext=ext, quality=quality)
        yield ("done", {"duration": 3.0, "bpm": 90.0, "key": "A minor", "beat_offset": 0.0},
               {s: b"mp3" for s in ("vocals", "drums", "bass", "other")})

    monkeypatch.setattr(audio, "to_wav", fake_to_wav)
    monkeypatch.setattr(worker, "remote_split", remote)
    res = client.post("/jobs", files={"file": ("clip.mp4", b"\x00\x00\x00\x18ftypmp42", "video/mp4")}, data={"quality": "best"})
    info = wait_done(client, res.json()["id"])
    assert info["status"] == "done", info
    assert sent == {"data": b"fLaC sound", "ext": ".flac", "quality": "best"}


def test_eq_chain_matches_the_app():
    """«Эквалайзер»: 10 bands as ffmpeg filters on the mix, nothing when flat, junk is clamped."""
    from app.audio import Fx

    assert Fx().eq() == [] and Fx(eq={"gains": [0] * 10, "trim": 0}).master()[0].startswith("alimiter")
    fx = Fx(eq={"gains": [6, 0, 0, 0, 0, 3, 0, 0, 0, -20, 99], "trim": -3})
    chain = fx.eq()
    assert chain[0].startswith("bass=g=6.00:f=32")
    assert chain[1] == "equalizer=f=1000:t=q:w=1.41:g=3.00"
    assert chain[2].startswith("treble=g=-12.00:f=16000")
    assert chain[-1] == "volume=-3.00dB"
    assert fx.master()[: len(chain)] == chain and fx.color() == []
    assert Fx(eq={"gains": "nope"}).eq() == []
    # Studio export: the EQ rides on the beat stems, with its own cache key.
    fx.eq_in_color = True
    assert fx.color() == chain and fx.master()[0].startswith("alimiter")
    assert fx.color_key() != Fx().color_key()


def test_real_ffmpeg_eq_boosts_the_band(tmp_path):
    """A +9 dB band at 64 Hz makes a 60 Hz tone louder in the exported file, a 1 kHz tone not."""
    import re
    import shutil
    import subprocess

    if not shutil.which("ffmpeg"):
        pytest.skip("no ffmpeg")
    from app import audio

    def level(p):
        r = subprocess.run(
            ["ffmpeg", "-hide_banner", "-i", str(p), "-af", "volumedetect", "-f", "null", "-"],
            capture_output=True, text=True,
        )
        return float(re.search(r"mean_volume: (-?[\d.]+) dB", r.stderr).group(1))

    gains = [0, 9, 0, 0, 0, 0, 0, 0, 0, 0]
    for hz, boosted in ((60, True), (1000, False)):
        src = tmp_path / f"s{hz}.wav"
        subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"sine=frequency={hz}:duration=2", "-af", "volume=0.1", str(src)],
            check=True,
        )
        flat = audio.mix({"other": (src, 1.0)}, tmp_path / f"f{hz}.wav", "192k", audio.Fx(limit=1))
        eqd = audio.mix({"other": (src, 1.0)}, tmp_path / f"e{hz}.wav", "192k", audio.Fx(limit=1, eq={"gains": gains, "trim": 0}))
        diff = level(eqd) - level(flat)
        assert (diff > 5) if boosted else (abs(diff) < 1), (hz, diff)
