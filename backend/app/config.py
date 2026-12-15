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


settings = Settings()
