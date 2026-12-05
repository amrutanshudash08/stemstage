"""Export a custom mix: per-stem gains + pitch shift + speed baked into one
audio file.

Pitch/speed use ffmpeg's rubberband filter (formant-safe, high quality) when
the bundled build has it, else the asetrate/atempo trick.
"""
import hashlib
import json
import subprocess
from pathlib import Path

from .paths import FFMPEG_EXE

SAMPLE_RATE = 44100  # demucs output rate


def _has_rubberband() -> bool:
    global _RUBBERBAND
    if _RUBBERBAND is None:
        out = subprocess.run([FFMPEG_EXE, "-hide_banner", "-filters"],
                             capture_output=True, text=True).stdout
        _RUBBERBAND = " rubberband " in out
    return _RUBBERBAND


_RUBBERBAND: bool | None = None


def _atempo_chain(factor: float) -> str:
    """atempo only accepts 0.5..2.0 per instance — chain as needed."""
    parts = []
    while factor < 0.5:
        parts.append("atempo=0.5")
        factor /= 0.5
    while factor > 2.0:
        parts.append("atempo=2.0")
        factor /= 2.0
    parts.append(f"atempo={factor:.8f}")
    return ",".join(parts)


def export_mix(track_dir: Path, stems: list[str], gains: dict[str, float],
               semitones: int, fmt: str = "mp3", speed: float = 1.0,
               pans: dict[str, float] | None = None) -> Path:
    """Render the mix and return the output path (cached by parameter hash)."""
    semitones = max(-6, min(6, int(semitones)))
    speed = round(max(0.5, min(1.5, float(speed))), 3)
    clean_gains = {s: max(0.0, min(2.0, float(gains.get(s, 1.0)))) for s in stems}
    clean_pans = {s: round(max(-1.0, min(1.0, float((pans or {}).get(s, 0.0)))), 3)
                  for s in stems}

    key = hashlib.sha1(
        json.dumps({"g": clean_gains, "p": clean_pans, "t": semitones, "s": speed, "f": fmt},
                   sort_keys=True).encode()
    ).hexdigest()[:12]
    exports_dir = track_dir / "exports"
    exports_dir.mkdir(exist_ok=True)
    ext = "mp3" if fmt == "mp3" else "m4a"
    out_path = exports_dir / f"mix_{key}.{ext}"
    if out_path.exists():
        return out_path

    args = [FFMPEG_EXE, "-y", "-loglevel", "error"]
    filters = []
    for i, stem in enumerate(stems):
        args += ["-i", str(track_dir / "stems" / f"{stem}.m4a")]
        pan = clean_pans[stem]
        # balance like the player's StereoPanner: attenuate the opposite side
        bal = (f",pan=stereo|c0={min(1.0, 1 - pan):.4f}*c0|c1={min(1.0, 1 + pan):.4f}*c1"
               if pan else "")
        filters.append(f"[{i}:a]volume={clean_gains[stem]}{bal}[a{i}]")

    inputs = "".join(f"[a{i}]" for i in range(len(stems)))
    chain = f"{inputs}amix=inputs={len(stems)}:normalize=0[mix]"

    factor = 2 ** (semitones / 12)
    if semitones == 0 and speed == 1.0:
        post = "[mix]alimiter=limit=0.97[out]"
    elif _has_rubberband():
        post = (f"[mix]rubberband=tempo={speed}:pitch={factor:.8f}:pitchq=quality,"
                f"alimiter=limit=0.97[out]")
    else:
        post = (f"[mix]asetrate={SAMPLE_RATE}*{factor:.8f},"
                f"aresample={SAMPLE_RATE},{_atempo_chain(speed / factor)},"
                f"alimiter=limit=0.97[out]")

    filter_complex = ";".join(filters + [chain, post])
    if fmt == "mp3":
        codec = ["-c:a", "libmp3lame", "-b:a", "320k"]
    else:
        codec = ["-c:a", "aac", "-b:a", "256k"]

    args += ["-filter_complex", filter_complex, "-map", "[out]", *codec, str(out_path)]
    result = subprocess.run(args, capture_output=True, text=True)
    if result.returncode != 0 or not out_path.exists():
        raise RuntimeError(f"Export failed: {(result.stderr or '')[-400:]}")
    return out_path
