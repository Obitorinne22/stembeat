"""Supabase access-token verification for the processing API.

The mobile app sends its Supabase access token as a Bearer token. The API verifies
it against Supabase Auth so revoked/expired sessions are rejected by the authority
that issued them. Never log or persist the token itself.
"""
from __future__ import annotations

import uuid

import httpx
from fastapi import Header, HTTPException

from .config import settings


async def require_user(authorization: str | None = Header(default=None)) -> str:
    """Return the authenticated Supabase user UUID or fail closed."""
    if settings.auth_disabled:
        # Explicit local-only development mode; Modal sets STEMBEAT_CLOUD=1 and cannot use this.
        return "local-development"

    if not settings.supabase_url or not settings.supabase_anon_key:
        raise HTTPException(status_code=503, detail="API authentication is not configured")

    scheme, separator, token = (authorization or "").partition(" ")
    if not separator or scheme.lower() != "bearer" or not token or " " in token:
        raise HTTPException(status_code=401, detail="Authentication required")

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(5.0, connect=2.0)) as client:
            response = await client.get(
                f"{settings.supabase_url}/auth/v1/user",
                headers={
                    "apikey": settings.supabase_anon_key,
                    "Authorization": f"Bearer {token}",
                },
            )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="Authentication service unavailable") from exc

    if response.status_code in (401, 403):
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    if not response.is_success:
        raise HTTPException(status_code=503, detail="Authentication service unavailable")

    try:
        user_id = response.json().get("id")
        return str(uuid.UUID(user_id))
    except (AttributeError, TypeError, ValueError):
        raise HTTPException(status_code=401, detail="Invalid authentication response")
