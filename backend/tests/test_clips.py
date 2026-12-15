from __future__ import annotations

import time
from types import SimpleNamespace

import pytest

from app import clips


@pytest.fixture()
def clip_store(tmp_path, monkeypatch):
    monkeypatch.setattr(clips, "settings", SimpleNamespace(data_dir=tmp_path))
    monkeypatch.setattr(clips, "on_saved", None)

    class FakePool:
        def submit(self, *_args, **_kwargs):
            return None

    monkeypatch.setattr(clips, "_pool", FakePool())
    clips._clips.clear()
    return tmp_path


def test_completed_video_restores_with_its_owner(clip_store):
    clip = clips.Clip(
        id="savedclip01",
        owner_id="user-a",
        status="done",
        progress=1.0,
        created=time.time(),
    )
    clips.path(clip.id).write_bytes(b"mp4")
    clips._save(clip)
    clips._clips.clear()

    assert clips.restore() == 1
    restored = clips.get(clip.id)
    assert restored is not None
    assert restored.owner_id == "user-a"
    assert restored.status == "done"


def test_interrupted_video_is_restored_as_failed(clip_store, monkeypatch):
    saved = []
    monkeypatch.setattr(clips, "on_saved", lambda: saved.append(True))
    clip = clips.Clip(
        id="interrupted01",
        owner_id="user-a",
        status="running",
        progress=0.4,
        created=time.time(),
    )
    clips._save(clip)
    clips._clips.clear()

    assert clips.restore() == 1
    restored = clips.get(clip.id)
    assert restored is not None
    assert restored.status == "failed"
    assert "перезапуске" in (restored.error or "")
    assert saved == [True]


def test_legacy_video_without_owner_metadata_is_not_restored(clip_store):
    clips.path("legacyclip01").write_bytes(b"mp4")
    assert clips.restore() == 0
    assert clips.get("legacyclip01") is None


def test_video_queue_is_bounded_and_limited_per_user(clip_store):
    first = clips.start({}, None, None, 30.0, None, owner_id="user-a")
    assert first.status == "queued"

    with pytest.raises(clips.ClipQueueFull):
        clips.start({}, None, None, 30.0, None, owner_id="user-a")

    second = clips.start({}, None, None, 30.0, None, owner_id="user-b")
    assert second.status == "queued"

    with pytest.raises(clips.ClipQueueFull):
        clips.start({}, None, None, 30.0, None, owner_id="user-c")
