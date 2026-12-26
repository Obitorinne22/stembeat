"""«Сцена» check before publishing (user asked, 2026-12-26).

The app sends the file it is about to publish. The server:

1. takes an audio fingerprint (Chromaprint: `fpcalc`, or ffmpeg's chromaprint muxer);
2. compares it with the fingerprints of everything already on «Сцена» (table post_fingerprints,
   read with the caller's own token). The same recording from another account goes to a person
   for review instead of straight to the feed, unless it is the open beat the song credits;
3. uploads the file to Storage itself, with the caller's token, so the checked file is the
   published one (the database no longer lets anyone overwrite files in «tracks»);
4. signs a receipt (HMAC with SCENE_CHECK_KEY) that the database checks on insert.

What this does not catch yet: someone else's song that is not on «Сцена». That needs a
recognition service with a catalogue of released music (paid: see docs/scene-protection.md);
posts.external_match is reserved for it. Fingerprints cannot be turned back into sound.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import shutil
import subprocess
import threading
import time
import uuid
from dataclasses import dataclass
from pathlib import Path

import httpx
import numpy as np

from .config import settings

KINDS = ("own", "licensed", "derived", "open_beat", "set")
# One raw Chromaprint value covers about 0.1238 s of audio (4096-sample hop at 11025 Hz / 3).
FRAME_SECONDS = 0.1238
# The same recording, even re-encoded or slightly trimmed, scores above ~0.85; unrelated music
# stays near 0.5 (half the bits differ by chance).
MATCH_SCORE = 0.72
MIN_MATCH_SECONDS = 20.0
# Share of the new file that must be the other recording for a person to look at it. Lower for a
# DJ set: one track in a long mix is normal.
MIN_COVERAGE = {"set": 0.6}
DEFAULT_COVERAGE = 0.5
MAX_SECONDS = 900
RECEIPT_TTL = 30 * 60
_CACHE_SECONDS = 60.0


class CheckError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


@dataclass
class Match:
    post_id: str
    user_id: str
    score: float
    seconds: float
    coverage: float


# ---------------------------------------------------------------------------------------------
# Fingerprints


def fingerprint(path: Path) -> tuple[np.ndarray, float]:
    """Raw Chromaprint values (uint32) and the analysed duration in seconds."""
    if shutil.which("fpcalc"):
        out = subprocess.run(
            ["fpcalc", "-raw", "-json", "-length", str(MAX_SECONDS), str(path)],
            capture_output=True, text=True, timeout=120,
        )
        if out.returncode == 0:
            data = json.loads(out.stdout)
            fp = np.array(data.get("fingerprint") or [], dtype=np.int64).astype(np.uint32)
            return fp, float(data.get("duration") or len(fp) * FRAME_SECONDS)
    out = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-t", str(MAX_SECONDS), "-vn", "-ac", "1",
         "-f", "chromaprint", "-fp_format", "raw", "-"],
        capture_output=True, timeout=120,
    )
    if out.returncode != 0:
        raise CheckError(400, "Не удалось прочитать звук в файле")
    fp = np.frombuffer(out.stdout[: len(out.stdout) // 4 * 4], dtype="<u4").copy()
    return fp, len(fp) * FRAME_SECONDS


def encode_fp(fp: np.ndarray) -> str:
    return base64.b64encode(fp.astype("<u4").tobytes()).decode()


def decode_fp(text: str) -> np.ndarray:
    raw = base64.b64decode(text or "")
    return np.frombuffer(raw[: len(raw) // 4 * 4], dtype="<u4").copy()


def _score_at(a: np.ndarray, b: np.ndarray, offset: int) -> tuple[float, int]:
    """Share of equal bits where a[i] meets b[i - offset], and how many values overlap."""
    if offset >= 0:
        x, y = a[offset:], b
    else:
        x, y = a, b[-offset:]
    n = min(len(x), len(y))
    if n <= 0:
        return 0.0, 0
    diff = np.bitwise_count(np.bitwise_xor(x[:n], y[:n])).sum()
    return 1.0 - float(diff) / (32.0 * n), n


def similarity(a: np.ndarray, b: np.ndarray) -> tuple[float, int]:
    """Best (score, overlapping values) over the likely alignments of two fingerprints.

    Candidate offsets come from values the two have in common (a re-encoded copy keeps many of
    them exactly), plus «no shift». Only overlaps of at least MIN_MATCH_SECONDS count."""
    if len(a) == 0 or len(b) == 0:
        return 0.0, 0
    where: dict[int, list[int]] = {}
    for j, v in enumerate(b.tolist()):
        lst = where.setdefault(v, [])
        if len(lst) < 8:
            lst.append(j)
    votes: dict[int, int] = {}
    for i, v in enumerate(a.tolist()):
        for j in where.get(v, ()):
            votes[i - j] = votes.get(i - j, 0) + 1
    offsets = sorted(votes, key=votes.get, reverse=True)[:6]
    if 0 not in offsets:
        offsets.append(0)
    min_n = int(MIN_MATCH_SECONDS / FRAME_SECONDS)
    best = (0.0, 0)
    for off in offsets:
        for o in (off - 1, off, off + 1):
            score, n = _score_at(a, b, o)
            if n >= min_n and score > best[0]:
                best = (score, n)
    return best


def find_matches(fp: np.ndarray, others: list[dict], user_id: str) -> list[Match]:
    """Posts of other accounts that hold the same recording, best first."""
    out: list[Match] = []
    if len(fp) == 0:
        return out
    for row in others:
        if row.get("user_id") == user_id:
            continue  # re-uploading your own track is fine
        score, n = similarity(fp, decode_fp(row.get("fp") or ""))
        if score >= MATCH_SCORE:
            seconds = n * FRAME_SECONDS
            out.append(Match(str(row.get("post_id")), str(row.get("user_id")), round(score, 3),
                             round(seconds, 1), round(n / len(fp), 3)))
    out.sort(key=lambda m: (m.coverage, m.score), reverse=True)
    return out


def decide(kind: str, matches: list[Match], based_on: str | None) -> tuple[str, Match | None]:
    """passed, or review (a person looks before it shows in the feed)."""
    need = MIN_COVERAGE.get(kind, DEFAULT_COVERAGE)
    for m in matches:
        if based_on and m.post_id == based_on and kind == "open_beat":
            continue  # recorded over this open beat, and says so
        if m.coverage >= need:
            return "review", m
    return "passed", None


# ---------------------------------------------------------------------------------------------
# Supabase calls with the caller's token

_scene_cache: tuple[float, list[dict]] | None = None
_scene_lock = threading.Lock()


def _headers(token: str) -> dict[str, str]:
    return {"apikey": settings.supabase_anon_key, "Authorization": f"Bearer {token}"}


def scene_fingerprints(token: str) -> list[dict]:
    """Every published fingerprint (cached for a minute: the whole service shares one list)."""
    global _scene_cache
    with _scene_lock:
        if _scene_cache and time.monotonic() - _scene_cache[0] < _CACHE_SECONDS:
            return _scene_cache[1]
    rows: list[dict] = []
    page = 1000
    with httpx.Client(timeout=20) as client:
        for start in range(0, 50_000, page):
            r = client.get(
                f"{settings.supabase_url}/rest/v1/post_fingerprints",
                params={"select": "post_id,user_id,fp", "order": "created_at.desc"},
                headers={**_headers(token), "Range": f"{start}-{start + page - 1}"},
            )
            if r.status_code == 404 or (r.status_code >= 400 and "post_fingerprints" in r.text):
                return []  # table not created yet: nothing to compare with
            r.raise_for_status()
            chunk = r.json()
            rows.extend(chunk)
            if len(chunk) < page:
                break
    with _scene_lock:
        _scene_cache = (time.monotonic(), rows)
    return rows


def forget_cache() -> None:
    global _scene_cache
    with _scene_lock:
        _scene_cache = None


MIME = {"mp3": "audio/mpeg", "wav": "audio/wav", "m4a": "audio/mp4", "mp4": "audio/mp4", "aac": "audio/aac"}


def upload(token: str, user_id: str, data: bytes, ext: str) -> str:
    """Put the checked file into the public «tracks» bucket under <uid>/ and return its path."""
    path = f"{user_id}/{int(time.time() * 1000):x}{uuid.uuid4().hex[:6]}.{ext}"
    r = httpx.post(
        f"{settings.supabase_url}/storage/v1/object/tracks/{path}",
        content=data,
        headers={**_headers(token), "Content-Type": MIME.get(ext, "audio/mpeg"), "x-upsert": "false"},
        timeout=120,
    )
    if r.status_code == 413 or (r.status_code >= 400 and "size" in r.text.lower()):
        raise CheckError(413, "Файл слишком большой (до 50 МБ)")
    if r.status_code >= 400:
        raise CheckError(502, "Не удалось загрузить трек")
    return path


# ---------------------------------------------------------------------------------------------
# Receipt


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def sign(body: dict, key: str) -> str:
    payload = _b64url(json.dumps(body, separators=(",", ":"), ensure_ascii=False).encode())
    sig = hmac.new(key.encode(), payload.encode(), hashlib.sha256).hexdigest()
    return f"{payload}.{sig}"


def receipt(*, user_id: str, path: str, verdict: str, kind: str, fp: np.ndarray, duration: float,
            match: Match | None, now: float | None = None) -> str:
    """Signed with SCENE_CHECK_KEY; unsigned («.» + empty signature) while the key is not set, so
    the database still stores the fingerprint but trusts nothing else in it."""
    body = {
        "uid": user_id,
        "path": path,
        "verdict": verdict,
        "kinds": [kind],
        "fp": encode_fp(fp),
        "dur": round(duration, 2),
        "exp": int((now or time.time()) + RECEIPT_TTL),
    }
    if match:
        body["match_post"] = match.post_id
        body["match_user"] = match.user_id
    key = settings.scene_check_key
    return sign(body, key) if key else _b64url(json.dumps(body, separators=(",", ":")).encode()) + ".unsigned"


def check(*, user_id: str, token: str, src: Path, data: bytes, ext: str, kind: str,
          based_on: str | None) -> dict:
    """Fingerprint, compare, upload, sign. Blocking: run it in a thread."""
    fp, duration = fingerprint(src)
    if len(fp) < int(5 / FRAME_SECONDS):
        raise CheckError(400, "Трек слишком короткий или без звука")
    try:
        others = scene_fingerprints(token)
    except httpx.HTTPError:
        others = []  # compare later by hand rather than block publishing when Supabase is slow
    matches = find_matches(fp, others, user_id)
    verdict, match = decide(kind, matches, based_on)
    path = upload(token, user_id, data, ext)
    forget_cache()
    return {
        "verdict": verdict,
        "match": {"postId": match.post_id, "score": match.score, "seconds": match.seconds} if match else None,
        "audioPath": path,
        "receipt": receipt(user_id=user_id, path=path, verdict=verdict, kind=kind, fp=fp,
                           duration=duration, match=match),
        "signed": bool(settings.scene_check_key),
    }
