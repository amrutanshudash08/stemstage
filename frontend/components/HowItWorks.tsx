"use client";

import { useEffect, useState } from "react";
import { STEM_META } from "@/lib/music";
import StemIcon from "./StemIcon";

const BRAND = { youtube: "#FF0033", spotify: "#1ED760", apple: "#FA243C" };

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex items-center justify-center min-w-[26px] h-6 px-1.5 rounded-md text-[11px] font-semibold"
      style={{ background: "#262626", border: "1px solid #3a3a3a", borderBottomWidth: 2, color: "#fff" }}>
      {children}
    </kbd>
  );
}

/** Small themed illustration per step (no images to load). */
function Visual({ step }: { step: number }) {
  const lane = (name: string, w: number) => (
    <div key={name} className="flex items-center gap-2">
      <span className="strip-icon !w-6 !h-6 shrink-0" style={{ background: `${STEM_META[name].color}22`, color: STEM_META[name].color }}>
        <StemIcon name={name} size={13} />
      </span>
      <div className="h-2 rounded-full" style={{ width: `${w}%`, background: STEM_META[name].color, opacity: 0.85 }} />
    </div>
  );
  const pill = (t: string, on = false) => (
    <span className={`pill ${on ? "on" : ""} !py-1 !px-2.5 !text-[11px]`}>{t}</span>
  );
  switch (step) {
    case 0:
      return (
        <div className="flex flex-col gap-2.5 w-full max-w-xs">
          <div className="rounded-full px-4 py-2.5 text-[12px] flex items-center gap-2" style={{ background: "var(--elev)" }}>
            <span style={{ color: BRAND.spotify }}>●</span>
            <span style={{ color: "var(--text-3)" }}>open.spotify.com/track/…</span>
          </div>
          <div className="rounded-2xl px-4 py-3 text-[12px] text-center" style={{ border: "1.5px dashed rgba(255,255,255,0.2)", color: "var(--text-2)" }}>
            ⇪ or drop an MP3 / WAV / video
          </div>
        </div>
      );
    case 1:
      return (
        <div className="flex flex-col gap-2 w-full max-w-xs">
          {lane("vocals", 82)}{lane("guitar", 64)}{lane("piano", 48)}{lane("bass", 90)}{lane("drums", 72)}{lane("other", 56)}
        </div>
      );
    case 2:
      return (
        <div className="flex items-center gap-5">
          {["vocals", "bass", "drums"].map((n, i) => (
            <div key={n} className="flex flex-col items-center gap-1.5">
              <svg width="46" height="46" viewBox="0 0 46 46">
                <path d="M 9.7 36.3 A 19 19 0 1 1 36.3 36.3" stroke="rgba(255,255,255,0.1)" strokeWidth="3" fill="none" strokeLinecap="round" />
                <path d={["M 9.7 36.3 A 19 19 0 1 1 41.9 19.8", "M 9.7 36.3 A 19 19 0 0 1 23 4", "M 9.7 36.3 A 19 19 0 1 1 36.3 36.3"][i]}
                  stroke={STEM_META[n].color} strokeWidth="3" fill="none" strokeLinecap="round"
                  style={{ filter: `drop-shadow(0 0 3px ${STEM_META[n].color})` }} />
                <circle cx="23" cy="23" r="13" fill="#1e1e1e" />
              </svg>
              <span className="text-[10px]" style={{ color: "var(--text-3)" }}>{STEM_META[n].label}</span>
            </div>
          ))}
        </div>
      );
    case 3:
      return (
        <div className="flex flex-wrap gap-1.5 justify-center max-w-xs">
          {pill("− 75% +", true)}{pill("HQ")}{pill("⟲ Loop", true)}{pill("A")}{pill("B")}{pill("♩ Click")}{pill("Count-in")}{pill("Transpose +2")}
        </div>
      );
    case 4:
      return (
        <div className="flex flex-col items-center gap-2">
          <div className="rounded-xl px-6 py-2 text-center" style={{ background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.08)" }}>
            <div className="text-[9px] uppercase tracking-[0.2em]" style={{ color: "var(--accent-2)" }}>Play · capo 3</div>
            <div className="font-display text-3xl" style={{ fontWeight: 900 }}>G</div>
            <div className="text-[10px]" style={{ color: "var(--text-3)" }}>sounds A#</div>
          </div>
          <div className="text-[13px] font-semibold">I just wanna tell you how I&apos;m feeling</div>
        </div>
      );
    default:
      return null;
  }
}

const STEPS = [
  {
    title: "Bring a song",
    body: (
      <>
        Paste a YouTube, Spotify or Apple Music link, or drop in your own audio or video file. Pick{" "}
        <b>6 stems</b> (adds guitar and piano) or <b>4 stems</b> (cleaner, faster).
      </>
    ),
  },
  {
    title: "StemStage splits the band",
    body: (
      <>
        An AI model (Demucs) separates <b>vocals, guitar, piano, bass, drums</b> and everything else, on your own
        computer. It also reads the <b>chords, key, tempo and song sections</b> and fetches <b>synced lyrics</b>.
        About a minute per song; songs you&apos;ve done before open instantly.
      </>
    ),
  },
  {
    title: "Mix it your way",
    body: (
      <>
        Every instrument gets its own waveform lane with a <b>volume knob</b>, a <b>pan knob</b> and{" "}
        <b>M</b>ute / <b>S</b>olo. Drop the vocals to sing along, solo the bass to learn it. Then{" "}
        <b>Download mix</b> (your knobs, speed and key baked in) or grab every stem in a zip.
      </>
    ),
  },
  {
    title: "Practise slower, loop the hard part",
    body: (
      <>
        Slow down to <b>50%</b> or speed up to 150% without changing pitch. A few seconds after you change it,
        the <b>HQ</b> badge lights up: a studio-quality version has replaced the live preview. Drag on the
        timeline (or click a section) to <b>loop</b> it, add a <b>click</b> that follows the song&apos;s beat, a{" "}
        <b>count-in</b>, or <b>transpose</b> the whole song ±6 semitones.
      </>
    ),
  },
  {
    title: "Play along",
    body: (
      <>
        The current chord is always on screen, and the chord strip shows what&apos;s coming. Using a capo or a
        keyboard&apos;s transpose button? Open <b>🎸 Capo / Keys</b> and the chords change to the shapes{" "}
        <i>you</i> play. It can also suggest the easiest capo. Lyrics scroll in time (click a line to jump
        there). If a song has none, <b>✦ AI</b> writes them from the vocal track.
      </>
    ),
  },
  {
    title: "Shortcuts",
    body: null,
  },
];

const SHORTCUTS: [React.ReactNode, string][] = [
  [<Kbd key="s">Space</Kbd>, "Play / pause"],
  [<><Kbd key="l">←</Kbd> <Kbd key="r">→</Kbd></>, "Back / forward 5 s"],
  [<><Kbd key="h">Home</Kbd> <Kbd key="e">End</Kbd></>, "Start / end of the song"],
  [<><Kbd key="c">,</Kbd> <Kbd key="p">.</Kbd></>, "Slower / faster"],
  [<Kbd key="L">L</Kbd>, "Loop on / off"],
  [<><Kbd key="a">[</Kbd> <Kbd key="b">]</Kbd></>, "Set loop start / end here"],
  [<Kbd key="m">M</Kbd>, "Click track on / off"],
];

export default function HowItWorks({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") setStep((s) => Math.min(STEPS.length - 1, s + 1));
      if (e.key === "ArrowLeft") setStep((s) => Math.max(0, s - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  const s = STEPS[step];
  const last = step === STEPS.length - 1;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6"
      style={{ background: "rgba(0,0,0,0.7)", backdropFilter: "blur(6px)" }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      role="dialog" aria-modal="true" aria-label="How StemStage works">
      <div className="w-full max-w-xl rounded-2xl overflow-hidden animate-fade-up"
        style={{ background: "#121212", border: "1px solid var(--border)", boxShadow: "0 30px 80px rgba(0,0,0,0.7)" }}>
        {/* visual */}
        <div className="h-48 flex items-center justify-center px-8"
          style={{ background: "radial-gradient(600px 220px at 50% 0%, #1b2a20 0%, #0b0b0b 70%)" }}>
          {last ? (
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-[12px]">
              {SHORTCUTS.map(([k, label], i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="flex gap-1 min-w-[68px]">{k}</span>
                  <span style={{ color: "var(--text-2)" }}>{label}</span>
                </div>
              ))}
            </div>
          ) : (
            <Visual step={step} />
          )}
        </div>

        <div className="px-7 pt-6 pb-5">
          <div className="text-[10px] uppercase tracking-[0.2em] mb-1.5" style={{ color: "var(--accent-2)" }}>
            Step {step + 1} of {STEPS.length}
          </div>
          <h2 className="font-display text-2xl mb-2" style={{ fontWeight: 900 }}>{s.title}</h2>
          {s.body && <p className="text-sm leading-relaxed" style={{ color: "var(--text-2)" }}>{s.body}</p>}
          {last && (
            <p className="text-sm leading-relaxed" style={{ color: "var(--text-2)" }}>
              On the timeline: <b>click</b> to jump, <b>drag</b> to loop, and use the knobs by dragging up/down
              (double-click resets).
            </p>
          )}

          <div className="flex items-center justify-between mt-6">
            <div className="flex gap-1.5">
              {STEPS.map((_, i) => (
                <button key={i} onClick={() => setStep(i)} aria-label={`Step ${i + 1}`}
                  className="h-1.5 rounded-full cursor-pointer border-0 transition-all"
                  style={{ width: i === step ? 22 : 6, background: i === step ? "var(--accent-2)" : "rgba(255,255,255,0.2)" }} />
              ))}
            </div>
            <div className="flex gap-2">
              {step > 0 && (
                <button onClick={() => setStep(step - 1)} className="btn-ghost px-4 py-2 text-xs cursor-pointer">Back</button>
              )}
              <button onClick={() => (last ? onClose() : setStep(step + 1))} className="btn-accent px-5 py-2 text-xs cursor-pointer">
                {last ? "Let's play" : "Next"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
