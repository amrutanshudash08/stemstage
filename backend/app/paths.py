"""Shared filesystem locations + bundled ffmpeg discovery."""
import os
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
# Cloud deployments point this at a mounted volume (e.g. /library on Modal).
LIBRARY_DIR = Path(os.environ.get("STEMSTAGE_LIBRARY", BACKEND_DIR / "library"))
BIN_DIR = BACKEND_DIR / "bin"

LIBRARY_DIR.mkdir(parents=True, exist_ok=True)


def _find_ffmpeg_dir() -> str | None:
    """Locate the bin/ folder of the bundled ffmpeg build.

    Prefer a *shared* build (ships avcodec/avformat DLLs) — torchcodec, which
    torchaudio uses for decoding, loads those DLLs from PATH.
    """
    candidates = [exe.parent for exe in BIN_DIR.rglob("ffmpeg.exe")]
    for d in candidates:
        if list(d.glob("avcodec*.dll")):
            return str(d)
    return str(candidates[0]) if candidates else None


FFMPEG_DIR = _find_ffmpeg_dir()

# Make ffmpeg visible to yt-dlp, torchaudio and our own subprocess calls.
if FFMPEG_DIR and FFMPEG_DIR not in os.environ.get("PATH", ""):
    os.environ["PATH"] = FFMPEG_DIR + os.pathsep + os.environ.get("PATH", "")

FFMPEG_EXE = str(Path(FFMPEG_DIR) / "ffmpeg.exe") if FFMPEG_DIR else "ffmpeg"
