"""TikTok / Reels video: the API flow with the mix and the drawing stubbed, plus one real short render."""

from __future__ import annotations

import json
import shutil
import subprocess
import time
from pathlib import Path

import pytest

from test_api import client, wait_done  # noqa: F401 - the fixture


def _split(client) -> str:
    job = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")}).json()
    assert wait_done(client, job["id"])["status"] == "done"
    return job["id"]


def _wait_video(client, vid: str, timeout=5.0) -> dict:
    end = time.time() + timeout
    while time.time() < end:
        info = client.get(f"/videos/{vid}").json()
        if info["status"] in ("done", "failed"):
            return info
        time.sleep(0.05)
    raise AssertionError("video did not finish")


def test_video_flow(client, monkeypatch):
    from app import audio, video

    seen: dict = {}

    def fake_mix(stems, dst, bitrate, fx=None):
        seen["volumes"] = {k: v for k, (_, v) in stems.items()}
        seen["tempo"] = fx.tempo if fx else None
        dst.write_bytes(b"wav")
        return dst

    def fake_cut(src, dst, start, length):
        seen["cut"] = (start, length)
        dst.write_bytes(b"clip")
        return dst

    def fake_render(clip, out, meta, cover, on_progress):
        seen["meta"] = meta
        seen["cover"] = cover
        on_progress(0.5)
        out.write_bytes(b"MP4")
        return out

    monkeypatch.setattr(audio, "mix", fake_mix)
    monkeypatch.setattr(video, "cut_audio", fake_cut)
    monkeypatch.setattr(video, "render", fake_render)

    job_id = _split(client)
    options = {
        "volumes": {"vocals": 0, "drums": 1, "bass": 0.8, "other": 0.6},
        "fx": {"tempo": 1.25},
        "start": 50,
        "length": 90,
        "title": "  Ночной город  ",
        "label": "Бит",
        "author": "@obito",
    }
    res = client.post(
        f"/jobs/{job_id}/video",
        data={"options": json.dumps(options)},
        files={"cover": ("cover.jpg", b"JPEGDATA", "image/jpeg")},
    )
    assert res.status_code == 200, res.text
    info = _wait_video(client, res.json()["id"])
    assert info["status"] == "done", info
    assert info["progress"] == 1.0

    meta = seen["meta"]
    assert meta.title == "Ночной город" and meta.label == "Бит" and meta.author == "obito"
    assert meta.key == "A minor" and meta.beat_offset == 0.12
    assert meta.bpm == pytest.approx(92 * 1.25)  # Темп speeds the beat up too
    assert seen["cut"] == (pytest.approx(40.0), 60.0)  # start in the faster mix, length capped at 60 s
    assert seen["volumes"]["vocals"] == 0 and seen["tempo"] == 1.25
    assert seen["cover"] == b"JPEGDATA"

    mp4 = client.get(f"/videos/{info['id']}.mp4")
    assert mp4.status_code == 200 and mp4.headers["content-type"] == "video/mp4" and mp4.content == b"MP4"


def test_video_errors(client):
    assert client.post("/jobs/nope/video", data={"options": "{}"}).status_code == 404
    job_id = _split(client)
    muted = {"volumes": {s: 0 for s in ("vocals", "drums", "bass", "other")}}
    assert client.post(f"/jobs/{job_id}/video", data={"options": json.dumps(muted)}).status_code == 400
    assert client.post(f"/jobs/{job_id}/video", data={"options": "not json"}).status_code == 400
    assert client.get("/videos/abc").status_code == 404
    assert client.get("/videos/abc.mp4").status_code == 404
    assert client.get("/videos/..%2Fx.mp4").status_code == 404


def test_render_failure_is_reported(client, monkeypatch):
    from app import audio

    def broken_mix(*_a, **_k):
        raise audio.UserError("Все дорожки выключены")

    monkeypatch.setattr(audio, "mix", broken_mix)
    job_id = _split(client)
    vid = client.post(f"/jobs/{job_id}/video", data={"options": "{}"}).json()["id"]
    info = _wait_video(client, vid)
    assert info["status"] == "failed" and info["error"] == "Все дорожки выключены"


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs ffmpeg")
def test_real_render(tmp_path: Path):
    from app import video

    src = tmp_path / "mix.wav"
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "sine=f=220:d=8", "-ac", "2", str(src)], check=True
    )
    clip = video.cut_audio(src, tmp_path / "clip.wav", 2.0, 4.0)
    out = tmp_path / "v.mp4"
    steps: list[float] = []
    meta = video.VideoMeta(title="Тест", label="Бит", author="obito", bpm=120, key="C major", mix={"vocals": 0})
    video.render(clip, out, meta, None, steps.append)
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=codec_name,width,height", "-of", "csv=p=0", str(out)],
        capture_output=True, text=True, check=True,
    ).stdout.split()
    assert "h264,1080,1920" in probe and "aac" in probe
    assert steps and steps[-1] > 0.9
