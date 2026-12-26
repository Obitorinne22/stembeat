"""Request guard in front of the API: body size caps, per-IP rate limits and the kill switch.

Runs as plain ASGI middleware, before FastAPI parses anything, so an oversized or abusive
request is refused before its body is read (FastAPI parses multipart forms before route
dependencies run; upload routes therefore also parse the form only after authentication).
"""
from __future__ import annotations

import hashlib
import json
import re
import threading
import time
from collections import deque

from starlette.exceptions import HTTPException

from .config import settings

# Room for multipart headers around the file itself.
_SLACK = 1024 * 1024
_JSON_LIMIT = 1024 * 1024
_WORK_POST = re.compile(r"^/(jobs|takes|scene/check|jobs/[^/]+/(mix|video)|takes/[^/]+/transcribe|studio/mix)$")


def body_limit(method: str, path: str) -> int:
    """Largest request body accepted for this route, in bytes."""
    if method != "POST":
        return 0
    if path == "/jobs":
        return max(settings.max_upload_bytes, settings.max_video_upload_bytes) + _SLACK
    if path == "/scene/check":
        return settings.max_scene_upload_bytes + _SLACK
    if path == "/takes":
        return settings.max_upload_bytes + _SLACK
    if path.startswith("/jobs/") and path.endswith("/video"):
        return 8 * 1024 * 1024 + _SLACK
    return _JSON_LIMIT


class _Window:
    """Sliding-window counters per key, in memory (one API container)."""

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str, limit: int, seconds: float, now: float | None = None) -> float:
        """0 when allowed (and counted), else seconds until the next slot frees up."""
        if limit <= 0:
            return 0.0
        now = time.monotonic() if now is None else now
        with self._lock:
            hits = self._hits.setdefault(key, deque())
            while hits and hits[0] <= now - seconds:
                hits.popleft()
            if len(hits) >= limit:
                return max(1.0, hits[0] + seconds - now)
            hits.append(now)
            if len(self._hits) > 20000:  # forget idle addresses
                for k in [k for k, v in self._hits.items() if not v]:
                    self._hits.pop(k, None)
            return 0.0

    def clear(self) -> None:
        with self._lock:
            self._hits.clear()


requests_window = _Window()
uploads_window = _Window()


def _caller_key(scope) -> str:
    """Whom the rate windows count: the session (a hash of its token) when there is one, else the
    IP address. Then a wrong client address behind a proxy can never throttle signed-in users
    together; only token-less callers (old builds, probes) share a window per address."""
    for name, value in scope.get("headers") or []:
        if name == b"authorization" and value:
            return "t:" + hashlib.sha256(value).hexdigest()[:32]
    return "ip:" + _client_ip(scope)


def _client_ip(scope) -> str:
    if settings.trust_proxy:
        for name, value in scope.get("headers") or []:
            if name == b"x-forwarded-for":
                hops = [h.strip() for h in value.decode("latin-1").split(",") if h.strip()]
                if hops:
                    return hops[-1]
    client = scope.get("client")
    return client[0] if client else ""


async def _reply(send, status: int, detail: str, retry_after: float | None = None) -> None:
    body = json.dumps({"detail": detail}, ensure_ascii=False).encode()
    headers = [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]
    if retry_after is not None:
        headers.append((b"retry-after", str(int(retry_after + 0.999)).encode()))
    await send({"type": "http.response.start", "status": status, "headers": headers})
    await send({"type": "http.response.body", "body": body})


class _TooLarge(HTTPException):
    """Raised from the body stream; an HTTPException so the app answers 413 wherever it surfaces."""

    def __init__(self, limit: int) -> None:
        super().__init__(413, f"Слишком большой запрос (больше {limit // (1024 * 1024)} МБ)")


class GuardMiddleware:
    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        method = scope.get("method", "GET")
        path = scope.get("path", "")
        if method == "OPTIONS":
            return await self.app(scope, receive, send)
        who = _caller_key(scope)

        wait = requests_window.allow(who, settings.requests_per_minute, 60.0)
        if wait:
            return await _reply(send, 429, "Слишком много запросов. Подожди немного.", wait)

        if method == "POST" and _WORK_POST.match(path):
            if settings.paused:
                return await _reply(send, 503, "Обработка временно приостановлена. Попробуй позже.", 300)
            wait = uploads_window.allow(who, settings.uploads_per_hour, 3600.0)
            if wait:
                return await _reply(send, 429, "Слишком много загрузок за час. Попробуй позже.", wait)

        limit = body_limit(method, path)
        if method in ("POST", "PUT", "PATCH"):
            declared = None
            for name, value in scope.get("headers") or []:
                if name == b"content-length":
                    try:
                        declared = int(value)
                    except ValueError:
                        return await _reply(send, 400, "Неверный размер запроса")
            if declared is not None and declared > limit:
                return await _reply(send, 413, f"Слишком большой запрос (больше {limit // (1024 * 1024)} МБ)")

            received = 0
            started = False

            async def counted_receive():
                nonlocal received
                message = await receive()
                if message["type"] == "http.request":
                    received += len(message.get("body", b""))
                    if received > limit:
                        raise _TooLarge(limit)
                return message

            async def tracked_send(message):
                nonlocal started
                if message["type"] == "http.response.start":
                    started = True
                await send(message)

            try:
                return await self.app(scope, counted_receive, tracked_send)
            except _TooLarge as exc:
                if not started:
                    return await _reply(send, 413, str(exc.detail))
                return None
        return await self.app(scope, receive, send)
