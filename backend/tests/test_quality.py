"""Split quality: «best» uses htdemucs_ft; every voice stays in «Вокал» unless the lead vocal step
(backing voices into «Остальное») is switched on with STEMBEAT_BACKING_TO_BEAT=1."""

from __future__ import annotations

import json
import os
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from test_api import client, wait_done  # noqa: F401 - the fixture

SR = 44100


@pytest.fixture()
def wav_stems(monkeypatch):
    """Demucs stub that writes real float WAVs: vocals = lead (left) + backing (right)."""
    from app import audio, jobs

    seen: dict = {}
    n = SR

    def fake_separate(wav, out_dir, model, device, on_progress, **_kw):
        seen["model"] = model
        seen["careful"] = _kw.get("careful", False)
        out_dir.mkdir(parents=True, exist_ok=True)
        lead = np.stack([np.full(n, 0.3), np.zeros(n)])
        backing = np.stack([np.zeros(n), np.full(n, 0.2)])
        data = {"vocals": lead + backing, "drums": np.full((2, n), 0.1), "bass": np.full((2, n), 0.1), "other": np.full((2, n), 0.1)}
        paths = {}
        for name in jobs.STEMS:
            p = out_dir / f"{name}.wav"
            sf.write(str(p), data[name].T.astype(np.float32), SR, subtype="FLOAT")
            paths[name] = p
        on_progress(1.0)
        return paths

    monkeypatch.setattr(audio, "separate", fake_separate)
    return seen


def _stem(job_id: str, name: str, data_dir: Path) -> np.ndarray:
    return sf.read(str(data_dir / job_id / "demucs" / f"{name}.wav"), always_2d=True)[0].T


def fake_split_lead(vocals, on_progress=lambda p: None):
    on_progress(1.0)
    rest = np.zeros_like(vocals)
    rest[1] = vocals[1]  # the "model": everything on the right is backing
    return vocals - rest, rest


def _backing_to_beat(monkeypatch, on: bool = True):
    import dataclasses

    from app import worker

    monkeypatch.setattr(worker, "settings", dataclasses.replace(worker.settings, backing_to_beat=on))


@pytest.mark.parametrize("quality,model", [("fast", "htdemucs"), ("clean", "htdemucs"), ("best", "htdemucs_ft")])
def test_every_voice_stays_in_vocals_by_default(client, wav_stems, monkeypatch, tmp_path, quality, model):
    """«Бит» = vocals at 0 must leave no singing: backing voices / ad-libs are not moved into
    «Остальное» (user report 2026-12-21: «убираю вокал, он всё равно остаётся»)."""
    from app import lead, main

    monkeypatch.setattr(lead, "split_lead", lambda *a, **k: pytest.fail("the lead step must not run by default"))
    async def pro_user(_user_id):
        return True
    monkeypatch.setattr(main, "is_pro_user", pro_user)
    res = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")}, data={"quality": quality})
    info = wait_done(client, res.json()["id"])
    assert info["status"] == "done", info
    assert info["quality"] == quality and wav_stems["model"] == model
    assert wav_stems["careful"] == (quality == "clean")
    vocals, other = _stem(info["id"], "vocals", tmp_path), _stem(info["id"], "other", tmp_path)
    assert np.allclose(vocals[0], 0.3) and np.allclose(vocals[1], 0.2)
    assert np.allclose(other, 0.1)


@pytest.mark.parametrize("quality,model", [("clean", "htdemucs"), ("best", "htdemucs_ft")])
def test_clean_moves_backing_into_other_when_enabled(client, wav_stems, monkeypatch, tmp_path, quality, model):
    from app import lead, main

    _backing_to_beat(monkeypatch)
    monkeypatch.setattr(lead, "split_lead", fake_split_lead)
    if quality == "best":
        async def pro_user(_user_id):
            return True
        monkeypatch.setattr(main, "is_pro_user", pro_user)
    res = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")}, data={"quality": quality})
    info = wait_done(client, res.json()["id"])
    assert info["status"] == "done", info
    assert info["quality"] == quality and wav_stems["model"] == model
    vocals, other = _stem(info["id"], "vocals", tmp_path), _stem(info["id"], "other", tmp_path)
    assert np.allclose(vocals[0], 0.3) and np.allclose(vocals[1], 0.0)
    assert np.allclose(other[0], 0.1) and np.allclose(other[1], 0.3)
    # Remembered across restarts.
    assert json.loads((tmp_path / info["id"] / "job.json").read_text())["quality"] == quality


