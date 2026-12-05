"use client";

import { ClickSettings, QualityState, SPEED_MAX, SPEED_MIN } from "@/hooks/useStemPlayer";
import ClickMenu from "./ClickMenu";

/** Speed · loop (A/B) · click · count-in — the practice-room toolbar. */
export default function PracticeBar({
  speed,
  onSpeed,
  loopOn,
  onLoopToggle,
  onSetA,
  onSetB,
  metronome,
  onMetronome,
  countIn,
  onCountIn,
  countingIn,
  bpm,
  quality = "original",
  clickSettings,
  onClickSettings,
  onPreviewClick,
}: {
  speed: number;
  onSpeed: (r: number) => void;
  loopOn: boolean;
  onLoopToggle: () => void;
  onSetA: () => void;
  onSetB: () => void;
  metronome: boolean;
  onMetronome: (on: boolean) => void;
  countIn: boolean;
  onCountIn: (on: boolean) => void;
  countingIn: boolean;
  bpm: number | null;
  quality?: QualityState;
  clickSettings: ClickSettings;
  onClickSettings: (patch: Partial<ClickSettings>) => void;
  onPreviewClick: () => void;
}) {
  const pctSpeed = Math.round(speed * 100);
  return (
    <div className="flex items-center gap-2 flex-wrap">
      {/* speed */}
      <div
        className="flex items-center gap-0.5 rounded-full px-1.5 py-1"
        style={{ background: "rgba(0,0,0,0.35)" }}
        title="Playback speed (pitch stays the same) · shortcuts: , and ."
      >
        <button
          onClick={() => onSpeed(speed - 0.05)}
          disabled={speed <= SPEED_MIN}
          aria-label="Slower"
          className="tbtn w-6 h-6 text-sm"
        >
          −
        </button>
        <button
          onClick={() => onSpeed(1)}
          className="w-[4.5rem] text-center text-xs font-bold tabular-nums cursor-pointer bg-transparent border-0"
          style={{ color: pctSpeed === 100 ? "var(--text-2)" : "var(--accent-2)" }}
          title="Reset to 100%"
        >
          {pctSpeed}%{bpm ? <span className="font-normal" style={{ color: "var(--text-3)" }}> · {Math.round(bpm * speed)}</span> : null}
        </button>
        <button
          onClick={() => onSpeed(speed + 0.05)}
          disabled={speed >= SPEED_MAX}
          aria-label="Faster"
          className="tbtn w-6 h-6 text-sm"
        >
          +
        </button>
        {quality !== "original" && (
          <span
            className="ml-1 mr-0.5 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full flex items-center gap-1"
            style={quality === "hq"
              ? { background: "rgba(30,215,96,0.15)", color: "var(--accent-2)" }
              : { background: "rgba(255,255,255,0.08)", color: "var(--text-3)" }}
            title={quality === "hq"
              ? "Studio-quality stretch (Rubber Band) playing"
              : "Live preview — studio-quality version is being rendered"}
          >
            {quality === "hq" ? "HQ" : (
              <>
                <span className="spin inline-block w-2 h-2 rounded-full border border-current border-t-transparent" />
                HQ
              </>
            )}
          </span>
        )}
      </div>

      {/* loop */}
      <div className="flex items-center gap-1 rounded-full px-1 py-1" style={{ background: "rgba(0,0,0,0.35)" }}>
        <button
          onClick={onLoopToggle}
          className={`pill ${loopOn ? "on" : ""} !py-1 !px-3 !text-[11px]`}
          title="Loop (L) — loops the current section if no loop is set"
        >
          ⟲ Loop
        </button>
        <button onClick={onSetA} className="pill !py-1 !px-2.5 !text-[11px]" title="Set loop start here ([)">
          A
        </button>
        <button onClick={onSetB} className="pill !py-1 !px-2.5 !text-[11px]" title="Set loop end here (])">
          B
        </button>
      </div>

      {/* click + count-in */}
      <div className="flex items-center gap-1">
        <button
          onClick={() => onMetronome(!metronome)}
          className={`pill ${metronome ? "on" : ""} !py-1 !px-3 !text-[11px]`}
          title="Click track that follows the song's beat (M)"
        >
          ♩ Click
        </button>
        <ClickMenu settings={clickSettings} onChange={onClickSettings} onPreview={onPreviewClick} />
      </div>
      <button
        onClick={() => onCountIn(!countIn)}
        className={`pill ${countIn ? "on" : ""} !py-1 !px-3 !text-[11px]`}
        title="One bar of clicks before playback starts"
      >
        {countingIn ? "1 · 2 · 3 · 4" : "Count-in"}
      </button>
    </div>
  );
}
