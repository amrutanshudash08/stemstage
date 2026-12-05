"""StemStage backend — FastAPI app.

Run:  .venv\\Scripts\\python.exe -m uvicorn app.main:app --port 8000
"""
import hmac
import json
import os
import re
import shutil
from urllib.parse import quote

import uuid
import zipfile

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .export import export_mix
from .paths import LIBRARY_DIR
from .pipeline import jobs, start_job, start_upload_job
from .separate import MODELS

app = FastAPI(title="StemStage")

# Shared passcode (set STEMSTAGE_PASSCODE in prod; empty = auth disabled for local dev).
PASSCODE = os.environ.get("STEMSTAGE_PASSCODE", "")


@app.middleware("http")
async def require_passcode(request: Request, call_next):
    if PASSCODE and request.method != "OPTIONS" and request.url.path != "/api/health":
        supplied = (request.headers.get("x-stemstage-key")
                    or request.query_params.get("key") or "")
        if not hmac.compare_digest(supplied, PASSCODE):
            return JSONResponse({"detail": "Invalid or missing passcode."}, status_code=401)
    return await call_next(request)


# Added after the auth middleware so CORS wraps outermost (401s stay readable cross-origin).
# Desktop (Electron) loads via file:// → "null" origin, and it's a local-only app,
# so allow any origin in that mode.
if os.environ.get("STEMSTAGE_DESKTOP") == "1":
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Content-Disposition"],
    )
else:
    app.add_middleware(
        CORSMiddleware,
        # 3000 = Next dev server, 8123 = the desktop app's bundled UI
        allow_origins=["http://localhost:3000", "http://127.0.0.1:3000",
                       "http://127.0.0.1:8123", "http://localhost:8123"],
        allow_origin_regex=r"https://.*\.vercel\.app",
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Content-Disposition"],
    )

# Stems, covers etc: /files/<trackId>/stems/vocals.m4a
app.mount("/files", StaticFiles(directory=str(LIBRARY_DIR)), name="files")


class JobRequest(BaseModel):
    url: str
    model: str = "htdemucs_6s"


@app.post("/api/jobs")
def create_job(req: JobRequest):
    if req.model not in MODELS:
        raise HTTPException(400, f"Unknown model. Use one of: {', '.join(MODELS)}")
    if not req.url.strip():
        raise HTTPException(400, "Paste a YouTube, Spotify, or Apple Music link.")
    return {"id": start_job(req.url, req.model)}


UPLOAD_EXTS = {".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".opus", ".wma",
               ".aiff", ".aif", ".mp4", ".mov", ".mkv", ".webm"}


@app.post("/api/upload")
def upload(file: UploadFile = File(...), model: str = Form("htdemucs_6s")):
    """Split a local audio (or video) file instead of a link."""
    if model not in MODELS:
        raise HTTPException(400, f"Unknown model. Use one of: {', '.join(MODELS)}")
    name = os.path.basename(file.filename or "upload.mp3")
    ext = os.path.splitext(name)[1].lower()
    if ext not in UPLOAD_EXTS:
        raise HTTPException(400, "That doesn't look like an audio file "
                                 f"({ext or 'no extension'}).")
    tmp_dir = LIBRARY_DIR / f"_tmp_up_{uuid.uuid4().hex[:12]}"
    tmp_dir.mkdir(parents=True)
    dest = tmp_dir / f"upload{ext}"
    with open(dest, "wb") as out:
        shutil.copyfileobj(file.file, out, length=1 << 20)
    return {"id": start_upload_job(dest, name, model)}


@app.get("/api/jobs/{job_id}")
def job_status(job_id: str):
    job = jobs.get(job_id)
    if not job:
        raise HTTPException(404, "No such job.")
    return job


