"use client";

import { useEffect, useRef, useState } from "react";
import { ClickSettings } from "@/hooks/useStemPlayer";
import { CLICK_SOUNDS } from "@/lib/clickSounds";

/** ▾ next to the Click button: pick the metronome sound, volume, accent. */
export default function ClickMenu({
  settings,
  onChange,
  onPreview,
}: {
  settings: ClickSettings;
  onChange: (patch: Partial<ClickSettings>) => void;
  onPreview: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  const vol = Math.round(settings.volume * 100);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className={`pill ${open ? "on" : ""} !py-1 !px-2 !text-[11px]`}
        aria-label="Click sound settings"
        title="Click sound, volume and accent"
      >
        ▾
      </button>
      {open && (
        <div
          className="absolute left-0 top-full mt-2 z-40 w-64 rounded-xl p-3 text-xs"
          style={{ background: "#181818", border: "1px solid var(--border)", boxShadow: "0 18px 40px rgba(0,0,0,0.6)" }}
        >
          <div className="font-semibold text-[13px] px-1 mb-2">Click sound</div>
          <div className="flex flex-col gap-0.5 mb-3" role="radiogroup" aria-label="Click sound">
            {CLICK_SOUNDS.map((s) => {
              const on = settings.sound === s.id;
              return (
                <button
                  key={s.id}
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    onChange({ sound: s.id });
                    setTimeout(onPreview, 30); // hear it right away
                  }}
                  className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left cursor-pointer border-0"
                  style={{ background: on ? "rgba(30,215,96,0.12)" : "transparent", color: "inherit" }}
                >
                  <span className="w-3.5 h-3.5 rounded-full shrink-0 flex items-center justify-center"
                    style={{ border: `1.5px solid ${on ? "var(--accent-2)" : "rgba(255,255,255,0.3)"}` }}>
                    {on && <span className="w-1.5 h-1.5 rounded-full" style={{ background: "var(--accent-2)" }} />}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold" style={{ color: on ? "var(--accent-2)" : "#fff" }}>{s.label}</span>
                    <span className="block text-[10px]" style={{ color: "var(--text-3)" }}>{s.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 px-1 mb-3">
            <span className="w-12" style={{ color: "var(--text-2)" }}>Volume</span>
            <input
              type="range"
              min={0}
              max={100}
              value={vol}
              onChange={(e) => onChange({ volume: Number(e.target.value) / 100 })}
              onPointerUp={onPreview}
              className="fader flex-1"
              style={{ ["--fill" as string]: `${vol}%` }}
              aria-label="Click volume"
            />
            <span className="w-8 text-right tabular-nums" style={{ color: "var(--text-3)" }}>{vol}</span>
          </div>

          <label className="flex items-center justify-between px-1 mb-3 cursor-pointer">
            <span style={{ color: "var(--text-2)" }}>Accent beat 1</span>
            <input
              type="checkbox"
              checked={settings.accent}
              onChange={(e) => onChange({ accent: e.target.checked })}
              className="accent-[var(--accent-2)] w-4 h-4 cursor-pointer"
            />
          </label>

          <button onClick={onPreview} className="btn-ghost w-full py-1.5 text-[11px] cursor-pointer">
            ▶ Preview one bar
          </button>
        </div>
      )}
    </div>
  );
}
