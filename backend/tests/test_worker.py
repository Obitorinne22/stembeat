from types import SimpleNamespace

from app import worker


def test_worker_queue_is_bounded(monkeypatch):
    monkeypatch.setattr(worker, "settings", SimpleNamespace(max_queue_size=1))
    bounded = worker.Worker()
    assert bounded.submit("job-1") is True
    assert bounded.queue_size() == 1
    assert bounded.submit("job-2") is False
    assert bounded.queue_size() == 1
