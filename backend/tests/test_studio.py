"""Студия: vocal takes with effects and the final mix. Uses the real ffmpeg; skipped without it."""

from __future__ import annotations

import shutil
import subprocess

import pytest
from fastapi.testclient import TestClient

pytestmark = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="ffmpeg is not installed")


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("STEMBEAT_DATA_DIR", str(tmp_path))
    import importlib

    from app import clips, config, entitlements, jobs, main, usage, worker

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
    main.app.dependency_overrides[main.require_user] = lambda: "11111111-1111-4111-8111-111111111111"
    main.is_pro_user_sync = lambda _user_id: True
    with TestClient(main.app) as c:
        yield c


def tone(path, seconds=2.0, hz=225):
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"sine=frequency={hz}:duration={seconds}",
         "-c:a", "aac", str(path)],
        check=True,
    )


def seconds(data: bytes, tmp_path, name):
    p = tmp_path / name
    p.write_bytes(data)
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)],
        capture_output=True, text=True, check=True,
    )
    return float(out.stdout)


def test_take_effects_and_mix(client, tmp_path):
    src = tmp_path / "take.m4a"
    tone(src)
    res = client.post("/takes", files={"file": ("take.m4a", src.read_bytes(), "audio/mp4")})
    assert res.status_code == 200, res.text
    take = res.json()
    assert 1.9 < take["duration"] < 2.2

    # Trimmed, cleaned, compressed, with echo: the file is the used part plus the echo's tail.
    q = "trim_start=0.5&trim_end=1.5&clean=0.5&comp=0.7&presence=3&echo=0.5&double=0.4&deess=0.3&gain=2"
    res = client.get(f"/takes/{take['id']}.mp3?{q}")
    assert res.status_code == 200, res.text
    assert res.headers["content-type"] == "audio/mpeg"
    assert 3.3 < seconds(res.content, tmp_path, "fx.mp3") < 3.7
    # Cached: the same settings give the same file.
    assert client.get(f"/takes/{take['id']}.mp3?{q}").content == res.content

    res = client.post(
        "/studio/mix",
        json={"takes": [{"id": take["id"], "start": 1.0, "trim_start": 0.5, "trim_end": 1.5, "volume": 0.8,
                         "fx": {"reverb": 0.4, "radio": True}}], "format": "wav"},
    )
    assert res.status_code == 200, res.text
    assert res.headers["content-type"] == "audio/wav"
    # No beat: the mix runs to the end of the last take (1.5 s in, 1 s long, plus a 2.5 s reverb tail).
    assert 4.8 < seconds(res.content, tmp_path, "mix.wav") < 5.2


def test_unknown_take(client):
    assert client.get("/takes/abc.mp3").status_code == 404
    assert client.get("/takes/..%2Fx.mp3").status_code == 404
    res = client.post("/studio/mix", json={"takes": [{"id": "nope"}]})
    assert res.status_code == 404


def test_autotune_snaps_to_key():
    np = pytest.importorskip("numpy")
    librosa = pytest.importorskip("librosa")
    from app.vocal import autotune, scale_pcs, snap_midi

    assert scale_pcs("A minor") == [0, 2, 4, 5, 7, 9, 11]
    assert snap_midi(61.4, scale_pcs("C major")) == 62.0

    sr = 22050
    t = np.arange(sr * 2) / sr
    y = (0.3 * np.sign(np.sin(2 * np.pi * 225 * t))).astype(np.float32)  # between A3 and A#3
    out = autotune(y, sr, 1.0, "A minor")
    f0 = librosa.yin(out, fmin=70, fmax=900, sr=sr)
    assert abs(float(np.median(f0)) - 220) < 2.5


def test_mix_over_split_track(client, tmp_path):
    from app import main

    job_dir = main.settings.data_dir / "job1"
    (job_dir / "stems").mkdir(parents=True)
    for s in main.STEMS:
        subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=110:duration=4",
             "-c:a", "libmp3lame", str(job_dir / "stems" / f"{s}.mp3")],
            check=True,
        )
    job = main.store.create("job1", job_dir / "source.mp3", "11111111-1111-4111-8111-111111111111")
    job.status, job.bpm, job.key = "done", 120.0, "A minor"

    src = tmp_path / "take.m4a"
    tone(src, 1.0)
    take = client.post("/takes", files={"file": ("take.m4a", src.read_bytes(), "audio/mp4")}).json()
    res = client.post(
        "/studio/mix",
        json={
            "job_id": "job1",
            "volumes": {"vocals": 0, "drums": 1, "bass": 1, "other": 1},
            "takes": [{"id": take["id"], "start": 3.5, "fx": {"echo": 0.5}}],
            "beat_fx": {"pitch": 2, "reverb": 0.3},
            "key": "B minor",
        },
    )
    assert res.status_code == 200, res.text
    # The beat sets the length, even when a take runs past its end.
    assert 3.9 < seconds(res.content, tmp_path, "mix.mp3") < 4.2
    assert any((job_dir / "fx").iterdir())


def test_polish_levels_voice_and_masters_loud(tmp_path):
    """«Свести» with polish: a quiet take comes up to sit over the beat, the song ends near MASTER_LUFS."""
    from app import vocal

    beat = tmp_path / "beat.wav"
    voice = tmp_path / "voice.wav"
    for path, hz, vol in ((beat, 1000, 2.0), (voice, 2500, 0.1)):
        subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"sine=frequency={hz}:duration=6",
             "-af", f"volume={vol}", "-ar", "44100", str(path)],
            check=True,
        )
    gain = vocal.voice_gain([(beat, 1.0)], [(voice, 0.0, 1.0)], tmp_path)
    assert gain == 12.0  # very quiet voice: lifted by the most allowed

    plain = vocal.mix([(beat, 1.0)], [(voice, 0.0, 1.0)], tmp_path / "plain.wav", "192k")
    loud = vocal.mix([(beat, 1.0)], [(voice, 0.0, 1.0)], tmp_path / "loud.wav", "192k", polish=True)
    assert vocal.loudness(loud) > vocal.loudness(plain)
    assert abs(vocal.loudness(loud) - vocal.MASTER_LUFS) < 1.5
    assert not (tmp_path / "loud.pre.wav").exists()


def test_take_is_private_to_its_owner(client, tmp_path):
    from app import main

    src = tmp_path / "private-take.m4a"
    tone(src, 1.0)
    take = client.post("/takes", files={"file": ("private.m4a", src.read_bytes(), "audio/mp4")}).json()
    main.app.dependency_overrides[main.require_user] = lambda: "22222222-2222-4222-8222-222222222222"
    assert client.get(f"/takes/{take['id']}.mp3").status_code == 404
    assert client.post("/studio/mix", json={"takes": [{"id": take["id"]}]}).status_code == 404


def test_take_duration_is_bounded(client, monkeypatch):
    from app import vocal

    monkeypatch.setattr(vocal, "prepare", lambda _src, _out: 601.0)
    response = client.post("/takes", files={"file": ("long.m4a", b"audio", "audio/mp4")})
    assert response.status_code == 413
