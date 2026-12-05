"""Job pipeline: resolve → download → separate → chords → lyrics.

Each job runs in its own thread; progress is polled via the jobs dict.
Results are cached in library/<track_id>/ so repeat links are instant.
"""
import json
import os
import tempfile
import threading
import time
import uuid
from pathlib import Path

import httpx

from .paths import LIBRARY_DIR, FFMPEG_DIR
from .resolver import resolve, ResolveError
from .separate import separate, MODELS
from .chords import detect_chords
from .analysis import analyze
from .lyrics import fetch_lyrics

# On Modal the library lives on a persistent Volume that must be committed so
# results survive the container scaling to zero.
ON_MODAL = os.environ.get("STEMSTAGE_LIBRARY", "").startswith("/library")

jobs: dict[str, dict] = {}          # job_id -> {stage, percent, error, trackId}
_jobs_lock = threading.Lock()


def _cookiefile() -> str | None:
    """yt-dlp cookies from env (Netscape format) — needed when YouTube
    bot-checks datacenter IPs."""
    contents = os.environ.get("YTDLP_COOKIES", "")
    if not contents.strip():
        return None
    f = tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8")
    f.write(contents)
    f.close()
    return f.name


def _commit_volume():
    """Persist volume writes on Modal (no-op locally)."""
    if not ON_MODAL:
        return
    try:
        import modal
        modal.Volume.from_name("stemstage-library").commit()
    except Exception:
        pass


# yt-dlp errors that mean "this IP is blocked/throttled" → try SoundCloud instead.
_BLOCK_SIGNS = (
    "sign in to confirm", "not a bot", "403", "forbidden",
    "unable to download", "http error 429", "too many requests",
    "failed to extract", "please try again later", "unavailable",
)


def _looks_blocked(err: str) -> bool:
    e = err.lower()
    return any(s in e for s in _BLOCK_SIGNS)


def _yt_oembed_query(url: str) -> str:
    """Get 'channel title' for a YouTube URL via oEmbed (works from any IP —
    no auth, not bot-blocked), so we can search SoundCloud when the download
    itself is blocked."""
    try:
        r = httpx.get("https://www.youtube.com/oembed",
                      params={"url": url, "format": "json"}, timeout=10)
        if r.status_code == 200:
            d = r.json()
            return f"{d.get('author_name', '')} {d.get('title', '')}".strip()
    except (httpx.HTTPError, ValueError):
        pass
    return ""


def _update(job_id: str, **kw):
    with _jobs_lock:
        jobs[job_id].update(**kw)


def start_job(url: str, model: str) -> str:
    job_id = uuid.uuid4().hex[:12]
    with _jobs_lock:
        jobs[job_id] = {"stage": "resolve", "percent": 0, "error": None,
                        "trackId": None, "created": time.time()}
    threading.Thread(target=_run, args=(job_id, url, model), daemon=True).start()
    return job_id


