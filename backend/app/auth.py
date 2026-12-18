"""Supabase access-token verification for the processing API.

The mobile app sends its Supabase access token as a Bearer token. Tokens are verified
locally whenever possible, so polling (every 1.5 s) does not turn into a Supabase Auth
request per call:

1. Asymmetric project keys (ES256/RS256/EdDSA): signature checked against the project's
   public JWKS (`/auth/v1/.well-known/jwks.json`, cached for 10 minutes).
2. Legacy HS256 projects: checked with SUPABASE_JWT_SECRET when the deploy provides it.
3. Otherwise: one `GET /auth/v1/user` call per token, cached for at most 60 s.

Local verification trusts a token until its `exp` (Supabase default: 1 hour) even after
sign-out; remote verification notices a revoked session within 60 s.

Guests use Supabase anonymous sign-in: they get a real user id with `is_anonymous=true`
and the Free plan, so the server quota still applies to them.

Transition for app builds made before the API required tokens: with
STEMBEAT_LEGACY_CLIENTS=1 a request *without* an Authorization header is served as the
shared «legacy» principal (Free plan, quota per IP address). A request that carries a
token is always verified; a bad token is never downgraded to legacy.

Never log or persist the token itself.
"""
from __future__ import annotations

import hashlib
import threading
import time
import uuid
from dataclasses import dataclass

import httpx
import jwt
from fastapi import Header, HTTPException, Request

from .config import settings

LEGACY_USER_ID = "legacy"
LOCAL_USER_ID = "local-development"

_JWKS_TTL = 10 * 60
_JWKS_RETRY = 60  # an unknown key id triggers at most one refetch a minute
_REMOTE_TTL = 60.0
_ASYMMETRIC = {"ES256", "RS256", "EdDSA"}


@dataclass(frozen=True)
class Principal:
    user_id: str
    anonymous: bool = False
    legacy: bool = False
    ip: str = ""

    @property
    def quota_key(self) -> str:
        """Who the Free quota is counted for: the account, or the IP address for old builds."""
        return f"ip:{ip_hash(self.ip)}" if self.legacy else self.user_id


class AuthError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


def ip_hash(ip: str) -> str:
    """A stable, non-reversible key for an IP address (raw addresses are never stored)."""
    salt = settings.supabase_url or "stembeat"
    return hashlib.sha256(f"{salt}|{ip}".encode()).hexdigest()[:24]


def client_ip(request: Request) -> str:
    """The caller's address. Behind Modal's proxy the last X-Forwarded-For hop is the one it saw."""
    if settings.trust_proxy:
        forwarded = request.headers.get("x-forwarded-for", "")
        hops = [h.strip() for h in forwarded.split(",") if h.strip()]
        if hops:
            return hops[-1]
    return request.client.host if request.client else ""


# ------------------------------------------------------------------ caches

_lock = threading.Lock()
_jwks: dict[str, object] = {}
_jwks_at = 0.0
_jwks_tried_at = 0.0
_remote: dict[str, tuple[float, Principal]] = {}


def clear_caches() -> None:
    global _jwks_at, _jwks_tried_at
    with _lock:
        _jwks.clear()
        _remote.clear()
        _jwks_at = 0.0
        _jwks_tried_at = 0.0


def _token_key(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


async def _signing_key(kid: str | None, alg: str):
    """Public key for `kid` from the project's JWKS, or None when the project publishes none."""
    global _jwks_at, _jwks_tried_at
    now = time.monotonic()
    with _lock:
        fresh = now - _jwks_at < _JWKS_TTL
        key = _jwks.get(kid or "")
        may_fetch = now - _jwks_tried_at > _JWKS_RETRY or not _jwks_tried_at
    if key is not None and fresh:
        return key
    if not may_fetch and key is None:
        return None
    with _lock:
        _jwks_tried_at = now
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(5.0, connect=2.0)) as client:
            response = await client.get(f"{settings.supabase_url}/auth/v1/.well-known/jwks.json")
        keys = response.json().get("keys", []) if response.is_success else []
    except (httpx.HTTPError, ValueError, AttributeError):
        return key  # keep using what we had; the caller falls back to Supabase Auth if None
    loaded: dict[str, object] = {}
    for jwk in keys:
        try:
            loaded[str(jwk.get("kid", ""))] = jwt.PyJWK.from_dict(jwk).key
        except (jwt.PyJWKError, jwt.InvalidKeyError, ValueError, TypeError, AttributeError):
            continue
    with _lock:
        _jwks.clear()
        _jwks.update(loaded)
        _jwks_at = now
        return _jwks.get(kid or "")


