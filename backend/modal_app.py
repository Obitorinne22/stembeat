"""StemBeat in the cloud (Modal), so tracks split without the PC.

Two kinds of containers, both scale to zero:
  api    CPU only. The same FastAPI app as on the PC (app.main): uploads, job status, stems, Тон/Эффекты,
         export, vocal takes. Files live on the `stembeat-data` volume, so they survive restarts.
  split  GPU (T4) or, without a card on the account, 8 CPU cores. Wakes only to split a track with Demucs
         (+ the lead vocal step for quality «clean» / «best»), streams progress back to `api`, returns the
         four MP3 stems and falls asleep a minute later.
  listen 4 CPU cores. Wakes only for «Распознать текст»: Whisper turns a vocal take into lines of text.
  render 4 CPU cores. Wakes only to draw a TikTok / Reels video (app.video) from a cut audio clip,
         streams progress back and returns the MP4.

Deploy: the «Deploy backend» GitHub Action runs `modal deploy backend/modal_app.py` on every push to
main that touches backend/ (needs the MODAL_TOKEN_ID / MODAL_TOKEN_SECRET repo secrets).
The app's URL is printed by the deploy: https://<workspace>--stembeat-api.us-east.modal.run
Free tier: no card means no charges (and no GPU), Modal stops jobs when the month's credit is used up.
"""

from __future__ import annotations

import os
from pathlib import Path

import modal

HERE = Path(__file__).parent
# Modal gives GPUs only to accounts with a payment method. Without one (free $1/month) the split runs
# on 8 CPU cores: about 2 minutes per track instead of ~30 s. Set the repo variable STEMBEAT_GPU=T4
# (GitHub → Settings → Secrets and variables → Actions → Variables) once a card is added.
GPU = os.environ.get("STEMBEAT_GPU") or None
# Read at deploy time from repo variables (see .github/workflows/deploy-backend.yml).
# LEGACY_CLIENTS=1 (default) keeps app builds made before the API required sign-in working, as one
# shared Free user limited per IP. Set the variable STEMBEAT_LEGACY_CLIENTS=0 once every tester runs
# a build that sends the Supabase token. PAUSED=1 is the kill switch for all new processing.
API_ENV = {
    "STEMBEAT_DATA_DIR": "/data",
    "STEMBEAT_DEVICE": "cpu",
    "STEMBEAT_TRUST_PROXY": "1",
    "STEMBEAT_LEGACY_CLIENTS": os.environ.get("STEMBEAT_LEGACY_CLIENTS") or "1",
    "STEMBEAT_PAUSED": os.environ.get("STEMBEAT_PAUSED") or "0",
    "STEMBEAT_DAILY_SPLIT_LIMIT": os.environ.get("STEMBEAT_DAILY_SPLIT_LIMIT") or "150",
}
KARAOKE = "https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR_MDXNET_KARA_2.onnx"
FFMPEG = "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-linux64-gpl.tar.xz"

image = (
    modal.Image.debian_slim(python_version="3.12")
    # libchromaprint-tools: fpcalc, the audio fingerprint of the «Сцена» check (app/scene_check.py).
    .apt_install("libsndfile1", "curl", "xz-utils", "libchromaprint-tools")
    # Debian's ffmpeg 5 lacks filters the effects use (afir irnorm), so a static current build.
    .run_commands(
        f"mkdir -p /opt/ffmpeg && curl -fsSL {FFMPEG} | tar -xJ -C /opt/ffmpeg --strip-components=1",
        "ln -s /opt/ffmpeg/bin/ffmpeg /usr/local/bin/ffmpeg && ln -s /opt/ffmpeg/bin/ffprobe /usr/local/bin/ffprobe",
        "ffmpeg -hide_banner -filters | grep -q afir",
    )
    .pip_install_from_requirements(str(HERE / "requirements.txt"))
    # Bake the models into the image so a cold container does not download them first:
    # htdemucs («fast», «clean»), htdemucs_ft («best») and the karaoke model of the lead vocal step.
    .run_commands(
        "python -c \"from demucs.pretrained import get_model; get_model('htdemucs'); get_model('htdemucs_ft')\"",
        f"mkdir -p /models && curl -fsSL -o /models/UVR_MDXNET_KARA_2.onnx {KARAOKE}",
        # Whisper «small» for «Распознать текст» (app.speech), int8 on a CPU.
        "python -c \"from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8', download_root='/models/whisper')\"",
    )
    .env({"STEMBEAT_CLOUD": "1", "STEMBEAT_FONTS": "/fonts", "STEMBEAT_MODELS_DIR": "/models"})
    .add_local_python_source("app")
    # Python sources carry only .py files; the video's fonts go in separately.
    .add_local_dir(str(HERE / "app" / "fonts"), "/fonts")
)

app = modal.App("stembeat", image=image)
data = modal.Volume.from_name("stembeat-data", create_if_missing=True)


