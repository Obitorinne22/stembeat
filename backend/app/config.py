from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    data_dir: Path = field(default_factory=lambda: Path(os.getenv("STEMBEAT_DATA_DIR", "./data")))
    # htdemucs for Free, htdemucs_ft (4x slower, cleaner) planned for Pro.
    model: str = os.getenv("STEMBEAT_MODEL", "htdemucs")
    device: str = os.getenv("STEMBEAT_DEVICE", "auto")  # auto: the GPU when there is one, else CPU
    max_upload_bytes: int = int(os.getenv("STEMBEAT_MAX_UPLOAD_MB", "60")) * 1024 * 1024
    # Videos carry the picture too, so they may be bigger; only their sound is kept.
    max_video_upload_bytes: int = int(os.getenv("STEMBEAT_MAX_VIDEO_UPLOAD_MB", "200")) * 1024 * 1024
    max_duration_sec: int = int(os.getenv("STEMBEAT_MAX_DURATION_SEC", "600"))
    mp3_bitrate: str = os.getenv("STEMBEAT_MP3_BITRATE", "320k")


settings = Settings()
