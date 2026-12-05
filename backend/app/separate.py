"""Demucs stem separation via its CLI (PyPI demucs 4.0.1 has no python API),
with tqdm progress parsing, then m4a encoding.
"""
import re
import subprocess
import sys
import threading
from pathlib import Path
from typing import Callable

from .paths import FFMPEG_EXE

MODELS = {
    "htdemucs_6s": ["vocals", "drums", "bass", "guitar", "piano", "other"],
    "htdemucs": ["vocals", "drums", "bass", "other"],
}

_PCT = re.compile(r"(\d{1,3})%\|")


def pick_device() -> str:
    import torch
    return "cuda" if torch.cuda.is_available() else "cpu"


def separate(wav_path: Path, stems_dir: Path, model: str,
             on_progress: Callable[[float], None]) -> list[str]:
    """Run Demucs on wav_path, write 192k .m4a stems into stems_dir.
    Returns the stem names written. on_progress receives 0..1.
    """
    if model not in MODELS:
        model = "htdemucs_6s"
    stems_dir.mkdir(parents=True, exist_ok=True)
    out_dir = wav_path.parent / "demucs_out"

    cmd = [
        sys.executable, "-m", "demucs.separate",
        "-n", model,
        "-d", pick_device(),
        "-o", str(out_dir),
        "--filename", "{stem}.{ext}",
        str(wav_path),
    ]

    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            text=True, encoding="utf-8", errors="replace", bufsize=1)

    stderr_tail: list[str] = []

    def read_stderr():
        # tqdm writes carriage-return-updated lines to stderr; scan for "NN%|".
        assert proc.stderr is not None
        buf = ""
        while True:
            ch = proc.stderr.read(1)
            if not ch:
                break
            if ch in ("\r", "\n"):
                m = _PCT.search(buf)
                if m:
                    on_progress(min(int(m.group(1)) / 100, 0.99))
                elif buf.strip():
                    stderr_tail.append(buf.strip())
                    del stderr_tail[:-40]
                buf = ""
            else:
                buf += ch

    t = threading.Thread(target=read_stderr, daemon=True)
    t.start()
    stdout, _ = proc.communicate()
    t.join(timeout=5)

    if proc.returncode != 0:
        # Prefer actual error lines over demucs's informational chatter.
        errors = [l for l in stderr_tail if re.search(r"error|exception|traceback", l, re.I)]
        detail = " | ".join((errors or stderr_tail)[-3:]) or (stdout or "")[-300:]
        raise RuntimeError(f"Demucs failed: {detail}")

    produced = out_dir / model
    names = []
    for wav_out in sorted(produced.glob("*.wav")):
        name = wav_out.stem
        m4a_out = stems_dir / f"{name}.m4a"
        subprocess.run(
            [FFMPEG_EXE, "-y", "-loglevel", "error", "-i", str(wav_out),
             "-c:a", "aac", "-b:a", "192k", str(m4a_out)],
            check=True,
        )
        names.append(name)
    if not names:
        raise RuntimeError("Demucs produced no stems.")

    import shutil
    shutil.rmtree(out_dir, ignore_errors=True)
    on_progress(1.0)
    return names
