from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    data_dir: Path = field(default_factory=lambda: Path(os.getenv("STEMBEAT_DATA_DIR", "./data")))
    # Quality «fast» and «clean»; «best» uses best_model (4 models in a bag, ~4x slower, cleaner).
    model: str = os.getenv("STEMBEAT_MODEL", "htdemucs")
    best_model: str = os.getenv("STEMBEAT_BEST_MODEL", "htdemucs_ft")
    # Off: «Вокал» keeps every voice Demucs finds (lead, doubles, ad-libs, backing), so «Бит» and
    # «Акапелла» really drop / keep all singing. On: «clean» / «best» run the karaoke model and move
    # what is not the lead voice into «Остальное» (2026-11-28 idea for vocal samples in a beat). With
    # it on, users heard the voice in «Бит» (2026-11-28 and 2026-12-21 reports), so it is off.
    backing_to_beat: bool = os.getenv("STEMBEAT_BACKING_TO_BEAT") == "1"
    device: str = os.getenv("STEMBEAT_DEVICE", "auto")  # auto: the GPU when there is one, else CPU
    max_upload_bytes: int = int(os.getenv("STEMBEAT_MAX_UPLOAD_MB", "60")) * 1024 * 1024
    # Videos carry the picture too, so they may be bigger; only their sound is kept.
    max_video_upload_bytes: int = int(os.getenv("STEMBEAT_MAX_VIDEO_UPLOAD_MB", "200")) * 1024 * 1024
    max_duration_sec: int = int(os.getenv("STEMBEAT_MAX_DURATION_SEC", "600"))
    max_queue_size: int = max(1, int(os.getenv("STEMBEAT_MAX_QUEUE_SIZE", "5")))
    # Set in the Modal image: the app shows «облако» and phrases hints for it.
    cloud: bool = os.getenv("STEMBEAT_CLOUD") == "1"
    supabase_url: str = os.getenv("SUPABASE_URL", "").rstrip("/")
    supabase_anon_key: str = os.getenv("SUPABASE_ANON_KEY", "")
    revenuecat_secret_api_key: str = os.getenv("REVENUECAT_SECRET_API_KEY", "")
    # Only the local start-server script enables this; cloud mode must always authenticate.
    auth_disabled: bool = os.getenv("STEMBEAT_AUTH_DISABLED") == "1" and os.getenv("STEMBEAT_CLOUD") != "1"
    cors_origins: tuple[str, ...] = tuple(
        origin.strip() for origin in os.getenv("STEMBEAT_CORS_ORIGINS", "http://localhost:8081,http://localhost:19006").split(",") if origin.strip()
    )
    mp3_bitrate: str = os.getenv("STEMBEAT_MP3_BITRATE", "320k")
    # Legacy HS256 projects only; projects with asymmetric signing keys are verified through JWKS.
    supabase_jwt_secret: str = os.getenv("SUPABASE_JWT_SECRET", "")
    # «Сцена» check receipts (app/scene_check.py): the same value as the Vault secret
    # «scene_check_key» in Supabase. Empty: receipts are unsigned and the database trusts only
    # what hurts the uploader (a «review» verdict).
    scene_check_key: str = os.getenv("SCENE_CHECK_KEY", "")
    # Published files are capped at 50 MB by the «tracks» bucket.
    max_scene_upload_bytes: int = 50 * 1024 * 1024
    # Transition for app builds that predate API tokens: requests WITHOUT a token are served as one
    # shared Free «legacy» user, limited per IP address. Turn off once every tester has a new build.
    legacy_clients: bool = os.getenv("STEMBEAT_LEGACY_CLIENTS") == "1"
    # Behind Modal's proxy the client address comes from X-Forwarded-For.
    trust_proxy: bool = os.getenv("STEMBEAT_TRUST_PROXY") == "1"
    # Kill switch: refuse all new processing (uploads, takes, exports, videos) with 503.
    paused: bool = os.getenv("STEMBEAT_PAUSED") == "1"
    # Spend guard: new splits per UTC day for the whole service, and Free splits per IP per 24 h
    # (anonymous guests and old builds included).
    daily_split_limit: int = int(os.getenv("STEMBEAT_DAILY_SPLIT_LIMIT", "150"))
    # Free plan: new splits per account per rolling 24 h (WAV stays Pro; «Максимум» quality is for everyone since 2026-12-18).
    free_splits_per_day: int = int(os.getenv("STEMBEAT_FREE_SPLITS_PER_DAY", "3"))
    free_splits_per_ip_day: int = int(os.getenv("STEMBEAT_FREE_SPLITS_PER_IP_DAY", "10"))
    # Request rate per IP address (polling is 40/min per open track) and heavy POSTs per IP per hour.
    requests_per_minute: int = int(os.getenv("STEMBEAT_REQUESTS_PER_MINUTE", "300"))
    uploads_per_hour: int = int(os.getenv("STEMBEAT_UPLOADS_PER_HOUR", "120"))
    # How long files stay on the server: split tracks, vocal takes, one-off exports.
    job_ttl_days: float = float(os.getenv("STEMBEAT_JOB_TTL_DAYS", "30"))
    take_ttl_days: float = float(os.getenv("STEMBEAT_TAKE_TTL_DAYS", "7"))
    export_ttl_hours: float = float(os.getenv("STEMBEAT_EXPORT_TTL_HOURS", "24"))


settings = Settings()
