"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChordSegment, Section } from "@/lib/api";
import { LoopRange, StemState } from "@/hooks/useStemPlayer";
import { STEM_META, STEM_ORDER, formatTime, transposeChord } from "@/lib/music";
import Knob from "./Knob";
import StemIcon from "./StemIcon";

const HEADER_W = 232;
const RULER_H = 22;
const SECTION_H = 24;
const CHORD_H = 34;
const LANE_MIN = 58;
const LANE_MAX = 110;
const ZOOMS = [0, 60, 30, 15]; // seconds visible; 0 = whole song

const GROUP_COLORS = ["#1ed760", "#8b5cf6", "#f59e0b", "#22d3ee", "#ef4444", "#ec4899",
  "#a3e635", "#60a5fa", "#fb923c", "#2dd4bf"];
const groupColor = (g: string) => GROUP_COLORS[(g.charCodeAt(0) - 65) % GROUP_COLORS.length];

/** One stem's waveform for the visible window; played part bright. */
function Lane({
  peaks, color, view, time, duration, audible, width, height, volume,
}: {
  peaks: Float32Array | undefined;
  color: string;
  view: [number, number];
  time: number;
  duration: number;
  audible: boolean;
  width: number;
  height: number;
  volume: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || !width) return;
    // Work in device pixels with integer coordinates so bars stay sharp.
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(width * dpr);
    const H = Math.round((height - 8) * dpr);
    if (cv.width !== W) cv.width = W;
    if (cv.height !== H) cv.height = H;
    const g = cv.getContext("2d")!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    if (!peaks || !duration) return;

    const [v0, v1] = view;
    const barPx = Math.max(1, Math.round(2 * dpr));
    const stepPx = barPx + Math.max(1, Math.round(dpr));
    const pxPerSec = W / (v1 - v0);
    const barSec = stepPx / pxPerSec;
    const rate = peaks.length / duration; // peak buckets per second
    const mid = Math.round(H / 2);
    const maxAmp = H / 2 - Math.round(2 * dpr);
    const playedX = Math.round((time - v0) * pxPerSec);
    // Bars sit on a grid anchored to song time (not the view edge), so while
    // the view scrolls each bar keeps the same height and just slides —
    // no shimmer.
    const k0 = Math.floor(v0 / barSec);
    const k1 = Math.ceil(v1 / barSec);
    for (let k = k0; k <= k1; k++) {
      const t0 = k * barSec;
      if (t0 < 0 || t0 >= duration) continue;
      const x = Math.round((t0 - v0) * pxPerSec);
      if (x + barPx < 0 || x > W) continue;
      const b0 = Math.floor(t0 * rate);
      const b1 = Math.min(peaks.length, Math.max(b0 + 1, Math.floor((t0 + barSec) * rate)));
      let m = 0;
      for (let b = b0; b < b1; b++) if (peaks[b] > m) m = peaks[b];
      // gentle compression reads better; scaled by the stem's fader
      const amp = Math.max(1, Math.round(Math.pow(m, 0.75) * maxAmp * Math.min(1, volume)));
      g.fillStyle = !audible ? "rgba(255,255,255,0.13)" : x < playedX ? color : `${color}59`;
      g.fillRect(x, mid - amp, barPx, amp * 2);
    }
  }, [peaks, color, view, time, duration, audible, width, height, volume]);
  return <canvas ref={ref} style={{ width, height: height - 8 }} className="block" />;
}