def test_fast_keeps_all_vocals(client, wav_stems, monkeypatch, tmp_path):
    from app import lead

    monkeypatch.setattr(lead, "split_lead", lambda *a, **k: pytest.fail("fast must not run the lead step"))
    res = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")})
    info = wait_done(client, res.json()["id"])
    assert (info["status"], info["quality"]) == ("done", "fast")
    assert np.allclose(_stem(info["id"], "vocals", tmp_path)[1], 0.2)


def test_lead_step_failure_keeps_the_plain_split(client, wav_stems, monkeypatch, tmp_path):
    from app import lead

    def broken(*_a, **_k):
        raise RuntimeError("no internet for the model")

    _backing_to_beat(monkeypatch)
    monkeypatch.setattr(lead, "split_lead", broken)
    res = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")}, data={"quality": "clean"})
    info = wait_done(client, res.json()["id"])
    assert info["status"] == "done", info
    assert np.allclose(_stem(info["id"], "vocals", tmp_path)[1], 0.2)


def test_unknown_quality_is_refused(client):
    res = client.post("/jobs", files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")}, data={"quality": "ultra"})
    assert res.status_code == 422


def test_lead_chunks_cover_every_sample(monkeypatch):
    """The chunking maths without the model: an identity "model" gives the input back."""
    from app import lead

    class Echo:
        def run(self, _out, feeds):
            return [feeds["input"]]

    monkeypatch.setattr(lead, "_session", lambda: Echo())
    t = np.arange(lead.GEN * 2 + 12345) / SR
    tone = sum(np.sin(2 * np.pi * f * t + i) for i, f in enumerate((110, 440, 1234, 5000))) * 0.1
    x = np.stack([tone, np.roll(tone, 777)]).astype(np.float32)
    rest = lead.backing(x) / lead.COMPENSATE
    assert rest.shape == x.shape
    # Every chunk seam comes back: the chunks tile the whole track. (The first and last few ms
    # differ a little: the tone starts abruptly there, and the model sees nothing above 17.6 kHz.)
    err = np.abs(rest - x)[:, 3000:-3000].max() / np.abs(x).max()
    assert err < 1e-3, err


MODEL = Path(os.getenv("STEMBEAT_MODELS_DIR") or "/nonexistent") / "UVR_MDXNET_KARA_2.onnx"


@pytest.mark.skipif(not MODEL.exists(), reason="karaoke model not downloaded (CI downloads it)")
def test_real_model_tells_lead_from_backing():
    """With the real model: a centred voice stays lead, a quieter voice panned left is backing."""
    from app import lead

    t = np.arange(SR * 12) / SR

    def voice(f0, rate):
        f = f0 * (1 + 0.012 * np.sin(2 * np.pi * rate * t))
        ph = 2 * np.pi * np.cumsum(f) / SR
        return sum(np.sin(k * ph) / k**1.2 for k in range(1, 12))

    a = voice(196, 5.5) * 0.3 * (np.sin(2 * np.pi * 0.4 * t) > 0)
    b = voice(440, 4.3) * 0.15
    x = np.stack([a + b, a + b * 0.1]).astype(np.float32)
    voice_part, rest = lead.split_lead(x)
    corr = lambda u, v: float((u * v).sum() / np.sqrt((u * u).sum() * (v * v).sum()))  # noqa: E731
    assert corr(rest, np.stack([b, b * 0.1])) > 0.9
    assert corr(voice_part, np.stack([a, a])) > 0.9
    assert np.allclose(voice_part + rest, x, atol=1e-5)


def test_lead_mistaken_for_backing_stays_in_vocals(monkeypatch):
    """When the model calls most of the voice «backing», that stretch keeps its vocals."""
    from app import lead

    n = lead.WINDOW * 3
    x = np.full((2, n), 0.2, np.float32)

    def fake_backing(v, on_progress=lambda p: None):
        out = np.zeros_like(v)
        out[:, : lead.WINDOW] = v[:, : lead.WINDOW] * 0.9  # stretch 1: "all backing" (a mistake)
        out[:, lead.WINDOW * 2 :] = v[:, lead.WINDOW * 2 :] * 0.3  # stretch 3: a real backing part
        return out

    monkeypatch.setattr(lead, "backing", fake_backing)
    voice, rest = lead.split_lead(x)
    assert np.allclose(voice + rest, x, atol=1e-6)
    assert np.abs(rest[:, : lead.WINDOW - 3000]).max() < 1e-6
    assert np.allclose(rest[:, lead.WINDOW * 2 + 3000 :], 0.06, atol=1e-6)
