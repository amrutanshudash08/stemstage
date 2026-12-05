"""StemStage on Modal — serverless GPU deployment.

    modal deploy modal_app.py

The whole FastAPI app (API, yt-dlp download, Demucs separation, chords,
lyrics, exports, file serving) runs in ONE T4-GPU container. Keeping
everything in a single container means one filesystem view — no cross-container
volume syncing and the in-process Demucs progress callback works directly.

- `stemstage-library` Volume: persistent track cache + Demucs model weights
  (cached via TORCH_HOME so they download only once).
- `stemstage-secrets` Secret: STEMSTAGE_PASSCODE (+ optional YTDLP_COOKIES).

The container is single-instance (in-memory job table) and scales to zero
10 min after the last request, so you only pay for the GPU while it's in use.
"""
import modal

app = modal.App("stemstage")

volume = modal.Volume.from_name("stemstage-library", create_if_missing=True)

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg")
    .pip_install(
        "fastapi[standard]",
        "yt-dlp",
        "demucs",
        "librosa",
        "soundfile",
        "httpx",
        "torch",
        "torchaudio",
        "torchcodec",
        "unidecode",
        "faster-whisper",
    )
    .env({
        "STEMSTAGE_LIBRARY": "/library",
        "TORCH_HOME": "/library/.torch",
    })
    .add_local_dir("app", remote_path="/root/app")
)


@app.function(
    image=image,
    gpu="T4",
    volumes={"/library": volume},
    secrets=[modal.Secret.from_name("stemstage-secrets")],
    max_containers=1,          # in-memory job table needs a single instance
    scaledown_window=60,       # release the GPU 60s after the last request
    timeout=3600,
)
@modal.concurrent(max_inputs=20)
@modal.asgi_app()
def web():
    from app.main import app as fastapi_app
    return fastapi_app
