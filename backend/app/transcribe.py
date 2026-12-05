"""AI lyrics: transcribe the isolated vocal stem with faster-whisper when
LRCLIB has nothing. Output matches lyrics.json (synced lines)."""
import os
import threading
from pathlib import Path

_model = None
_model_lock = threading.Lock()
MODEL_SIZE = os.environ.get("STEMSTAGE_WHISPER", "small")


def _torch_dll_dir():
    """ctranslate2 needs cuBLAS/cuDNN on PATH — torch already ships them."""
    try:
        import torch
        lib = Path(torch.__file__).parent / "lib"
        if lib.is_dir():
            os.add_dll_directory(str(lib))
            os.environ["PATH"] = str(lib) + os.pathsep + os.environ.get("PATH", "")
    except Exception:
        pass


def _load():
    global _model
    with _model_lock:
        if _model is not None:
            return _model
        from faster_whisper import WhisperModel
        _torch_dll_dir()
        try:
            import torch
            if torch.cuda.is_available():
                _model = WhisperModel(MODEL_SIZE, device="cuda", compute_type="float16")
                return _model
        except Exception:
            pass
        _model = WhisperModel(MODEL_SIZE, device="cpu", compute_type="int8")
        return _model


def _decode_16k(path: Path):
    """Decode with our bundled ffmpeg (faster-whisper's PyAV path breaks on
    the installed av version) → 16 kHz mono float32."""
    import subprocess
    import numpy as np
    from .paths import FFMPEG_EXE

    out = subprocess.run(
        [FFMPEG_EXE, "-loglevel", "error", "-i", str(path),
         "-f", "f32le", "-ac", "1", "-ar", "16000", "-"],
        capture_output=True, check=True).stdout
    return np.frombuffer(out, dtype=np.float32)


def transcribe_vocals(vocals_path: Path) -> dict:
    model = _load()
    segments, info = model.transcribe(
        _decode_16k(vocals_path),
        vad_filter=True,                       # skip instrumental gaps (stops hallucinated lines)
        vad_parameters={"min_silence_duration_ms": 700},
        condition_on_previous_text=False,      # repetitive choruses otherwise loop
        beam_size=5,
    )
    lines = []
    for seg in segments:
        text = seg.text.strip()
        if not text or (lines and lines[-1]["text"] == text and seg.start - lines[-1]["t"] < 1):
            continue
        lines.append({"t": round(seg.start, 2), "text": text})
    if not lines:
        return {"synced": None, "source": "whisper"}
    return {"synced": True, "aligned": True, "lines": lines,
            "source": "whisper", "language": info.language}