def _read_meta(track_dir):
    try:
        return json.loads((track_dir / "meta.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


@app.get("/api/library")
def library():
    tracks = []
    for d in LIBRARY_DIR.iterdir():
        if d.is_dir() and not d.name.startswith("_tmp"):
            meta = _read_meta(d)
            if meta:
                tracks.append(meta)
    tracks.sort(key=lambda m: m.get("created", 0), reverse=True)
    return {"tracks": tracks}


@app.get("/api/tracks/{track_id}")
def track(track_id: str):
    track_dir = LIBRARY_DIR / track_id
    meta = _read_meta(track_dir)
    if not meta:
        raise HTTPException(404, "Track not found.")
    def load(name):
        try:
            return json.loads((track_dir / name).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None

    return {"meta": meta, "chords": load("chords.json"), "lyrics": load("lyrics.json"),
            "analysis": load("analysis.json")}


@app.post("/api/tracks/{track_id}/analyze")
def analyze_track(track_id: str):
    """Beat grid + sections for tracks processed before analysis existed
    (rebuilt from the stems — the source wav isn't kept)."""
    from .analysis import analyze, stems_to_wav
    from .pipeline import _commit_volume

    track_dir = LIBRARY_DIR / track_id
    meta = _read_meta(track_dir)
    if not meta:
        raise HTTPException(404, "Track not found.")
    cache = track_dir / "analysis.json"
    if cache.exists():
        try:
            return json.loads(cache.read_text(encoding="utf-8"))
        except ValueError:
            pass
    tmp = track_dir / "_analysis_mix.wav"
    try:
        stems_to_wav(track_dir, meta["stems"], tmp)
        result = analyze(str(tmp))
    finally:
        tmp.unlink(missing_ok=True)
    cache.write_text(json.dumps(result), encoding="utf-8")
    _commit_volume()
    return result


@app.post("/api/tracks/{track_id}/transcribe-lyrics")
def transcribe_lyrics(track_id: str):
    """AI lyrics from the isolated vocal stem (Whisper) — for songs LRCLIB
    doesn't know, uploads, covers, etc."""
    from .transcribe import transcribe_vocals
    from .pipeline import _commit_volume

    track_dir = LIBRARY_DIR / track_id
    meta = _read_meta(track_dir)
    if not meta:
        raise HTTPException(404, "Track not found.")
    vocals = track_dir / "stems" / "vocals.m4a"
    if not vocals.exists():
        raise HTTPException(404, "This track has no vocal stem.")
    lyr = transcribe_vocals(vocals)
    if not lyr.get("lines"):
        raise HTTPException(422, "Couldn't hear any singing to transcribe.")
    (track_dir / "lyrics.json").write_text(json.dumps(lyr, ensure_ascii=False),
                                           encoding="utf-8")
    (track_dir / "lyrics_roman.json").unlink(missing_ok=True)
    _commit_volume()
    return lyr


@app.post("/api/tracks/{track_id}/refresh-cover")
def refresh_cover(track_id: str):
    """Re-fetch the cover (album art lookup) for an existing track."""
    import time
    from .pipeline import _commit_volume, save_cover

    track_dir = LIBRARY_DIR / track_id
    meta = _read_meta(track_dir)
    if not meta:
        raise HTTPException(404, "Track not found.")
    source = save_cover(track_dir, meta)
    if not source:
        raise HTTPException(404, "No cover found.")
    meta.update(hasCover=True, coverSource=source, coverVersion=int(time.time()))
    (track_dir / "meta.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    _commit_volume()
    return meta


def _download_base(meta: dict, track_id: str) -> str:
    title = meta.get("title") or track_id
    artist = meta.get("artist") or ""
    # YouTube titles usually already contain the artist — avoid "Artist - Artist - Song".
    base = title if (not artist or artist.lower() in title.lower()) else f"{artist} - {title}"
    return re.sub(r'[\\/:*?"<>|]+', "", base)[:120]


@app.get("/api/tracks/{track_id}/stems.zip")
def stems_zip(track_id: str):
    """All stems in one zip (m4a, already compressed → stored, not deflated)."""
    track_dir = LIBRARY_DIR / track_id
    meta = _read_meta(track_dir)
    if not meta:
        raise HTTPException(404, "Track not found.")
    out = track_dir / "exports" / "stems.zip"
    if not out.exists():
        out.parent.mkdir(exist_ok=True)
        with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as z:
            for stem in meta["stems"]:
                z.write(track_dir / "stems" / f"{stem}.m4a", f"{stem}.m4a")
    filename = f"{_download_base(meta, track_id)} [stems].zip"
    return FileResponse(out, media_type="application/zip",
                        headers={"Content-Disposition":
                                 f"attachment; filename*=UTF-8''{quote(filename)}"})


@app.post("/api/tracks/{track_id}/refetch-lyrics")
def refetch_lyrics(track_id: str):
    """Re-run lyrics matching for an already-processed track (no GPU work)."""
    from .lyrics import fetch_lyrics
    from .pipeline import _commit_volume

    track_dir = LIBRARY_DIR / track_id
    meta = _read_meta(track_dir)
    if not meta:
        raise HTTPException(404, "Track not found.")

    lyr = fetch_lyrics(meta.get("artist") or "", meta.get("title") or "",
                       meta.get("duration"))
    (track_dir / "lyrics.json").write_text(json.dumps(lyr, ensure_ascii=False),
                                           encoding="utf-8")
    (track_dir / "lyrics_roman.json").unlink(missing_ok=True)  # stale romanization
    _commit_volume()
    return lyr


@app.post("/api/tracks/{track_id}/romanize-lyrics")
def romanize_track_lyrics(track_id: str):
    """Transliterate lyrics into Latin script (Hinglish etc.), keeping timing
    and the original words. Cached."""
    from .transliterate import romanize_lines
    from .pipeline import _commit_volume

    track_dir = LIBRARY_DIR / track_id
    if not (track_dir / "meta.json").exists():
        raise HTTPException(404, "Track not found.")

    cache = track_dir / "lyrics_roman.json"
    if cache.exists():
        try:
            return json.loads(cache.read_text(encoding="utf-8"))
        except ValueError:
            pass

    try:
        lyrics = json.loads((track_dir / "lyrics.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise HTTPException(404, "No lyrics to romanize — fetch lyrics first.")

    if lyrics.get("lines"):
        texts = [ln["text"] for ln in lyrics["lines"]]
        roman, changed = romanize_lines(texts)
        out = {
            "synced": lyrics.get("synced", True),
            "aligned": lyrics.get("aligned", True),
            "lines": [{"t": ln["t"], "text": tx} for ln, tx in zip(lyrics["lines"], roman)],
            "romanized": True,
            "changed": changed,
        }
    elif lyrics.get("plain"):
        roman, changed = romanize_lines(lyrics["plain"].split("\n"))
        out = {"synced": False, "plain": "\n".join(roman),
               "romanized": True, "changed": changed}
    else:
        raise HTTPException(404, "No lyrics to romanize.")

    cache.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    _commit_volume()
    return out


def _dir_size(p) -> int:
    total = 0
    for f in p.rglob("*"):
        try:
            if f.is_file():
                total += f.stat().st_size
        except OSError:
            pass
    return total


# Regenerable files: rendered speed/pitch versions, exported mixes, stem zips.
_CACHE_DIRS = ("render", "exports")


@app.get("/api/storage")
def storage():
    """Disk use per track (stems vs. regenerable cache) + leftover temp folders."""
    tracks, tmp = [], 0
    for d in LIBRARY_DIR.iterdir():
        if not d.is_dir():
            continue
        if d.name.startswith("_tmp"):
            tmp += _dir_size(d)
            continue
        meta = _read_meta(d)
        if not meta:
            continue
        cache = sum(_dir_size(d / c) for c in _CACHE_DIRS if (d / c).exists())
        total = _dir_size(d)
        tracks.append({"id": d.name, "title": meta.get("title"), "artist": meta.get("artist"),
                       "hasCover": meta.get("hasCover"), "coverVersion": meta.get("coverVersion"),
                       "bytes": total, "cacheBytes": cache, "created": meta.get("created", 0)})
    tracks.sort(key=lambda t: t["bytes"], reverse=True)
    return {"tracks": tracks, "tempBytes": tmp,
            "totalBytes": sum(t["bytes"] for t in tracks) + tmp,
            "cacheBytes": sum(t["cacheBytes"] for t in tracks) + tmp}


@app.post("/api/storage/clear-cache")
def clear_cache():
    """Delete everything that can be regenerated (renders, exports, leftover
    temp downloads). Songs, stems, lyrics and chords stay."""
    freed = 0
    for d in LIBRARY_DIR.iterdir():
        if not d.is_dir():
            continue
        targets = [d] if d.name.startswith("_tmp") else [d / c for c in _CACHE_DIRS]
        for t in targets:
            if t.exists():
                freed += _dir_size(t)
                shutil.rmtree(t, ignore_errors=True)
    return {"freedBytes": freed}


@app.delete("/api/tracks/{track_id}")
def delete_track(track_id: str):
    track_dir = LIBRARY_DIR / track_id
    if not (track_dir.is_dir() and (track_dir / "meta.json").exists()):
        raise HTTPException(404, "Track not found.")
    shutil.rmtree(track_dir, ignore_errors=True)
    return {"ok": True}


class RenderRequest(BaseModel):
    speed: float = 1.0
    semitones: int = 0


@app.post("/api/tracks/{track_id}/render")
def render_track(track_id: str, req: RenderRequest):
    """Rubber Band–quality stems at a speed / transpose (cached). Returns
    the folder under /files/<id>/render/ to load them from."""
    from .render import render_variant

    track_dir = LIBRARY_DIR / track_id
    meta = _read_meta(track_dir)
    if not meta:
        raise HTTPException(404, "Track not found.")
    speed = round(max(0.5, min(1.5, req.speed)), 2)
    semis = max(-6, min(6, int(req.semitones)))
    try:
        name = render_variant(track_dir, meta["stems"], speed, semis)
    except RuntimeError as e:
        raise HTTPException(500, str(e))
    return {"variant": name, "speed": speed, "semitones": semis}


class ExportRequest(BaseModel):
    gains: dict[str, float] = {}
    pans: dict[str, float] = {}
    semitones: int = 0
    speed: float = 1.0
    format: str = "mp3"


@app.post("/api/tracks/{track_id}/export")
def export_track(track_id: str, req: ExportRequest):
    track_dir = LIBRARY_DIR / track_id
    meta = _read_meta(track_dir)
    if not meta:
        raise HTTPException(404, "Track not found.")
    try:
        out = export_mix(track_dir, meta["stems"], req.gains, req.semitones,
                         "mp3" if req.format != "m4a" else "m4a", req.speed, req.pans)
    except RuntimeError as e:
        raise HTTPException(500, str(e))

    base = _download_base(meta, track_id)
    if req.semitones:
        base += f" ({req.semitones:+d}st)"
    if abs(req.speed - 1) > 0.001:
        base += f" ({round(req.speed * 100)}%)"
    filename = f"{base} [StemStage mix]{out.suffix}"
    return FileResponse(
        out,
        media_type="audio/mpeg" if out.suffix == ".mp3" else "audio/mp4",
        headers={"Content-Disposition":
                 f"attachment; filename*=UTF-8''{quote(filename)}"},
    )


@app.get("/api/health")
def health():
    return {"ok": True, "auth": bool(PASSCODE)}
