/** Chord / key transposition helpers. */

const SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

const NOTE_INDEX: Record<string, number> = {};
SHARP.forEach((n, i) => (NOTE_INDEX[n] = i));
FLAT.forEach((n, i) => (NOTE_INDEX[n] = i));

// Keys conventionally spelled with flats
const FLAT_KEYS = new Set(["F", "Bb", "Eb", "Ab", "Db", "Gb", "Dm", "Gm", "Cm", "Fm", "Bbm", "Ebm"]);

function spell(idx: number, preferFlat: boolean): string {
  return (preferFlat ? FLAT : SHARP)[((idx % 12) + 12) % 12];
}

/** Transpose a chord label like "C", "F#m", "Bb" by n semitones. "N" passes through. */
export function transposeChord(label: string, n: number): string {
  if (!label || label === "N") return label;
  const m = label.match(/^([A-G][#b]?)(.*)$/);
  if (!m) return label;
  const [, root, suffix] = m;
  const idx = NOTE_INDEX[root];
  if (idx === undefined) return label;
  const newIdx = idx + n;
  // Prefer flats if the resulting root would be spelled nicer that way in common practice.
  const sharpName = spell(newIdx, false);
  const preferFlat = FLAT_KEYS.has(sharpName + (suffix.startsWith("m") ? "m" : ""));
  return spell(newIdx, preferFlat) + suffix;
}

/** Transpose a key string like "G major" / "E minor". */
export function transposeKey(key: string, n: number): string {
  const m = key.match(/^([A-G][#b]?)\s+(major|minor)$/i);
  if (!m) return key;
  const idx = NOTE_INDEX[m[1]];
  if (idx === undefined) return key;
  const minor = m[2].toLowerCase() === "minor";
  const sharpName = spell(idx + n, false);
  const preferFlat = FLAT_KEYS.has(sharpName + (minor ? "m" : ""));
  return `${spell(idx + n, preferFlat)} ${m[2].toLowerCase()}`;
}

export function formatTime(s: number): string {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

export const STEM_META: Record<string, { label: string; icon: string; color: string }> = {
  vocals: { label: "Vocals", icon: "🎤", color: "#8b5cf6" },
  drums: { label: "Drums", icon: "🥁", color: "#f59e0b" },
  bass: { label: "Bass", icon: "🎸", color: "#ef4444" },
  guitar: { label: "Guitar", icon: "🎸", color: "#22d3ee" },
  piano: { label: "Piano", icon: "🎹", color: "#a78bfa" },
  other: { label: "Other", icon: "🎼", color: "#10b981" },
};

export const STEM_ORDER = ["vocals", "guitar", "piano", "bass", "drums", "other"];

// ---- capo / keyboard-transpose shapes ----------------------------------------
/** How the player wants chords shown:
 *  - capo: guitar capo on fret n → play shapes n semitones below what sounds
 *  - keys: keyboard transpose button at +n → play shapes n below what sounds */
export interface ShapeMode {
  kind: "none" | "capo" | "keys";
  amount: number; // capo 0..11, keys −6..+6
}

/** Semitones to add to an original chord to get the shape you play. */
export function shapeShift(transpose: number, mode: ShapeMode): number {
  return transpose - (mode.kind === "none" ? 0 : mode.amount);
}

// Shapes beginners can play without barring.
const OPEN_SHAPES = new Set(["C", "D", "E", "G", "A", "Am", "Dm", "Em"]);

/** Capo (0–7) that turns the most chord-time into open shapes. */
export function suggestCapo(
  chords: { start: number; end: number; chord: string }[],
  transpose: number
): { capo: number; openShare: number } {
  let best = { capo: 0, openShare: -1 };
  const total = chords.reduce((a, c) => a + (c.chord === "N" ? 0 : c.end - c.start), 0) || 1;
  for (let capo = 0; capo <= 7; capo++) {
    let open = 0;
    for (const c of chords) {
      if (c.chord === "N") continue;
      if (OPEN_SHAPES.has(transposeChord(c.chord, transpose - capo))) open += c.end - c.start;
    }
    const share = open / total;
    if (share > best.openShare + 0.02) best = { capo, openShare: share };
  }
  return best;
}
