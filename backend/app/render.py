"""Studio-quality speed / pitch versions of the stems.

The browser can only do granular pitch correction, which sounds grainy at
big speed changes. So when the player settles on a speed/transpose, it asks
for this render: every stem is run through Rubber Band (ffmpeg filter) in
parallel, cached per setting, and the player swaps the buffers in.
"""
import shutil
import subprocess
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .paths import FFMPEG_EXE

MAX_CACHED = 6               # render variants kept per track
_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()


def variant_name(speed: float, semitones: int) -> str:
    return f"s{speed:.2f}_t{semitones:+d}"


def _lock_for(key: str) -> threading.Lock:
    with _locks_guard:
        return _locks.setdefault(key, threading.Lock())


def _render_one(src: Path, dst: Path, speed: float, semitones: int):
    pitch = 2 ** (semitones / 12)
    tmp = dst.with_suffix(".part.m4a")
    af = f"rubberband=tempo={speed}:pitch={pitch:.8f}:pitchq=quality:formant=preserved"
    r = subprocess.run(
        [FFMPEG_EXE, "-y", "-loglevel", "error", "-i", str(src), "-af", af,
         "-c:a", "aac", "-b:a", "192k", str(tmp)],
        capture_output=True, text=True)
    if r.returncode != 0 or not tmp.exists():
        raise RuntimeError(f"Render failed for {src.name}: {(r.stderr or '')[-300:]}")
    tmp.replace(dst)


def render_variant(track_dir: Path, stems: list[str], speed: float, semitones: int) -> str:
    """Render (or reuse) all stems at this speed/pitch. Returns the variant
    folder name under track_dir/render/."""
    name = variant_name(speed, semitones)
    out = track_dir / "render" / name
    with _lock_for(f"{track_dir.name}/{name}"):
        if all((out / f"{s}.m4a").exists() for s in stems):
            out.touch()  # mark recently used
            return name
        out.mkdir(parents=True, exist_ok=True)
        todo = [s for s in stems if not (out / f"{s}.m4a").exists()]
        with ThreadPoolExecutor(max_workers=len(todo)) as pool:
            list(pool.map(lambda s: _render_one(track_dir / "stems" / f"{s}.m4a",
                                                out / f"{s}.m4a", speed, semitones), todo))
    _prune(track_dir / "render")
    return name


def _prune(root: Path):
    dirs = sorted((d for d in root.iterdir() if d.is_dir()),
                  key=lambda d: d.stat().st_mtime, reverse=True)
    for d in dirs[MAX_CACHED:]:
        shutil.rmtree(d, ignore_errors=True)
