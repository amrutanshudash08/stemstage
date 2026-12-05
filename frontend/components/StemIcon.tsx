"use client";

/** Custom line-art instrument icons — consistent stroke weight, rounded caps,
 *  inherit `currentColor` so each strip can tint its own. */
export default function StemIcon({
  name,
  size = 17,
}: {
  name: string;
  size?: number;
}) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  switch (name) {
    case "vocals": // microphone
      return (
        <svg {...common}>
          <rect x="9" y="2.5" width="6" height="11" rx="3" />
          <path d="M5.5 11a6.5 6.5 0 0 0 13 0" />
          <path d="M12 17.5V21" />
          <path d="M8.5 21h7" />
        </svg>
      );

    case "drums": // snare with sticks
      return (
        <svg {...common}>
          <ellipse cx="12" cy="8" rx="8" ry="3.2" />
          <path d="M4 8v5.2c0 1.8 3.6 3.2 8 3.2s8-1.4 8-3.2V8" />
          <path d="M6.5 16.8 3.5 21.5" />
          <path d="M17.5 16.8 20.5 21.5" />
        </svg>
      );

    case "bass": // low-frequency wave
      return (
        <svg {...common}>
          <path d="M2 12c2.2-7 4.4-7 6.6 0s4.4 7 6.6 0 4.4-7 6.6 0" />
          <path d="M2 17.5h20" opacity="0.45" />
        </svg>
      );

    case "guitar": // guitar body + neck
      return (
        <svg {...common}>
          <path d="M20.5 3.5 17.5 6.5" />
          <path d="M18.6 5.4 10.8 13.2" />
          <circle cx="8" cy="16" r="5.2" />
          <circle cx="8" cy="16" r="1.7" />
        </svg>
      );

    case "piano": // keyboard
      return (
        <svg {...common}>
          <rect x="2.5" y="6" width="19" height="12" rx="2.2" />
          <path d="M8.2 6v6.4M12 6v6.4M15.8 6v6.4" />
          <path d="M6.4 6v4.6M10 6v4.6M13.8 6v4.6M17.6 6v4.6" strokeWidth="2.6" opacity="0.55" />
        </svg>
      );

    default: // "other" — mixed waveform
      return (
        <svg {...common}>
          <path d="M3 12v1.5" />
          <path d="M7 8.5v7" />
          <path d="M11 5.5v13" />
          <path d="M15 9.5v5" />
          <path d="M19 7v9" />
          <path d="M22 11v2" />
        </svg>
      );
  }
}