def _run(job_id: str, url: str, model: str):
    try:
        # ---- 1. resolve -------------------------------------------------
        info = resolve(url)
        _update(job_id, stage="download", percent=0)

        # ---- 2. download (yt-dlp) ---------------------------------------
        import yt_dlp

        def hook(d):
            if d.get("status") == "downloading":
                total = d.get("total_bytes") or d.get("total_bytes_estimate")
                if total:
                    _update(job_id, percent=round(100 * d.get("downloaded_bytes", 0) / total))

        from .lyrics import _clean_artist, _clean_title

        tmp_dir = LIBRARY_DIR / f"_tmp_{job_id}"
        tmp_dir.mkdir(parents=True, exist_ok=True)
        base_opts = {
            "format": "bestaudio/best",
            "outtmpl": str(tmp_dir / "source.%(ext)s"),
            "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "wav"}],
            "noplaylist": True,
            "quiet": True,
            "no_warnings": True,
            "progress_hooks": [hook],
            "retries": 5,
            "fragment_retries": 5,
        }
        if FFMPEG_DIR:
            base_opts["ffmpeg_location"] = FFMPEG_DIR
        cookiefile = _cookiefile()
        if cookiefile:
            base_opts["cookiefile"] = cookiefile

        # Clean "artist title" query for the SoundCloud fallback (and used to
        # label the track). Spotify/Apple links give clean metadata already.
        search_q = ""
        if info.title:
            search_q = f"{_clean_artist(info.artist or '')} {_clean_title(info.title)}".strip()

        ydl_info = None
        source = None
        yt_dur = None  # YouTube-reported length → target for the SoundCloud match

        # --- Attempt A: YouTube (best quality/coverage) ---
        try:
            yt_opts = dict(base_opts)
            # Datacenter IPs 403 on the web client's media; tv/ios/android help.
            yt_opts["extractor_args"] = {
                "youtube": {"player_client": ["tv", "ios", "android", "web"]}
            }
            with yt_dlp.YoutubeDL(yt_opts) as ydl:
                yinfo = ydl.extract_info(info.yt_target, download=False)
                if "entries" in yinfo:  # search result
                    entries = [e for e in yinfo["entries"] if e]
                    if not entries:
                        raise RuntimeError("No YouTube match found for this track.")
                    yinfo = entries[0]

                yt_dur = yinfo.get("duration") or yt_dur  # keep for SoundCloud target
                if not search_q:  # raw YouTube link — build query from its metadata
                    yt_artist = yinfo.get("artist") or yinfo.get("uploader") or ""
                    yt_title = yinfo.get("track") or yinfo.get("title") or ""
                    search_q = f"{_clean_artist(yt_artist)} {_clean_title(yt_title)}".strip()

                track_id = yinfo["id"]
                # Cache hit with the same stem model → done immediately.
                meta_path = LIBRARY_DIR / track_id / "meta.json"
                if meta_path.exists():
                    cached = json.loads(meta_path.read_text(encoding="utf-8"))
                    if cached.get("model") == model:
                        _shutil_rmtree(tmp_dir)
                        _update(job_id, stage="done", percent=100, trackId=track_id)
                        return

                ydl_info = ydl.extract_info(yinfo["webpage_url"], download=True)
                source = "youtube"
        except ResolveError:
            raise
        except Exception as e:
            # Only fall back when it looks like an IP/bot block and we have a query.
            if not _looks_blocked(str(e)):
                raise
            if not search_q and info.provider == "youtube":
                search_q = _clean_title(_yt_oembed_query(info.yt_target))
            if not search_q:
                raise RuntimeError(
                    "YouTube blocked this download and there's no title to search "
                    "SoundCloud with. Try a Spotify/Apple link, or add cookies."
                )

        # --- Attempt B: SoundCloud fallback (cookie-free, not IP-blocked) ---
        # SoundCloud serves 30s previews for many official uploads, so search
        # several results and pick a full-length one closest to the real length.
        if ydl_info is None:
            _update(job_id, stage="download", percent=0)
            target_dur = info.duration or yt_dur  # prefer the real track length
            # ignoreerrors so a DRM/broken result among the 8 is skipped during
            # search instead of aborting the whole lookup.
            with yt_dlp.YoutubeDL(dict(base_opts, ignoreerrors=True)) as ydl:
                res = ydl.extract_info(f"scsearch8:{search_q}", download=False)
                cands = [e for e in (res.get("entries") or []) if e and e.get("duration")]
                if not cands:
                    raise RuntimeError(
                        "Couldn't get this track from YouTube (blocked) or find it "
                        "on SoundCloud. Try a different link or add YouTube cookies."
                    )

                import re as _re

                def _tok(s):
                    return set(_re.findall(r"[a-z0-9]+", (s or "").lower()))

                q_tokens = _tok(search_q)

                # Reject non-original uploads (covers, remixes, loops, previews)
                # so we never quietly serve a different rendition of the song.
                bad_version = _re.compile(
                    r"\b(cover|remix|slowed|reverb|nightcore|sped\s*up|karaoke|"
                    r"instrumental|mashup|tribute|acoustic|bootleg|8d|"
                    r"loop(ed)?|\d+\s*hours?)\b",
                    _re.I,
                )

                def relevance(e):
                    # How much of the query appears in the result's title+uploader.
                    if not q_tokens:
                        return 0.0
                    et = _tok(f"{e.get('uploader', '')} {e.get('title', '')}")
                    return len(q_tokens & et) / len(q_tokens)

                def score(e):
                    d = e["duration"]
                    preview_penalty = 0 if d >= 60 else 1000  # avoid 30s previews
                    rel = relevance(e)
                    # Bucket relevance so a good title match beats a closer duration —
                    # prevents grabbing an unrelated song or a cover/remix.
                    rel_penalty = 0 if rel >= 0.7 else 400 if rel >= 0.5 else 6000
                    # With no known length, target a typical song (~230s) so we
                    # don't grab 10-minute megamixes or bootlegs.
                    dur_metric = abs(d - (target_dur or 230))
                    return (preview_penalty, rel_penalty, dur_metric)

                # Keep confident, full-length, ORIGINAL candidates in ranked order.
                acceptable = [
                    c for c in sorted(cands, key=score)
                    if c["duration"] >= 45
                    and relevance(c) >= 0.5
                    and not bad_version.search(c.get("title", ""))
                ]
                if not acceptable:
                    raise RuntimeError(
                        "YouTube is blocked right now and SoundCloud didn't have a "
                        "confident match for this track. Try again in a moment "
                        "(YouTube often works on a retry), or add YouTube cookies."
                    )

                # Try each until one actually downloads — some SoundCloud uploads
                # are DRM-protected (Go+), geo-blocked, or deleted.
                last_err = None
                for cand in acceptable:
                    (tmp_dir / "source.wav").unlink(missing_ok=True)
                    try:
                        ydl_info = ydl.extract_info(cand["webpage_url"], download=True)
                        if (tmp_dir / "source.wav").exists():
                            source = "soundcloud"
                            break
                        ydl_info = None
                    except Exception as e:  # DRM / unavailable → next candidate
                        last_err = e
                        ydl_info = None
                if ydl_info is None:
                    raise RuntimeError(
                        "YouTube is blocked and the SoundCloud matches were "
                        "DRM-protected or unavailable. Try again (YouTube often works "
                        f"on a retry) or add YouTube cookies. [{last_err}]"
                    )

        wav_path = tmp_dir / "source.wav"
        if not wav_path.exists():
            raise RuntimeError("Audio download failed (no wav produced).")

        title = info.title or ydl_info.get("track") or ydl_info.get("title") or "Unknown"
        artist = (info.artist or ydl_info.get("artist") or ydl_info.get("uploader") or "")
        artist = artist.removesuffix(" - Topic").removesuffix("VEVO").strip()
        _process(job_id, wav_path, tmp_dir, model, {
            "id": ydl_info["id"],
            "title": title,
            "artist": artist,
            "duration": info.duration or ydl_info.get("duration"),
            "provider": info.provider,
            "source": source,
            "sourceTitle": ydl_info.get("title"),
            "sourceUrl": ydl_info.get("webpage_url"),
        }, artwork=info.artwork, fallback_artwork=ydl_info.get("thumbnail"))

    except ResolveError as e:
        _update(job_id, stage="error", error=str(e))
    except Exception as e:  # surface anything else to the UI
        _update(job_id, stage="error", error=f"{type(e).__name__}: {e}")


