"""Synced lyrics via LRCLIB (free, no API key).

YouTube metadata is messy — titles carry "(Official Video)", "(4K Remaster)",
"feat. X", and are often "Artist - Song" with the channel name as the artist.
So we clean the title, generate several candidate (artist, track) queries, and
rank LRCLIB search results by duration proximity rather than demanding LRCLIB's
strict exact-match (which needs duration within ±2s and 404s on most YT rips).
"""
import re

import httpx

UA = {"User-Agent": "StemStage/0.1 (personal practice tool)"}
LRC_LINE = re.compile(r"\[(\d+):(\d+(?:\.\d+)?)\]")

# Bracketed groups: (...) [...] {...}
_BRACKETS = re.compile(r"[\(\[\{][^\)\]\}]*[\)\]\}]")
# Words that mark a bracket group (or trailing tag) as noise, not part of a title.
_JUNK = re.compile(
    r"(official|music\s*video|lyric|lyrics|audio|visuali[sz]er|remaster|"
    r"explicit|clean|\bhd\b|\bhq\b|\b4k\b|\b8k\b|\bmv\b|full\s*(?:song|version)|"
    r"color\s*coded|sub|subtitulad|legendad|tradu|"
    r"\blive\b|acoustic|unplugged|session|concert|\btour\b|cover|demo|reprise)",
    re.I,
)
_FEAT = re.compile(r"\s*[\(\[]?\b(?:feat|ft|featuring|with)\b\.?\s.*$", re.I)
_ARTIST_JUNK = re.compile(r"\s*(?:-\s*topic|vevo|official|music|records|tv)\s*$", re.I)


def _strip_brackets(s: str) -> str:
    """Drop bracket groups that contain junk words; keep genuine ones."""
    return _BRACKETS.sub(lambda m: "" if _JUNK.search(m.group(0)) else m.group(0), s)


def _clean_title(title: str) -> str:
    t = (title or "").split("|")[0]            # drop "| Movie | Label | …" credits
    t = _strip_brackets(t)
    t = _FEAT.sub("", t)                        # strip "feat. ..." tail
    t = re.sub(r"\b(?:full\s+)?(?:video|song|audio|mv)\b\s*$", "", t, flags=re.I)
    t = re.sub(r"\s{2,}", " ", t)
    return t.strip(" -–—|·").strip()


def _clean_artist(artist: str) -> str:
    a = _ARTIST_JUNK.sub("", (artist or "").strip())
    a = _FEAT.sub("", a)
    return a.strip()


def _split_artist_title(s: str) -> tuple[str, str] | None:
    """'Artist - Song' → ('Artist', 'Song'). Uses the first hyphen/dash sep."""
    parts = re.split(r"\s+[-–—]\s+", s, maxsplit=1)
    if len(parts) == 2 and parts[0].strip() and parts[1].strip():
        return parts[0].strip(), parts[1].strip()
    return None


def _candidates(artist: str, title: str) -> list[tuple[str, str]]:
    """Ordered, de-duplicated (artist, track) query candidates."""
    artist_c = _clean_artist(artist)
    title_c = _clean_title(title)

    cands: list[tuple[str, str]] = []
    split = _split_artist_title(title_c)
    if split:
        left, right = split                    # left looks like an artist
        if artist_c:
            cands.append((artist_c, right))    # known artist + song half
        cands.append((left, right))            # title's own "Artist - Song"
        cands.append((right, left))            # occasionally reversed
    if artist_c:
        cands.append((artist_c, title_c))
    cands.append(("", title_c))                # freeform, artist unknown

    seen: set[tuple[str, str]] = set()
    out = []
    for a, t in cands:
        key = (a.lower(), t.lower())
        if t and key not in seen:
            seen.add(key)
            out.append((a, t))
    return out


def _parse_lrc(lrc: str) -> list[dict]:
    lines = []
    for raw in lrc.splitlines():
        stamps = LRC_LINE.findall(raw)
        if not stamps:
            continue
        text = LRC_LINE.sub("", raw).strip()
        for mm, ss in stamps:
            lines.append({"t": round(int(mm) * 60 + float(ss), 2), "text": text})
    lines.sort(key=lambda l: l["t"])
    return lines


def _pick(record: dict | None) -> dict | None:
    if not record:
        return None
    synced = record.get("syncedLyrics")
    if synced:
        parsed = _parse_lrc(synced)
        if parsed:
            return {"synced": True, "lines": parsed}
    plain = record.get("plainLyrics")
    if plain:
        return {"synced": False, "plain": plain.strip()}
    return None


def _lyrics_fit(lines: list[dict] | None, duration: float | None) -> bool:
    """Synced lyrics are trustworthy for scrolling unless their timestamps run
    clearly *past* the end of the audio — i.e. they belong to a longer edit and
    the final lines would never highlight. (An official video that's merely
    shorter in the outro than the album cut still syncs fine, so we don't flag
    it.)"""
    if not duration or not lines:
        return True
    last = max((l["t"] for l in lines if l.get("text", "").strip()), default=0.0)
    return last <= duration + 8


def _best_hit(hits: list[dict], duration: float | None) -> dict | None:
    """Choose the best lyrics among search hits and flag whether synced timing
    is trustworthy (`aligned`). Prefers the closest-duration synced match, then
    plain lyrics. Never hard-rejects, so live/extended versions still return
    words — just marked `aligned: False` so the UI shows a static sheet.
    """
    synced, plain = [], []
    for h in hits:
        d = h.get("duration") or 0
        diff = abs(d - duration) if (duration and d) else None
        (synced if h.get("syncedLyrics") else plain if h.get("plainLyrics") else []).append(
            (diff, h)
        )

    def keyfn(x):
        return (x[0] is None, x[0] if x[0] is not None else 0)

    synced.sort(key=keyfn)
    plain.sort(key=keyfn)

    if synced:
        diff, h = synced[0]
        res = _pick(h)
        if res and res.get("synced"):
            res["aligned"] = _lyrics_fit(res.get("lines"), duration)
            return res
    if plain:
        res = _pick(plain[0][1])
        if res:
            return res
    for _, h in synced:                        # synced whose parse failed above
        res = _pick(h)
        if res:
            res.setdefault("aligned", True)
            return res
    return None


def fetch_lyrics(artist: str, title: str, duration: float | None) -> dict:
    """Returns {"synced": bool, ...} or {"synced": None} when nothing is found."""
    fallback: dict | None = None
    try:
        with httpx.Client(headers=UA, timeout=15, follow_redirects=True) as client:
            for a, t in _candidates(artist, title):
                params = {"track_name": t}
                if a:
                    params["artist_name"] = a
                try:
                    r = client.get("https://lrclib.net/api/search", params=params)
                except httpx.HTTPError:
                    continue
                if r.status_code != 200:
                    continue
                result = _best_hit(r.json() or [], duration)
                if result and result.get("synced"):
                    return result                # synced hit — best case, stop
                if result and fallback is None:
                    fallback = result            # remember a plain-lyrics hit

            # Last resort: single freeform query joining artist + cleaned title.
            q = f"{_clean_artist(artist)} {_clean_title(title)}".strip()
            if q:
                r = client.get("https://lrclib.net/api/search", params={"q": q})
                if r.status_code == 200:
                    result = _best_hit(r.json() or [], duration)
                    if result and result.get("synced"):
                        return result
                    fallback = fallback or result
    except (httpx.HTTPError, ValueError):
        pass

    return fallback or {"synced": None}
