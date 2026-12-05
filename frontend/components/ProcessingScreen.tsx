"use client";

import { useEffect, useRef } from "react";
import { JobStatus } from "@/lib/api";
import { STEM_META } from "@/lib/music";
import StemIcon from "./StemIcon";

const LINK_STAGES: { id: string; label: string; hint: string; weight: number }[] = [
  { id: "resolve", label: "Link", hint: "Reading track info", weight: 3 },
  { id: "download", label: "Audio", hint: "Fetching the best-quality source", weight: 10 },
  { id: "separate", label: "Stems", hint: "Demucs is pulling the band apart", weight: 62 },
  { id: "chords", label: "Chords", hint: "Reading the harmony", weight: 8 },
  { id: "analyze", label: "Song map", hint: "Finding beats and sections", weight: 9 },
  { id: "lyrics", label: "Lyrics", hint: "Syncing the words", weight: 8 },
];
const UPLOAD_STAGES = [
  { id: "upload", label: "File", hint: "Decoding your audio", weight: 5 },
  ...LINK_STAGES.slice(2),
];

const STEMS_6 = ["vocals", "guitar", "piano", "bass", "drums", "other"];
const STEMS_4 = ["vocals", "bass", "drums", "other"];

// ── deterministic "audio" so each lane has a believable shape ──────────────
const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const smooth = (k: number, scale: number, seed: number) => {
  const a = Math.floor(k / scale), f = k / scale - a;
  const t = f * f * (3 - 2 * f);
  return hash(a + seed) * (1 - t) + hash(a + 1 + seed) * t;
};
function level(stem: string, k: number, seed: number): number {
  const n = hash(k * 1.7 + seed);
  switch (stem) {
    case "drums": // hits on the beat, ghost notes between
      return k % 8 === 0 ? 0.95 : k % 4 === 0 ? 0.7 : 0.15 + n * 0.25;
    case "bass": // steady, slow movement
      return 0.35 + smooth(k, 16, seed) * 0.35 + n * 0.08;
    case "vocals": { // phrases with breaths between
      const phrase = smooth(k, 24, seed + 9) > 0.42 ? 1 : 0.05;
      return phrase * (0.3 + smooth(k, 5, seed) * 0.6) + n * 0.06;
    }
    case "mix": // everything at once: busy, with a beat underneath
      return 0.25 + smooth(k, 7, seed) * 0.35 + (k % 8 === 0 ? 0.25 : 0) + n * 0.15;
    default:
      return 0.2 + smooth(k, 10, seed) * 0.55 + n * 0.12;
  }
}

/** One animated lane, drawn like the player's waveform lanes. `reveal`
 *  (0..1) is how much of the lane has been "separated" so far. */