def _process(job_id: str, wav_path: Path, tmp_dir: Path, model: str,
             base_meta: dict, artwork: str | None = None,
             fallback_artwork: str | None = None):
    """Shared tail for link + upload jobs: cover → separate → chords →
    beats/sections → lyrics → meta.json. Raises on failure."""
    track_id = base_meta["id"]
    track_dir = LIBRARY_DIR / track_id
    title, artist = base_meta["title"], base_meta["artist"]
    duration = base_meta.get("duration")
    track_dir.mkdir(parents=True, exist_ok=True)
    cover_source = save_cover(track_dir, base_meta, artwork, fallback_artwork)

    # ---- 3. separate (the long one) ----------------------------------
    _update(job_id, stage="separate", percent=0)
    stems = separate(wav_path, track_dir / "stems", model,
                     lambda f: _update(job_id, percent=round(100 * f)))

    # ---- 4. chords ----------------------------------------------------
    _update(job_id, stage="chords", percent=0)
    chords = detect_chords(str(wav_path))
    (track_dir / "chords.json").write_text(json.dumps(chords), encoding="utf-8")

    # ---- 4b. beat grid + sections ---------------------------------------
    _update(job_id, stage="analyze", percent=0)
    try:
        ana = analyze(str(wav_path))
        (track_dir / "analysis.json").write_text(json.dumps(ana), encoding="utf-8")
    except Exception:
        pass  # optional — the player computes it on demand later

    # ---- 5. lyrics ----------------------------------------------------
    _update(job_id, stage="lyrics", percent=0)
    lyr = fetch_lyrics(artist, title, duration)
    (track_dir / "lyrics.json").write_text(json.dumps(lyr, ensure_ascii=False),
                                           encoding="utf-8")

    meta = {
        **base_meta,
        "model": model,
        "stems": stems,
        "key": chords.get("key"),
        "bpm": chords.get("bpm"),
        "hasCover": (track_dir / "cover.jpg").exists(),
        "coverSource": cover_source,
        "coverVersion": int(time.time()),
        "created": time.time(),
    }
    meta_path = track_dir / "meta.json"
    meta_path.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")

    _shutil_rmtree(tmp_dir)
    _commit_volume()  # persist stems + metadata to the Modal volume
    _update(job_id, stage="done", percent=100, trackId=track_id)