export default function Timeline({
  stems, stemState, peaks, duration, time, playing, chords, transpose, chordLabel = "", sections,
  loop, loopOn, analyzing, onSeek, onLoop, onStemChange,
}: {
  stems: string[];
  stemState: Record<string, StemState>;
  peaks: Record<string, Float32Array>;
  duration: number;
  time: number;
  playing: boolean;
  chords: ChordSegment[] | null;
  transpose: number;      // semitones applied to chord names (audio transpose − capo/keys)
  chordLabel?: string;
  sections: Section[] | null;
  loop: LoopRange | null;
  loopOn: boolean;
  analyzing: boolean;
  onSeek: (t: number) => void;
  onLoop: (range: LoopRange, enable: boolean) => void;
  onStemChange: (name: string, patch: Partial<StemState>) => void;
}) {
  const ordered = useMemo(
    () => [...stems].sort((a, b) => STEM_ORDER.indexOf(a) - STEM_ORDER.indexOf(b)),
    [stems]
  );
  const anySolo = Object.values(stemState).some((s) => s.solo);

  // ---- view window ---------------------------------------------------------
  const [zoomIdx, setZoomIdx] = useState(() => (duration > 45 ? 2 : 0));
  const span = ZOOMS[zoomIdx] && ZOOMS[zoomIdx] < duration ? ZOOMS[zoomIdx] : duration || 1;
  // follow the playhead at ~30% from the left when zoomed in
  const v0 = span >= duration ? 0 : Math.max(0, Math.min(duration - span, time - span * 0.3));
  const view: [number, number] = [v0, v0 + span];
  const x = (t: number) => `${((t - v0) / span) * 100}%`;
  const w = (a: number, b: number) => `${((b - a) / span) * 100}%`;

  const trackRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [trackW, setTrackW] = useState(0);
  const [boxH, setBoxH] = useState(0);
  useEffect(() => {
    const el = trackRef.current;
    const box = scrollRef.current;
    if (!el || !box) return;
    const ro = new ResizeObserver(() => {
      setTrackW(el.clientWidth);
      setBoxH(box.clientHeight);
    });
    ro.observe(el);
    ro.observe(box);
    return () => ro.disconnect();
  }, []);
  const laneH = Math.round(Math.max(LANE_MIN, Math.min(LANE_MAX,
    (boxH - RULER_H - SECTION_H - CHORD_H) / Math.max(1, ordered.length))));

  // ---- pointer: click = seek, drag = loop ------------------------------------
  const drag = useRef<{ x0: number; t0: number; moved: boolean; onSections: boolean } | null>(null);
  const [preview, setPreview] = useState<LoopRange | null>(null);
  const tAt = (clientX: number) => {
    const r = trackRef.current!.getBoundingClientRect();
    return Math.max(0, Math.min(duration, v0 + ((clientX - r.left) / r.width) * span));
  };
  function down(e: React.PointerEvent) {
    if (!duration || (e.target as HTMLElement).closest("[data-nodrag]")) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const r = trackRef.current!.getBoundingClientRect();
    const y = e.clientY - r.top;
    drag.current = {
      x0: e.clientX, t0: tAt(e.clientX), moved: false,
      onSections: y >= RULER_H && y < RULER_H + SECTION_H,
    };
  }
  function move(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    if (Math.abs(e.clientX - d.x0) > 4) d.moved = true;
    if (d.moved) {
      const t = tAt(e.clientX);
      setPreview({ a: Math.min(d.t0, t), b: Math.max(d.t0, t) });
    }
  }
  function up(e: React.PointerEvent) {
    const d = drag.current;
    drag.current = null;
    setPreview(null);
    if (!d) return;
    const t = tAt(e.clientX);
    if (d.moved) {
      const range = { a: Math.min(d.t0, t), b: Math.max(d.t0, t) };
      if (range.b - range.a >= 0.5) {
        onLoop(range, true);
        onSeek(range.a);
      }
      return;
    }
    const sec = sections?.find((s) => s.start <= t && t < s.end);
    if (sec && d.onSections) {
      onLoop({ a: sec.start, b: sec.end }, true);
      onSeek(sec.start);
    } else {
      onSeek(t);
    }
  }

  // ruler ticks: pick a spacing that gives ~8–16 labels
  const tickStep = [1, 2, 5, 10, 15, 30, 60].find((s) => span / s <= 14) ?? 60;
  const ticks: number[] = [];
  for (let t = Math.ceil(v0 / tickStep) * tickStep; t <= v0 + span; t += tickStep) ticks.push(t);

  const shownLoop = preview ?? loop;
  const inView = <T extends { start: number; end: number }>(arr: T[] | null) =>
    (arr ?? []).filter((s) => s.end > v0 && s.start < v0 + span);

  return (
    <div className="h-full flex flex-col min-h-0 rounded-xl overflow-hidden"
      style={{ background: "rgba(0,0,0,0.35)", border: "1px solid rgba(255,255,255,0.06)" }}>
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
        <div className="flex">
          {/* ───── left: headers ───── */}
          <div className="shrink-0" style={{ width: HEADER_W, borderRight: "1px solid rgba(255,255,255,0.06)" }}>
            <div className="flex items-center gap-1 px-3" style={{ height: RULER_H }}>
              <span className="text-[9px] uppercase tracking-[0.18em] flex-1" style={{ color: "var(--text-4)" }}>
                {zoomIdx === 0 || span >= duration ? "Whole song" : `${span}s view`}
              </span>
              <button className="tbtn w-5 h-5 text-[11px]" aria-label="Zoom out"
                disabled={zoomIdx === 0} onClick={() => setZoomIdx((z) => Math.max(0, z - 1))}>−</button>
              <button className="tbtn w-5 h-5 text-[11px]" aria-label="Zoom in"
                disabled={zoomIdx === ZOOMS.length - 1}
                onClick={() => setZoomIdx((z) => Math.min(ZOOMS.length - 1, z + 1))}>+</button>
            </div>
            <div className="flex items-center px-3 text-[10px] font-semibold uppercase tracking-[0.14em]"
              style={{ height: SECTION_H, color: "var(--text-3)" }}>
              {analyzing ? "Finding sections…" : "Sections"}
            </div>
            <div className="flex items-center px-3 text-[10px] font-semibold uppercase tracking-[0.14em]"
              style={{ height: CHORD_H, color: "var(--text-3)" }}>
              Chords {chordLabel && <span className="ml-1 normal-case tracking-normal" style={{ color: "var(--accent-2)" }}>({chordLabel})</span>}
            </div>
            {ordered.map((name) => {
              const meta = STEM_META[name] ?? { label: name, icon: "🎵", color: "#ffffff" };
              const s = stemState[name] ?? { volume: 1, pan: 0, muted: false, solo: false };
              const audible = anySolo ? s.solo : !s.muted;
              return (
                <div key={name} className="flex items-center gap-2 px-3"
                  style={{ height: laneH, borderTop: "1px solid rgba(255,255,255,0.05)" }}>
                  <span
                    className={`strip-icon shrink-0 ${audible && playing && s.volume > 0 ? "vu-active" : ""}`}
                    style={{
                      background: `${meta.color}22`,
                      color: audible ? meta.color : "rgba(255,255,255,0.4)",
                      boxShadow: `inset 0 0 0 1px ${meta.color}33`,
                    }}
                    aria-hidden
                  >
                    <StemIcon name={name} />
                  </span>
                  <span className="text-[12px] font-semibold flex-1 truncate"
                    style={{ color: audible ? "#fff" : "rgba(255,255,255,0.45)" }}>
                    {meta.label}
                  </span>
                  <Knob
                    label={`${meta.label} volume`}
                    value={s.volume}
                    defaultValue={1}
                    onChange={(v) => onStemChange(name, { volume: v })}
                    color={meta.color}
                    size={34}
                    disabled={!audible}
                    format={(v) => `${Math.round(v * 100)}%`}
                  />
                  <Knob
                    label={`${meta.label} pan`}
                    value={s.pan}
                    min={-1}
                    max={1}
                    defaultValue={0}
                    bipolar
                    onChange={(v) => onStemChange(name, { pan: Math.abs(v) < 0.04 ? 0 : v })}
                    color={meta.color}
                    size={26}
                    disabled={!audible}
                    format={(v) => (Math.abs(v) < 0.01 ? "C" : `${Math.round(Math.abs(v) * 100)}${v < 0 ? "L" : "R"}`)}
                  />
                  <div className="flex flex-col gap-1">
                    <button
                      onClick={() => onStemChange(name, { muted: !s.muted, ...(s.solo ? { solo: false } : {}) })}
                      aria-label={`Mute ${meta.label}`}
                      className={`seg !w-5 !h-5 !text-[9px] ${s.muted ? "on-m" : ""}`}
                    >M</button>
                    <button
                      onClick={() => onStemChange(name, { solo: !s.solo, ...(s.muted ? { muted: false } : {}) })}
                      aria-label={`Solo ${meta.label}`}
                      className={`seg !w-5 !h-5 !text-[9px] ${s.solo ? "on-s" : ""}`}
                    >S</button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* ───── right: tracks ───── */}
          <div
            ref={trackRef}
            className="relative flex-1 min-w-0 cursor-pointer select-none"
            style={{ touchAction: "none" }}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            title="Click to jump · drag to loop · click a section to loop it"
          >
            {/* ruler */}
            <div className="relative" style={{ height: RULER_H }}>
              {ticks.map((t) => (
                <div key={t} className="absolute top-0 bottom-0 flex items-end pb-0.5" style={{ left: x(t) }}>
                  <span className="block w-px h-1.5 mr-1" style={{ background: "rgba(255,255,255,0.25)" }} />
                  <span className="text-[9px] tabular-nums" style={{ color: "var(--text-4)" }}>{formatTime(t)}</span>
                </div>
              ))}
            </div>
            {/* sections */}
            <div className="relative" style={{ height: SECTION_H }}>
              {inView(sections).map((s, i) => {
                const active = s.start <= time && time < s.end;
                return (
                  <div key={i} className="absolute top-0.5 bottom-0.5 flex items-center px-1.5 overflow-hidden rounded-sm"
                    style={{
                      left: x(Math.max(s.start, v0)), width: w(Math.max(s.start, v0), Math.min(s.end, v0 + span)),
                      background: `${groupColor(s.group)}${active ? "66" : "30"}`,
                      borderLeft: `2px solid ${groupColor(s.group)}`,
                    }}>
                    <span className="text-[10px] font-semibold truncate"
                      style={{ color: active ? "#fff" : "rgba(255,255,255,0.75)" }}>{s.label}</span>
                  </div>
                );
              })}
            </div>
            {/* chords */}
            <div className="relative" style={{ height: CHORD_H }}>
              {inView(chords).filter((c) => c.chord !== "N").map((c, i) => {
                const active = c.start <= time && time < c.end;
                const px = ((Math.min(c.end, v0 + span) - Math.max(c.start, v0)) / span) * trackW;
                return (
                  <div key={i} className="absolute top-1 bottom-1 flex items-center justify-center overflow-hidden rounded-md"
                    style={{
                      left: x(Math.max(c.start, v0)), width: w(Math.max(c.start, v0), Math.min(c.end, v0 + span)),
                      background: active ? "#fff" : "rgba(255,255,255,0.07)",
                      color: active ? "#000" : "rgba(255,255,255,0.85)",
                      boxShadow: "inset -1px 0 0 rgba(0,0,0,0.6)",
                    }}>
                    {(px >= 24 || active) && (
                      <span className="text-[12px] font-bold px-1 whitespace-nowrap">{transposeChord(c.chord, transpose)}</span>
                    )}
                  </div>
                );
              })}
            </div>
            {/* stem lanes */}
            {ordered.map((name) => {
              const meta = STEM_META[name] ?? { color: "#ffffff" };
              const s = stemState[name];
              const audible = s ? (anySolo ? s.solo : !s.muted) : true;
              return (
                <div key={name} className="flex items-center"
                  style={{ height: laneH, borderTop: "1px solid rgba(255,255,255,0.05)" }}>
                  <Lane peaks={peaks[name]} color={meta.color} view={view} time={time}
                    duration={duration} audible={audible} width={trackW} height={laneH}
                    volume={s?.volume ?? 1} />
                </div>
              );
            })}

            {/* loop region */}
            {shownLoop && shownLoop.b > v0 && shownLoop.a < v0 + span && (
              <div className="absolute top-0 bottom-0 pointer-events-none"
                style={{
                  left: x(Math.max(shownLoop.a, v0)),
                  width: w(Math.max(shownLoop.a, v0), Math.min(shownLoop.b, v0 + span)),
                  background: loopOn || preview ? "rgba(30,215,96,0.10)" : "rgba(255,255,255,0.04)",
                  borderLeft: shownLoop.a >= v0 ? "2px solid var(--accent-2)" : "none",
                  borderRight: shownLoop.b <= v0 + span ? "2px solid var(--accent-2)" : "none",
                  opacity: loopOn || preview ? 1 : 0.5,
                }} />
            )}
            {/* playhead */}
            {time >= v0 && time <= v0 + span && (
              <div className="absolute top-0 bottom-0 w-0.5 pointer-events-none"
                style={{ left: x(time), background: "#fff", boxShadow: "0 0 8px rgba(255,255,255,0.7)" }}>
                <span className="absolute -top-0 -left-[5px] w-3 h-3 rotate-45" style={{ background: "#fff", top: -6 }} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
