"""«Распознать текст»: the take's words via Whisper. The model is replaced by a fake here (no download)."""

from __future__ import annotations

import shutil
import subprocess
from types import SimpleNamespace

import pytest

from test_studio import client, tone  # noqa: F401 - shared fixture

pytestmark = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="ffmpeg is not installed")


class FakeModel:
    def __init__(self):
        self.calls = []

    def transcribe(self, path, **kw):
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "stream=sample_rate,channels:format=duration",
             "-of", "default=nw=1", path], capture_output=True, text=True, check=True,
        ).stdout
        self.calls.append((out, kw))
        seg = lambda s, e, t, p=0.1: SimpleNamespace(start=s, end=e, text=t, no_speech_prob=p)  # noqa: E731
        return iter([
            seg(0.2, 1.1, " Город засыпает,   я пишу "),
            seg(1.2, 1.4, " ♪♪ "),
            seg(1.4, 1.9, " Продолжение следует... "),
            seg(1.9, 2.0, "шум", 0.95),
        ]), SimpleNamespace(language="ru")


@pytest.fixture()
def fake(monkeypatch):
    from app import speech

    model = FakeModel()
    monkeypatch.setattr(speech, "_model", lambda: model)
    monkeypatch.setattr(speech, "remote_transcribe", None)
    speech._calls.clear()
    return model


def upload(client, tmp_path):  # noqa: F811
    src = tmp_path / "take.m4a"
    tone(src, seconds=3.0)
    res = client.post("/takes", files={"file": ("take.m4a", src.read_bytes(), "audio/mp4")})
    assert res.status_code == 200, res.text
    return res.json()["id"]


def test_transcribe_used_part(client, tmp_path, fake):  # noqa: F811
    take = upload(client, tmp_path)
    res = client.post(f"/takes/{take}/transcribe", json={"trim_start": 0.5, "trim_end": 2.5, "language": "ru", "hint": "Город"})
    assert res.status_code == 200, res.text
    body = res.json()
    # Music marks, subtitle phrases and near-silence are dropped; spaces tidied.
    assert body["lines"] == [{"start": 0.2, "end": 1.1, "text": "Город засыпает, я пишу"}]
    assert body["text"] == "Город засыпает, я пишу"
    assert body["language"] == "ru"
    probe, kw = fake.calls[0]
    # Whisper hears only the kept 2 s, as 16 kHz mono.
    assert "sample_rate=16000" in probe and "channels=1" in probe
    assert 1.9 < float(probe.split("duration=")[1].split()[0]) < 2.1
    assert kw["language"] == "ru" and kw["initial_prompt"] == "Город" and kw["vad_filter"]


def test_transcribe_owner_and_limits(client, tmp_path, fake, monkeypatch):  # noqa: F811
    from app import main, speech

    take = upload(client, tmp_path)
    assert client.post("/takes/nope/transcribe", json={}).status_code == 404
    # Someone else's take is hidden.
    main.app.dependency_overrides[main.require_user] = lambda: "22222222-2222-4222-8222-222222222222"
    assert client.post(f"/takes/{take}/transcribe", json={}).status_code == 404
    main.app.dependency_overrides[main.require_user] = lambda: "11111111-1111-4111-8111-111111111111"
    # Unknown language codes let Whisper guess.
    assert client.post(f"/takes/{take}/transcribe", json={"language": "xx"}).status_code == 200
    assert fake.calls[-1][1]["language"] is None
    monkeypatch.setattr(speech, "PER_DAY", 1)
    res = client.post(f"/takes/{take}/transcribe", json={})
    assert res.status_code == 429 and "завтра" in res.json()["detail"]


def test_transcribe_remote(client, tmp_path, monkeypatch):  # noqa: F811
    from app import speech

    speech._calls.clear()
    seen = {}

    def remote(wav, language, hint):
        seen["bytes"] = len(wav)
        return {"language": "en", "lines": [{"start": 0.0, "end": 1.0, "text": "hello"}, {"start": 1.2, "end": 2.0, "text": "world"}]}

    monkeypatch.setattr(speech, "remote_transcribe", remote)
    take = upload(client, tmp_path)
    res = client.post(f"/takes/{take}/transcribe", json={})
    assert res.status_code == 200, res.text
    assert res.json()["text"] == "hello\nworld" and seen["bytes"] > 1000
    monkeypatch.setattr(speech, "remote_transcribe", lambda *a: {"error": "нет модели"})
    assert client.post(f"/takes/{take}/transcribe", json={}).status_code == 500