def _principal_from_claims(claims: dict, ip: str) -> Principal:
    if claims.get("role") != "authenticated":
        raise AuthError(401, "Invalid or expired session")
    try:
        user_id = str(uuid.UUID(str(claims.get("sub"))))
    except ValueError as exc:
        raise AuthError(401, "Invalid or expired session") from exc
    return Principal(user_id=user_id, anonymous=claims.get("is_anonymous") is True, ip=ip)


def _decode(token: str, key, algorithms: list[str]) -> dict:
    try:
        return jwt.decode(
            token,
            key,
            algorithms=algorithms,
            audience="authenticated",
            issuer=f"{settings.supabase_url}/auth/v1",
            leeway=30,
            options={"require": ["exp", "sub"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise AuthError(401, "Invalid or expired session") from exc
    except jwt.PyJWTError as exc:
        raise AuthError(401, "Invalid or expired session") from exc


async def _verify_remote(token: str, ip: str) -> Principal:
    key = _token_key(token)
    now = time.monotonic()
    with _lock:
        hit = _remote.get(key)
        if hit and now - hit[0] < _REMOTE_TTL:
            return Principal(hit[1].user_id, hit[1].anonymous, False, ip)
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(5.0, connect=2.0)) as client:
            response = await client.get(
                f"{settings.supabase_url}/auth/v1/user",
                headers={"apikey": settings.supabase_anon_key, "Authorization": f"Bearer {token}"},
            )
    except httpx.HTTPError as exc:
        raise AuthError(503, "Authentication service unavailable") from exc
    if response.status_code in (401, 403):
        raise AuthError(401, "Invalid or expired session")
    if not response.is_success:
        raise AuthError(503, "Authentication service unavailable")
    try:
        body = response.json()
        principal = Principal(str(uuid.UUID(body.get("id"))), body.get("is_anonymous") is True, False, ip)
    except (AttributeError, TypeError, ValueError) as exc:
        raise AuthError(401, "Invalid authentication response") from exc
    with _lock:
        if len(_remote) > 5000:
            _remote.clear()
        _remote[key] = (now, principal)
    return principal


async def authenticate(authorization: str | None, ip: str = "") -> Principal:
    """Resolve the caller or raise AuthError. Fails closed when the cloud is not configured."""
    if settings.auth_disabled:
        # Explicit local-only development mode; Modal sets STEMBEAT_CLOUD=1 and cannot use this.
        return Principal(LOCAL_USER_ID, ip=ip)

    if not authorization and settings.legacy_clients:
        return Principal(LEGACY_USER_ID, legacy=True, ip=ip)

    if not settings.supabase_url or not settings.supabase_anon_key:
        raise AuthError(503, "API authentication is not configured")

    scheme, separator, token = (authorization or "").partition(" ")
    if not separator or scheme.lower() != "bearer" or not token or " " in token:
        raise AuthError(401, "Authentication required")

    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError as exc:
        raise AuthError(401, "Invalid or expired session") from exc
    alg = str(header.get("alg", ""))

    if alg in _ASYMMETRIC:
        key = await _signing_key(header.get("kid"), alg)
        if key is not None:
            return _principal_from_claims(_decode(token, key, [alg]), ip)
    elif alg == "HS256" and settings.supabase_jwt_secret:
        return _principal_from_claims(_decode(token, settings.supabase_jwt_secret, ["HS256"]), ip)

    return await _verify_remote(token, ip)


async def require_user(request: Request, authorization: str | None = Header(default=None)) -> str:
    """FastAPI dependency: the authenticated user id (the principal is kept on request.state)."""
    try:
        principal = await authenticate(authorization, client_ip(request))
    except AuthError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.detail) from exc
    request.state.principal = principal
    return principal.user_id


def principal_of(request: Request, user_id: str) -> Principal:
    """The principal resolved by require_user for this request (a plain one in tests that override it)."""
    principal = getattr(request.state, "principal", None)
    if isinstance(principal, Principal) and principal.user_id == user_id:
        return principal
    return Principal(user_id, ip=client_ip(request))

