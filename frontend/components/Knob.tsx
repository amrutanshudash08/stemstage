"use client";

import { useRef, useState } from "react";

const SWEEP = 270; // degrees of travel, gap at the bottom
const START = -135; // angle of the minimum, 0° = straight up

function polar(cx: number, cy: number, r: number, deg: number) {
  const rad = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

function arc(cx: number, cy: number, r: number, from: number, to: number) {
  if (Math.abs(to - from) < 0.01) return "";
  const [x1, y1] = polar(cx, cy, r, Math.min(from, to));
  const [x2, y2] = polar(cx, cy, r, Math.max(from, to));
  const large = Math.abs(to - from) > 180 ? 1 : 0;
  return `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`;
}

/**
 * Rotary knob: drag up/down (Shift = fine), scroll wheel, arrow keys,
 * double-click to reset. `bipolar` draws the value arc out from the centre
 * (for pan).
 */
export default function Knob({
  value,
  min = 0,
  max = 1,
  defaultValue,
  onChange,
  color = "#1ed760",
  size = 40,
  bipolar = false,
  disabled = false,
  label,
  format,
}: {
  value: number;
  min?: number;
  max?: number;
  defaultValue?: number;
  onChange: (v: number) => void;
  color?: string;
  size?: number;
  bipolar?: boolean;
  disabled?: boolean;
  label: string;
  format?: (v: number) => string;
}) {
  const drag = useRef<{ y: number; v: number } | null>(null);
  const [active, setActive] = useState(false);
  const [hover, setHover] = useState(false);

  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  const norm = (value - min) / (max - min);
  const angle = START + norm * SWEEP;
  const zeroAngle = bipolar ? START + SWEEP / 2 : START;
  const text = format ? format(value) : `${Math.round(norm * 100)}`;

  const c = size / 2;
  const rTrack = size / 2 - 3;
  const rBody = rTrack - 5;
  const [px, py] = polar(c, c, rBody - 3, angle);
  const [qx, qy] = polar(c, c, rBody * 0.35, angle);
  const tint = disabled ? "rgba(255,255,255,0.35)" : color;

  function onPointerDown(e: React.PointerEvent) {
    if (disabled) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, v: value };
    setActive(true);
  }
  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const px = e.shiftKey ? 600 : 160; // pixels for full travel
    onChange(clamp(d.v + ((d.y - e.clientY) / px) * (max - min)));
  }
  function onPointerUp() {
    drag.current = null;
    setActive(false);
  }
  function onWheel(e: React.WheelEvent) {
    if (disabled) return;
    onChange(clamp(value - Math.sign(e.deltaY) * (max - min) * 0.02));
  }
  function onKeyDown(e: React.KeyboardEvent) {
    const step = (max - min) * (e.shiftKey ? 0.01 : 0.05);
    if (e.key === "ArrowUp" || e.key === "ArrowRight") onChange(clamp(value + step));
    else if (e.key === "ArrowDown" || e.key === "ArrowLeft") onChange(clamp(value - step));
    else return;
    e.preventDefault();
    e.stopPropagation(); // don't trigger the player's seek shortcuts
  }

  return (
    <div
      className="relative flex flex-col items-center select-none"
      style={{ width: size }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <svg
        width={size}
        height={size}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Math.round(value * 100) / 100}
        aria-valuetext={text}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        onKeyDown={onKeyDown}
        onDoubleClick={() => defaultValue !== undefined && onChange(defaultValue)}
        className="knob outline-none"
        style={{ cursor: disabled ? "default" : "ns-resize", touchAction: "none", overflow: "visible" }}
      >
        <defs>
          <radialGradient id="knob-body" cx="35%" cy="30%" r="80%">
            <stop offset="0%" stopColor="#3a3a3a" />
            <stop offset="60%" stopColor="#202020" />
            <stop offset="100%" stopColor="#141414" />
          </radialGradient>
        </defs>
        {/* track */}
        <path d={arc(c, c, rTrack, START, START + SWEEP)} stroke="rgba(255,255,255,0.1)"
          strokeWidth={3} strokeLinecap="round" fill="none" />
        {/* value arc with glow */}
        <path d={arc(c, c, rTrack, zeroAngle, angle)} stroke={tint} strokeWidth={3}
          strokeLinecap="round" fill="none"
          style={{ filter: disabled ? "none" : `drop-shadow(0 0 ${active ? 5 : 3}px ${color}aa)` }} />
        {/* body */}
        <circle cx={c} cy={c} r={rBody} fill="url(#knob-body)"
          stroke="rgba(255,255,255,0.08)" strokeWidth={1}
          style={{ filter: "drop-shadow(0 2px 3px rgba(0,0,0,0.6))" }} />
        {/* pointer */}
        <line x1={qx} y1={qy} x2={px} y2={py} stroke={disabled ? "rgba(255,255,255,0.4)" : "#fff"}
          strokeWidth={2} strokeLinecap="round" />
      </svg>
      {(active || hover) && (
        <span
          className="absolute -top-6 left-1/2 -translate-x-1/2 text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded pointer-events-none whitespace-nowrap z-20"
          style={{ background: "#000", color: "#fff", border: "1px solid var(--border)" }}
        >
          {text}
        </span>
      )}
    </div>
  );
}