@app.function(
    gpu=GPU,
    cpu=2.0 if GPU else 8.0,
    memory=4096 if GPU else 8192,
    # «best» on 8 CPU cores: ~9 min for a 4-minute track, up to ~25 min for the 10-minute limit.
    timeout=30 * 60,
    scaledown_window=60,
    # One remote split container at a time keeps beta compute spend predictable.
    max_containers=1,
    env={"STEMBEAT_DEVICE": "cuda" if GPU else "cpu"},
)
def split(source: bytes, ext: str, quality: str = "fast"):
    """Yields ("progress", 0..1, stage) while splitting, then ("done", meta, {stem: mp3}) or ("error", text)."""
    import queue
    import tempfile
    import threading

    from app import audio, worker
    from app.jobs import STEMS

    events: queue.Queue[tuple] = queue.Queue()
    with tempfile.TemporaryDirectory() as tmp:
        job_dir = Path(tmp)
        src = job_dir / f"source{ext}"
        src.write_bytes(source)

        def run() -> None:
            try:
                meta = worker.split(job_dir, src, lambda p, stage: events.put(("progress", p, stage)), quality)
                files = {name: (job_dir / "stems" / f"{name}.mp3").read_bytes() for name in STEMS}
                events.put(("done", meta, files))
            except audio.UserError as e:
                events.put(("error", str(e)))
            except Exception as e:  # noqa: BLE001 - surfaced to the api container below
                events.put(("crash", f"{type(e).__name__}: {e}"))

        threading.Thread(target=run, daemon=True).start()
        while True:
            event = events.get()
            if event[0] == "crash":
                raise RuntimeError(event[1])
            yield event
            if event[0] in ("done", "error"):
                return


@app.function(cpu=4.0, memory=2048, timeout=10 * 60, scaledown_window=60, max_containers=1)
def render(clip: bytes, cover: bytes | None, meta: dict):
    """Yields ("progress", 0..1) while drawing the video, then ("done", mp4 bytes) or ("error", text)."""
    import queue
    import tempfile
    import threading

    from app import audio, video

    events: queue.Queue[tuple] = queue.Queue()
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / "clip.wav"
        out = Path(tmp) / "video.mp4"
        src.write_bytes(clip)

        def run() -> None:
            try:
                video.render(src, out, video.VideoMeta(**meta), cover, lambda p: events.put(("progress", p)))
                events.put(("done", out.read_bytes()))
            except audio.UserError as e:
                events.put(("error", str(e)))
            except Exception as e:  # noqa: BLE001 - surfaced to the api container below
                events.put(("crash", f"{type(e).__name__}: {e}"))

        threading.Thread(target=run, daemon=True).start()
        last = 0.0
        while True:
            event = events.get()
            if event[0] == "crash":
                raise RuntimeError(event[1])
            if event[0] == "progress":
                if event[1] - last < 0.04:
                    continue  # ffmpeg reports twice a second; the app polls slower anyway
                last = event[1]
            yield event
            if event[0] in ("done", "error"):
                return


@app.function(cpu=4.0, memory=3072, timeout=5 * 60, scaledown_window=120, max_containers=2)
def listen(wav: bytes, language: str | None, hint: str = "") -> dict:
    """The words of a vocal take (16 kHz WAV): {"language", "lines": [{start, end, text}]} or {"error"}."""
    import tempfile

    from app import audio, speech

    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / "voice.wav"
        src.write_bytes(wav)
        try:
            return speech.run_model(src, language, hint)
        except audio.UserError as e:
            return {"error": str(e)}


@app.function(
    volumes={"/data": data},
    cpu=1.0,
    memory=2048,
    timeout=10 * 60,
    # One api container: it holds the job list in memory and is the only one writing the volume.
    max_containers=1,
    # The API owns an in-memory job queue; retain it through background processing and mobile polling.
    scaledown_window=10 * 60,
    env=API_ENV,
    # Required: SUPABASE_URL and SUPABASE_ANON_KEY from the same project used by the mobile app.
    # Optional: SUPABASE_JWT_SECRET (legacy HS256 projects) to verify tokens without asking Supabase.
    # Optional: SCENE_CHECK_KEY, the same value as the Vault secret «scene_check_key» in Supabase:
    # signs «Сцена» check receipts (docs/scene-protection.md).
    # Projects with asymmetric signing keys are verified through their public JWKS automatically.
    # The API never needs the service-role key.
    secrets=[modal.Secret.from_name("stembeat-supabase", required_keys=["SUPABASE_URL", "SUPABASE_ANON_KEY"])],
)
@modal.concurrent(max_inputs=20)
@modal.asgi_app(label="stembeat-api")
def api():
    from app import clips, janitor, main, speech, worker

    worker.remote_split = split.remote_gen
    clips.remote_render = render.remote_gen
    speech.remote_transcribe = listen.remote
    worker.on_saved = data.commit
    clips.on_saved = data.commit
    janitor.on_saved = data.commit
    return main.app
