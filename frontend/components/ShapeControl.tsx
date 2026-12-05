"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChordSegment } from "@/lib/api";
import { ShapeMode, suggestCapo } from "@/lib/music";

/**
 * "Play with…" popover: guitar capo or keyboard transpose. Chords on screen
 * then show the shapes to play, while the audio stays as it is.
 */
export default function ShapeControl({
  mode,
  onChange,
  chords,
  transpose,
}: {
  mode: ShapeMode;
  onChange: (m: ShapeMode) => void;
  chords: ChordSegment[];
  transpose: number;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const suggestion = useMemo(() => suggestCapo(chords, transpose), [chords, transpose]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  const label =
    mode.kind === "capo" && mode.amount
      ? `Capo ${mode.amount}`
      : mode.kind === "keys" && mode.amount
        ? `Keys ${mode.amount > 0 ? "+" : ""}${mode.amount}`
        : "Capo / Keys";
  const active = mode.kind !== "none" && mode.amount !== 0;
  const kind = mode.kind === "none" ? "capo" : mode.kind;
  const min = kind === "capo" ? 0 : -6;
  const max = kind === "capo" ? 11 : 6;
  const set = (k: "capo" | "keys", amount: number) =>
    onChange({ kind: k, amount: Math.max(k === "capo" ? 0 : -6, Math.min(k === "capo" ? 11 : 6, amount)) });

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className={`pill ${active ? "on" : ""} !py-1 !px-3 !text-[11px]`}
        title="Show the chord shapes to play with a capo or a transposing keyboard"
      >
        🎸 {label}
      </button>
      {open && (
        <div
          className="absolute right-0 top-full mt-2 z-40 w-72 rounded-xl p-4 text-xs"
          style={{ background: "#181818", border: "1px solid var(--border)", boxShadow: "0 18px 40px rgba(0,0,0,0.6)" }}
        >
          <div className="font-semibold text-[13px] mb-1">Play with…</div>
          <p className="mb-3 leading-relaxed" style={{ color: "var(--text-3)" }}>
            The chords switch to the shapes you should play. The audio doesn&apos;t change.
          </p>

          <div className="flex gap-1.5 mb-3">
            <button className={`pill flex-1 !py-1.5 !text-[11px] ${kind === "capo" ? "on" : ""}`}
              onClick={() => set("capo", mode.kind === "capo" ? mode.amount : 0)}>
              Guitar capo
            </button>
            <button className={`pill flex-1 !py-1.5 !text-[11px] ${kind === "keys" ? "on" : ""}`}
              onClick={() => set("keys", mode.kind === "keys" ? mode.amount : 0)}>
              Keyboard transpose
            </button>
          </div>

          <div className="flex items-center justify-between rounded-lg px-3 py-2 mb-3" style={{ background: "rgba(255,255,255,0.05)" }}>
            <span style={{ color: "var(--text-2)" }}>{kind === "capo" ? "Capo on fret" : "Transpose button"}</span>
            <div className="flex items-center gap-1">
              <button className="tbtn w-6 h-6 text-sm" aria-label="Lower"
                disabled={(mode.kind === kind ? mode.amount : 0) <= min}
                onClick={() => set(kind, (mode.kind === kind ? mode.amount : 0) - 1)}>−</button>
              <span className="w-8 text-center font-bold tabular-nums text-[13px]">
                {kind === "keys" && mode.amount > 0 ? "+" : ""}{mode.kind === kind ? mode.amount : 0}
              </span>
              <button className="tbtn w-6 h-6 text-sm" aria-label="Higher"
                disabled={(mode.kind === kind ? mode.amount : 0) >= max}
                onClick={() => set(kind, (mode.kind === kind ? mode.amount : 0) + 1)}>+</button>
            </div>
          </div>

          {kind === "capo" && chords.length > 0 && (
            <button
              className="w-full text-left rounded-lg px-3 py-2 mb-2 cursor-pointer"
              style={{ background: "rgba(30,215,96,0.1)", color: "var(--accent-2)", border: "none" }}
              onClick={() => set("capo", suggestion.capo)}
            >
              ✦ Easiest: {suggestion.capo ? `capo ${suggestion.capo}` : "no capo"}
              <span style={{ color: "var(--text-3)" }}> · {Math.round(suggestion.openShare * 100)}% open shapes</span>
            </button>
          )}
          {kind === "keys" && (
            <p className="mb-2 leading-relaxed" style={{ color: "var(--text-3)" }}>
              Set this to match your keyboard&apos;s transpose. E.g. transpose +2 → play C, hear D.
            </p>
          )}

          {active && (
            <button className="btn-ghost w-full py-1.5 text-[11px] cursor-pointer"
              onClick={() => onChange({ kind: "none", amount: 0 })}>
              Reset to concert pitch
            </button>
          )}
        </div>
      )}
    </div>
  );
}
