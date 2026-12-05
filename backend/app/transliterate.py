"""Romanize lyrics — transliterate any non-Latin script into readable Latin
(Hinglish for Hindi, romaji for Japanese, etc.).

Unlike translation, this keeps the exact words and only changes the script, so
you can still read/sing the original lyric. Fully offline (no API), so it never
alters wording and has no rate limits.
"""
from unidecode import unidecode


def romanize_lines(texts: list[str]) -> tuple[list[str], bool]:
    """Return (romanized_lines, changed). `changed` is False when the input was
    already Latin/ASCII (e.g. an English song), so callers can skip the toggle."""
    out: list[str] = []
    changed = False
    for t in texts:
        src = t or ""
        rom = unidecode(src)
        rom = " ".join(rom.split()) if rom.strip() else rom  # tidy stray spacing
        if rom != src:
            changed = True
        out.append(rom)
    return out, changed
