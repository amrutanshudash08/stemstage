/** StemStage mark: the mixer knob — green arc on a dark dial, white pointer.
 *  Same geometry as desktop/icon.ico and the app splash. */
export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden className="shrink-0">
      <rect width="120" height="120" rx="28" fill="#0b0b0b" />
      <rect x="0.75" y="0.75" width="118.5" height="118.5" rx="27.5" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="1.5" />
      <path d="M 35.3 84.7 A 35 35 0 1 1 84.7 84.7" stroke="#2a2a2a" strokeWidth="8" fill="none" strokeLinecap="round" />
      <path d="M 35.3 84.7 A 35 35 0 1 1 93.8 50.4" stroke="#1ed760" strokeWidth="8" fill="none" strokeLinecap="round"
        style={{ filter: "drop-shadow(0 0 4px rgba(30,215,96,0.6))" }} />
      <circle cx="60" cy="60" r="22" fill="#262626" />
      <line x1="66" y1="54" x2="75" y2="45" stroke="#ffffff" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

export default function Logo({ size = "md" }: { size?: "md" | "lg" }) {
  const box = size === "lg" ? 44 : 34;
  const text = size === "lg" ? "text-2xl" : "text-[17px]";
  return (
    <div className="flex items-center gap-2.5 select-none">
      <LogoMark size={box} />
      <span className={`font-display ${text}`} style={{ fontWeight: 800, letterSpacing: "-0.035em" }}>
        StemStage
      </span>
    </div>
  );
}