function Lane({ stem, color, reveal, live, seed }: {
  stem: string; color: string; reveal: number; live: boolean; seed: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const revealRef = useRef(reveal);
  useEffect(() => {
    revealRef.current = reveal;
  }, [reveal]);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    let raf = 0;
    const draw = (now: number) => {
      const dpr = window.devicePixelRatio || 1;
      const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
      if (cv.width !== W) cv.width = W;
      if (cv.height !== H) cv.height = H;
      const g = cv.getContext("2d")!;
      g.clearRect(0, 0, W, H);
      const barPx = Math.max(1, Math.round(2 * dpr));
      const step = barPx + Math.max(1, Math.round(dpr));
      const mid = Math.round(H / 2);
      const maxAmp = H / 2 - Math.round(2 * dpr);
      const cols = Math.ceil(W / step);
      // scroll by whole bars so nothing shimmers
      const scroll = live ? Math.floor(now / 90) : 0;
      const edge = Math.round(revealRef.current * W);
      for (let i = 0; i < cols; i++) {
        const x = i * step;
        const amp = Math.max(1, Math.round(Math.min(1, level(stem, i + scroll, seed)) * maxAmp));
        if (x < edge) {
          g.fillStyle = color;
          g.fillRect(x, mid - amp, barPx, amp * 2);
        } else {
          // not separated yet: a flat ghost line
          g.fillStyle = "rgba(255,255,255,0.08)";
          g.fillRect(x, mid - 1, barPx, 2);
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [stem, color, live, seed]);

  return (
    <div className="relative flex-1 min-w-0 h-full">
      <canvas ref={ref} className="block w-full h-full" />
      {reveal > 0 && reveal < 1 && (
        <div className="absolute top-0 bottom-0 w-0.5 pointer-events-none"
          style={{ left: `${reveal * 100}%`, background: "#fff", boxShadow: `0 0 10px ${color}, 0 0 4px #fff` }} />
      )}
    </div>
  );
}

/** Knob-style progress arc (same geometry as the mixer knobs). */
function ProgressArc({ value, label }: { value: number; label: string }) {
  const size = 168, c = size / 2, r = c - 10;
  const polar = (deg: number) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return [c + r * Math.cos(rad), c + r * Math.sin(rad)];
  };
  const arc = (from: number, to: number) => {
    const [x1, y1] = polar(from), [x2, y2] = polar(to);
    return `M ${x1} ${y1} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`;
  };
  const end = -135 + Math.max(0.002, value) * 270;
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} style={{ overflow: "visible" }}>
        <path d={arc(-135, 135)} stroke="rgba(255,255,255,0.08)" strokeWidth={8} strokeLinecap="round" fill="none" />
        <path d={arc(-135, end)} stroke="var(--accent-2)" strokeWidth={8} strokeLinecap="round" fill="none"
          style={{ filter: "drop-shadow(0 0 8px rgba(30,215,96,0.6))", transition: "d 0.6s ease" }} />
        <circle cx={c} cy={c} r={r - 18} fill="url(#pa-body)" stroke="rgba(255,255,255,0.06)" />
        <defs>
          <radialGradient id="pa-body" cx="35%" cy="30%" r="80%">
            <stop offset="0%" stopColor="#2c2c2c" />
            <stop offset="100%" stopColor="#121212" />
          </radialGradient>
        </defs>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-4xl tabular-nums" style={{ fontWeight: 900 }}>
          {Math.round(value * 100)}<span className="text-lg" style={{ color: "var(--text-3)" }}>%</span>
        </span>
        <span className="text-[10px] uppercase tracking-[0.2em] mt-1" style={{ color: "var(--text-3)" }}>{label}</span>
      </div>
    </div>
  );
}

