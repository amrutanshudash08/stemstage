"""Proper album / single artwork instead of YouTube video thumbnails.

YouTube thumbnails are 16:9 video frames (often with channel branding) that
look generic once cropped square. We look the song up in Apple's iTunes
Search API (free, no key, 1000px+ covers) and fall back to Deezer. Spotify's
search API needs developer credentials, so Spotify links keep their own
cover (upgraded from the 300px oEmbed size to 640px).
"""
import re

import httpx

from .lyrics import _clean_artist, _clean_title

UA = {"User-Agent": "StemStage/0.1 (personal practice tool)"}
_VERSION_WORDS = re.compile(
    r"\b(live|remix|mix|acoustic|instrumental|karaoke|cover|sped|slowed|demo|"
    r"version|edit)\b", re.I)


def _tokens(s: str) -> set[str]:
    return set(re.findall(r"[a-z0-9]+", (s or "").lower()))


def _core(title: str) -> str:
    """Title without any (...) / [...] part: 'Iris (Live)' → 'Iris'."""
    return re.sub(r"[\(\[][^\)\]]*[\)\]]", "", title or "").strip()


def _sim(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


_STOP = {"the", "and", "feat", "ft", "with", "x", "of", "a", "from", "in", "on", "live",
         "official", "video", "music", "single", "ep", "version", "remaster", "remastered"}
_COMPILATION = re.compile(r"greatest hits|best of|hits of|top \d+|now that|essentials", re.I)


def _score(cand_title: str, cand_artist: str, cand_dur: float | None, cand_album: str,
           want_title: str, want_artist: str, raw: str, want_dur: float | None) -> float:
    t = _sim(_tokens(_core(cand_title)), _tokens(_core(want_title)))
    if t < 0.6:
        return -1.0  # different song
    score = t * 3
    # Artist: compare with the cleaned artist AND the raw source title
    # (YouTube uploads by labels like "T-Series" name the singers in the title).
    known = _tokens(want_artist) | _tokens(raw)
    ca = _tokens(cand_artist) - _STOP
    if ca and ca & known:
        score += 2
    if ca - known:  # a collaborator the source never mentions (remix/feature)
        score -= 1.5
    # Version words must agree: live ↔ live, no remix for an original, …
    want_v = set(w.lower() for w in _VERSION_WORDS.findall(raw))
    cand_v = set(w.lower() for w in _VERSION_WORDS.findall(cand_title))
    score += 1.5 if want_v and want_v & cand_v else 0
    score -= 1.5 * len(cand_v - want_v)
    # Album named in the source ("Live in Buffalo …") → that edition.
    score += 0.5 * min(4, len((_tokens(cand_album) - _STOP) & (_tokens(raw) - _STOP)))
    if _COMPILATION.search(cand_album):
        score -= 0.5
    # Video lengths include intros/outros, so duration is only a light hint.
    if want_dur and cand_dur:
        score -= min(abs(cand_dur - want_dur) / 40, 0.75)
    return score


def _itunes(term: str, country: str) -> list[dict]:
    try:
        r = httpx.get("https://itunes.apple.com/search",
                      params={"term": term, "entity": "song", "limit": 10, "country": country},
                      headers=UA, timeout=12)
        if r.status_code != 200:
            return []
    except httpx.HTTPError:
        return []
    out = []
    for x in r.json().get("results", []):
        art = x.get("artworkUrl100") or ""
        if not art:
            continue
        out.append({
            "title": x.get("trackName", ""),
            "artist": x.get("artistName", ""),
            "album": x.get("collectionName", ""),
            "duration": (x.get("trackTimeMillis") or 0) / 1000 or None,
            "url": re.sub(r"/\d+x\d+bb\.", "/1200x1200bb.", art),
            "source": "apple",
        })
    return out


def _deezer(term: str) -> list[dict]:
    try:
        r = httpx.get("https://api.deezer.com/search", params={"q": term, "limit": 10},
                      headers=UA, timeout=12)
        if r.status_code != 200:
            return []
        data = r.json().get("data", [])
    except (httpx.HTTPError, ValueError):
        return []
    return [{
        "title": x.get("title", ""),
        "artist": (x.get("artist") or {}).get("name", ""),
        "album": (x.get("album") or {}).get("title", ""),
        "duration": x.get("duration"),
        "url": (x.get("album") or {}).get("cover_xl"),
        "source": "deezer",
    } for x in data if (x.get("album") or {}).get("cover_xl")]


def find_cover(artist: str, title: str, duration: float | None = None) -> dict | None:
    """Best-matching cover for a song → {url, source, album} or None."""
    raw = f"{artist} {title}"
    want_title = _clean_title(title)
    want_artist = _clean_artist(artist)
    # "Artist - Song" YouTube titles: split so the song part is compared.
    parts = re.split(r"\s+[-–—]\s+", want_title, maxsplit=1)
    if len(parts) == 2:
        want_artist, want_title = want_artist or parts[0], parts[1]
    want_title = re.sub(r"\b(song|lyrics?)\b", "", want_title, flags=re.I).strip()

    terms = [f"{want_artist} {_core(want_title)}".strip(), _core(want_title)]
    best, best_score = None, 0.5
    for term in dict.fromkeys(t for t in terms if t):
        cands = _itunes(term, "in") + _itunes(term, "us")
        if not cands:
            cands = _deezer(term)
        for c in cands:
            s = _score(c["title"], c["artist"], c["duration"], c["album"],
                       want_title, want_artist, raw, duration)
            if s > best_score:
                best, best_score = c, s
        if best and best_score >= 4:
            break
    if not best:
        return None
    return {"url": best["url"], "source": best["source"], "album": best["album"]}


def upgrade_spotify_thumb(url: str | None) -> str | None:
    """oEmbed gives the 300px image (…1e02…); the 640px one is …b273…"""
    if url and "i.scdn.co/image/" in url:
        return url.replace("ab67616d00001e02", "ab67616d0000b273")
    return url
