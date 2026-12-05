"""Resolve a pasted YouTube / Spotify / Apple Music link into a yt-dlp target.

Spotify and Apple Music tracks are DRM'd, so we resolve their metadata via
public endpoints (no auth) and search YouTube for the matching audio.
"""
import re
from dataclasses import dataclass, field
from urllib.parse import urlparse, parse_qs

import httpx

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) StemStage/0.1"}


@dataclass
class Resolved:
    provider: str                 # youtube | spotify | apple
    yt_target: str                # direct URL or "ytsearch1:..." query
    title: str | None = None      # known metadata (Spotify/Apple only)
    artist: str | None = None
    duration: float | None = None
    artwork: str | None = None
    extra: dict = field(default_factory=dict)


class ResolveError(Exception):
    pass


def resolve(url: str) -> Resolved:
    url = url.strip()
    if not re.match(r"^https?://", url):
        url = "https://" + url
    host = urlparse(url).netloc.lower()

    if any(h in host for h in ("youtube.com", "youtu.be")):
        return Resolved(provider="youtube", yt_target=url)
    if "open.spotify.com" in host:
        return _resolve_spotify(url)
    if "music.apple.com" in host:
        return _resolve_apple(url)
    raise ResolveError(
        "Unsupported link. Paste a YouTube, Spotify track, or Apple Music song URL."
    )


def _search_target(artist: str, title: str) -> str:
    return f'ytsearch1:{artist} - {title} audio'


def _resolve_spotify(url: str) -> Resolved:
    path = urlparse(url).path
    if "/track/" not in path:
        raise ResolveError("Only Spotify *track* links are supported (open.spotify.com/track/...).")

    title = artist = artwork = None

    # oEmbed gives the track title + thumbnail without auth.
    try:
        r = httpx.get("https://open.spotify.com/oembed", params={"url": url},
                      headers=UA, timeout=15)
        if r.status_code == 200:
            data = r.json()
            title = data.get("title") or None
            artwork = data.get("thumbnail_url") or None
    except httpx.HTTPError:
        pass

    # Page <title> is "<Track> - song and lyrics by <Artist> | Spotify" — grab the artist.
    try:
        r = httpx.get(url, headers=UA, timeout=15, follow_redirects=True)
        m = re.search(r"<title>(.*?)</title>", r.text, re.S)
        if m:
            page_title = m.group(1).strip()
            tm = re.match(r"(.+?) [-–] song (?:and lyrics )?by (.+?) \| Spotify", page_title)
            if tm:
                title = title or tm.group(1).strip()
                artist = tm.group(2).strip()
    except httpx.HTTPError:
        pass

    if not title:
        raise ResolveError("Couldn't read track info from Spotify. Is the link a public track?")

    query = _search_target(artist, title) if artist else f"ytsearch1:{title} audio"
    return Resolved(provider="spotify", yt_target=query,
                    title=title, artist=artist, artwork=artwork)


def _resolve_apple(url: str) -> Resolved:
    parsed = urlparse(url)
    qs = parse_qs(parsed.query)
    track_id = None
    if "i" in qs:                                   # album link with ?i=<trackId>
        track_id = qs["i"][0]
    else:                                           # /song/<slug>/<id>
        m = re.search(r"/song/[^/]+/(\d+)", parsed.path)
        if m:
            track_id = m.group(1)
    if not track_id:
        raise ResolveError(
            "Couldn't find a song id in that Apple Music link. "
            "Use a song link or an album link with '?i=' in it."
        )

    # Country code helps lookup find regional catalog entries.
    cc_match = re.match(r"^/([a-z]{2})/", parsed.path)
    country = cc_match.group(1) if cc_match else "us"

    r = httpx.get("https://itunes.apple.com/lookup",
                  params={"id": track_id, "country": country},
                  headers=UA, timeout=15)
    results = r.json().get("results", []) if r.status_code == 200 else []
    if not results:
        raise ResolveError("Apple Music lookup failed for that song.")

    t = results[0]
    title = t.get("trackName")
    artist = t.get("artistName")
    duration = (t.get("trackTimeMillis") or 0) / 1000 or None
    artwork = (t.get("artworkUrl100") or "").replace("100x100", "1200x1200") or None
    if not title or not artist:
        raise ResolveError("Apple Music lookup returned incomplete data.")

    return Resolved(provider="apple", yt_target=_search_target(artist, title),
                    title=title, artist=artist, duration=duration, artwork=artwork)