# ---- uploads ----------------------------------------------------------------
def start_upload_job(src_path: Path, filename: str, model: str) -> str:
    """Process a local audio/video file the user uploaded (already saved to
    src_path inside its own _tmp_ dir)."""
    job_id = uuid.uuid4().hex[:12]
    with _jobs_lock:
        jobs[job_id] = {"stage": "upload", "percent": 0, "error": None,
                        "trackId": None, "created": time.time()}
    threading.Thread(target=_run_upload, args=(job_id, src_path, filename, model),
                     daemon=True).start()
    return job_id


def _run_upload(job_id: str, src_path: Path, filename: str, model: str):
    import hashlib
    import re
    import subprocess
    from .paths import FFMPEG_EXE

    tmp_dir = src_path.parent
    try:
        h = hashlib.sha1()
        with open(src_path, "rb") as f:
            for chunk in iter(lambda: f.read(1 << 20), b""):
                h.update(chunk)
        track_id = "up_" + h.hexdigest()[:11]

        meta_path = LIBRARY_DIR / track_id / "meta.json"
        if meta_path.exists():
            cached = json.loads(meta_path.read_text(encoding="utf-8"))
            if cached.get("model") == model:
                _shutil_rmtree(tmp_dir)
                _update(job_id, stage="done", percent=100, trackId=track_id)
                return

        wav_path = tmp_dir / "source.wav"
        r = subprocess.run([FFMPEG_EXE, "-y", "-loglevel", "error", "-i", str(src_path),
                            "-vn", "-ar", "44100", "-ac", "2", str(wav_path)],
                           capture_output=True, text=True)
        if r.returncode != 0 or not wav_path.exists():
            raise RuntimeError("Couldn't read that file as audio. "
                               f"{(r.stderr or '').strip()[-200:]}")
        probe = subprocess.run([FFMPEG_EXE, "-i", str(wav_path)],
                               capture_output=True, text=True).stderr
        m = re.search(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", probe)
        duration = (int(m[1]) * 3600 + int(m[2]) * 60 + float(m[3])) if m else None

        # "Artist - Title.mp3" → artist/title; otherwise the whole name is the title.
        stem = Path(filename).stem.replace("_", " ").strip()
        parts = re.split(r"\s+[-–—]\s+", stem, maxsplit=1)
        artist, title = (parts[0], parts[1]) if len(parts) == 2 else ("", stem)

        _process(job_id, wav_path, tmp_dir, model, {
            "id": track_id,
            "title": title or "Untitled",
            "artist": artist,
            "duration": round(duration) if duration else None,
            "provider": "upload",
            "source": "upload",
            "sourceTitle": filename,
            "sourceUrl": None,
        })
    except Exception as e:
        _shutil_rmtree(tmp_dir)
        _update(job_id, stage="error", error=f"{type(e).__name__}: {e}")


def save_cover(track_dir: Path, meta: dict, artwork: str | None = None,
               fallback: str | None = None) -> str | None:
    """Write cover.jpg. Order: the link's own art (Spotify/Apple) → album art
    looked up on Apple Music/Deezer → the YouTube thumbnail. Returns the
    source used."""
    from .artwork import find_cover, upgrade_spotify_thumb

    tries: list[tuple[str, str]] = []
    if artwork and meta.get("provider") in ("spotify", "apple"):
        tries.append((meta["provider"], upgrade_spotify_thumb(artwork)))
    found = find_cover(meta.get("artist") or "", meta.get("title") or "", meta.get("duration"))
    if found:
        tries.append((found["source"], found["url"]))
    for url in (artwork, fallback):
        if url:
            tries.append(("youtube", url))

    for source, url in tries:
        try:
            img = httpx.get(url, timeout=15, follow_redirects=True)
            if img.status_code == 200 and len(img.content) > 2000:
                (track_dir / "cover.jpg").write_bytes(img.content)
                return source
        except httpx.HTTPError:
            continue
    return None


def _shutil_rmtree(p: Path):
    import shutil
    shutil.rmtree(p, ignore_errors=True)