export default function ProcessingScreen({
  status,
  onCancel,
  isUpload = false,
  model = "htdemucs_6s",
}: {
  status: JobStatus | null;
  onCancel: () => void;
  isUpload?: boolean;
  model?: string;
}) {
  const STAGES = isUpload ? UPLOAD_STAGES : LINK_STAGES;
  const stems = model === "htdemucs" ? STEMS_4 : STEMS_6;
  const stage = status?.stage ?? (isUpload ? "upload" : "resolve");
  const isError = stage === "error";
  const done = stage === "done";
  const stageIdx = done ? STAGES.length : Math.max(0, STAGES.findIndex((s) => s.id === stage));
  const pct = (status?.percent ?? 0) / 100;

  // overall progress from stage weights (+ the live percent of the current stage)
  const total = STAGES.reduce((a, s) => a + s.weight, 0);
  const before = STAGES.slice(0, stageIdx).reduce((a, s) => a + s.weight, 0);
  const cur = STAGES[stageIdx];
  const overall = done ? 1 : (before + (cur ? cur.weight * (cur.id === "download" || cur.id === "separate" ? pct : 0.35) : 0)) / total;

  const sepIdx = STAGES.findIndex((s) => s.id === "separate");
  const reveal = stageIdx > sepIdx ? 1 : stageIdx === sepIdx ? pct : 0;
  const separating = stageIdx === sepIdx;

  if (isError) {
    return (
      <div className="panel h-full flex items-center justify-center px-6">
        <div className="w-full max-w-md rounded-2xl px-8 py-8 text-center"
          style={{ background: "rgba(0,0,0,0.35)", border: "1px solid rgba(255,255,255,0.06)" }}>
          <div className="mx-auto mb-4 w-12 h-12 rounded-full flex items-center justify-center text-xl"
            style={{ background: "rgba(239,68,68,0.15)", color: "#ef4444", boxShadow: "0 0 24px rgba(239,68,68,0.25)" }}>
            !
          </div>
          <div className="font-display text-lg mb-2" style={{ fontWeight: 800 }}>The band didn&apos;t make it on stage</div>
          <p className="text-xs leading-relaxed mb-6" style={{ color: "var(--text-2)" }}>
            {status?.error ?? "Unknown error"}
          </p>
          <button onClick={onCancel} className="btn-accent px-5 py-2.5 text-sm cursor-pointer">
            ← Try another song
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="panel h-full overflow-y-auto"
      style={{ background: "radial-gradient(1200px 500px at 50% -10%, #1b2a20 0%, var(--panel) 60%)" }}>
      <div className="max-w-5xl mx-auto px-6 py-10 flex flex-col gap-8">
        {/* heading */}
        <div className="text-center">
          <h1 className="font-display text-3xl" style={{ fontWeight: 900 }}>
            Splitting the <span style={{ color: "var(--accent-2)" }}>band</span>
          </h1>
          <p className="text-sm mt-2 stage-glow" style={{ color: "var(--text-2)" }}>
            {cur?.hint ?? "Almost there"}{cur && (cur.id === "separate" || cur.id === "download") ? ` · ${Math.round(pct * 100)}%` : "…"}
          </p>
        </div>

        <div className="flex items-center gap-8 flex-wrap justify-center">
          {/* progress knob + stage pills */}
          <div className="flex flex-col items-center gap-5">
            <ProgressArc value={overall} label={cur?.label ?? "Done"} />
            <div className="flex flex-wrap justify-center gap-1.5 max-w-[260px]">
              {STAGES.map((s, i) => (
                <span key={s.id}
                  className={`pill !py-1 !px-2.5 !text-[11px] ${i === stageIdx ? "on" : ""}`}
                  style={i < stageIdx ? { color: "var(--accent-2)" } : i > stageIdx ? { opacity: 0.4 } : undefined}>
                  {i < stageIdx ? "✓ " : ""}{s.label}
                </span>
              ))}
            </div>
          </div>

          {/* the split itself: full mix → stem lanes */}
          <div className="flex-1 min-w-[420px] max-w-[620px] rounded-xl overflow-hidden"
            style={{ background: "rgba(0,0,0,0.35)", border: "1px solid rgba(255,255,255,0.06)" }}>
            <div className="flex items-center gap-3 px-3" style={{ height: 52 }}>
              <span className="strip-icon shrink-0" style={{ background: "rgba(255,255,255,0.08)", color: "#fff" }} aria-hidden>
                <StemIcon name="other" />
              </span>
              <span className="text-[12px] font-semibold w-16 shrink-0">Full mix</span>
              <Lane stem="mix" color="rgba(255,255,255,0.85)" reveal={1} live={!done} seed={1} />
            </div>
            <div className="flex items-center gap-2 px-3 py-1 text-[9px] uppercase tracking-[0.2em]"
              style={{ color: "var(--text-4)", borderTop: "1px solid rgba(255,255,255,0.05)", borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
              <span>↓</span>
              <span>{separating ? "Demucs separating" : reveal >= 1 ? "Separated" : "Waiting for audio"}</span>
            </div>
            {stems.map((name, i) => {
              const meta = STEM_META[name];
              const lit = reveal > 0;
              return (
                <div key={name} className="flex items-center gap-3 px-3"
                  style={{ height: 46, borderTop: i ? "1px solid rgba(255,255,255,0.04)" : undefined }}>
                  <span className={`strip-icon shrink-0 ${separating ? "vu-active" : ""}`}
                    style={{
                      background: `${meta.color}22`,
                      color: lit ? meta.color : "rgba(255,255,255,0.35)",
                      boxShadow: `inset 0 0 0 1px ${meta.color}33`,
                    }} aria-hidden>
                    <StemIcon name={name} />
                  </span>
                  <span className="text-[12px] font-semibold w-16 shrink-0"
                    style={{ color: lit ? "#fff" : "rgba(255,255,255,0.4)" }}>{meta.label}</span>
                  <Lane stem={name} color={meta.color} reveal={reveal} live={!done} seed={7 + i * 13} />
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col items-center gap-3">
          <p className="text-xs" style={{ color: "var(--text-4)" }}>
            A song takes about a minute on your GPU (a few on CPU). Songs you&apos;ve split before open instantly.
          </p>
          <button onClick={onCancel} className="btn-ghost px-4 py-2 text-xs cursor-pointer">
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
