"use client";

import { useEffect, useRef, useState } from "react";
import HowItWorks from "./HowItWorks";
import { TrackMeta, coverUrl, detectProvider } from "@/lib/api";

const PROVIDER_BADGE: Record<string, { label: string; color: string }> = {
  youtube: { label: "YouTube", color: "#FF0033" },
  spotify: { label: "Spotify", color: "#1ED760" },
  apple: { label: "Apple Music", color: "#FA243C" },
};

export default function HomeScreen({
  library,
  onSubmit,
  onUpload,
  onOpen,
  focusTick = 0,
}: {
  library: TrackMeta[];
  onSubmit: (url: string, model: string) => void;
  onUpload: (file: File, model: string) => void;
  onOpen: (trackId: string) => void;
  focusTick?: number;
}) {
  const [url, setUrl] = useState("");
  const [model, setModel] = useState("htdemucs_6s");
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [tourOpen, setTourOpen] = useState(false);
  const linkRef = useRef<HTMLInputElement>(null);
  const [flash, setFlash] = useState(false);

  // "Add a song" in the sidebar → jump to the link box, ready to paste.
  useEffect(() => {
    if (!focusTick) return;
    const el = linkRef.current;
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
    el?.focus();
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 900);
    return () => clearTimeout(t);
  }, [focusTick]);

  // First launch: open the walkthrough once.
  useEffect(() => {
    try {
      if (!localStorage.getItem("stemstage_tour_seen")) {
        const t = setTimeout(() => {
          localStorage.setItem("stemstage_tour_seen", "1");
          setTourOpen(true);
        }, 400);
        return () => clearTimeout(t);
      }
    } catch {}
  }, []);
  const provider = detectProvider(url);

  function pickFile(files: FileList | null) {
    const f = files?.[0];
    if (f) onUpload(f, model);
  }

  return (
    <div
      className="panel h-full overflow-y-auto"
      style={{
        background:
          "linear-gradient(180deg, #1e2a22 0%, var(--panel) 320px)",
      }}
    >
      <div className="max-w-3xl mx-auto px-6 pt-16 pb-12">
        {/* Hero */}
        <div className="animate-fade-up">
          <div className="flex items-start justify-between gap-4 mb-3">
            <h1 className="font-display text-4xl md:text-5xl" style={{ fontWeight: 900 }}>
              What do you want to{" "}
              <span style={{ color: "var(--accent-2)" }}>play</span> today?
            </h1>
            <button
              onClick={() => setTourOpen(true)}
              className="btn-ghost shrink-0 mt-2 px-4 py-2 text-xs cursor-pointer flex items-center gap-1.5"
            >
              <span aria-hidden className="w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold"
                style={{ background: "var(--accent-2)", color: "#000" }}>i</span>
              How it works
            </button>
          </div>
          <p className="text-[15px] mb-8" style={{ color: "var(--text-2)" }}>
            Paste a <span className="brand-glow">YouTube</span>,{" "}
            <span className="brand-glow">Spotify</span> or{" "}
            <span className="brand-glow">Apple Music</span> link.
          </p>
        </div>
        <HowItWorks open={tourOpen} onClose={() => setTourOpen(false)} />

        {/* Link input */}
        <form
          className="animate-fade-up"
          style={{ animationDelay: "0.1s" }}
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) onSubmit(url.trim(), model);
          }}
        >
          <div
            className="flex items-center gap-3 rounded-full pl-5 pr-1.5 py-1.5 transition-shadow"
            style={{
              background: "var(--elev)",
              boxShadow: provider
                ? `0 0 0 2px ${PROVIDER_BADGE[provider].color}55`
                : flash ? "0 0 0 2px var(--accent-2), 0 0 24px rgba(30,215,96,0.35)" : "none",
            }}
          >
            <span aria-hidden style={{ color: provider ? PROVIDER_BADGE[provider].color : "var(--text-3)" }}>
              {provider ? "●" : "🔗"}
            </span>
            <input
              ref={linkRef}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Paste a song link…  (open.spotify.com / youtu.be / music.apple.com)"
              className="flex-1 bg-transparent outline-none text-sm py-2.5"
              style={{ color: "var(--text)" }}
              spellCheck={false}
            />
            {provider && (
              <span
                className="text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-full hidden sm:block"
                style={{ color: "#000", background: PROVIDER_BADGE[provider].color }}
              >
                {PROVIDER_BADGE[provider].label}
              </span>
            )}
            <button type="submit" disabled={!url.trim()} className="btn-accent px-6 py-2.5 text-sm cursor-pointer">
              Split stems
            </button>
          </div>

          {/* Upload drop zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              pickFile(e.dataTransfer.files);
            }}
            onClick={() => fileRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === "Enter" && fileRef.current?.click()}
            className="mt-3 rounded-2xl px-5 py-4 text-sm flex items-center gap-3 cursor-pointer transition-colors"
            style={{
              border: `1.5px dashed ${dragging ? "var(--accent-2)" : "rgba(255,255,255,0.18)"}`,
              background: dragging ? "rgba(30,215,96,0.08)" : "transparent",
              color: "var(--text-2)",
            }}
          >
            <span aria-hidden className="text-lg">⇪</span>
            <span>
              <span className="font-semibold" style={{ color: "var(--text)" }}>Upload a file</span>
              {" "}— drop an MP3, WAV, FLAC, M4A or video here, or click to browse
            </span>
            <input
              ref={fileRef}
              type="file"
              accept="audio/*,video/*,.flac,.opus,.mkv"
              className="hidden"
              onChange={(e) => {
                pickFile(e.target.files);
                e.target.value = "";
              }}
            />
          </div>

          {/* Model toggle */}
          <div className="flex items-center gap-2 mt-4 text-xs" style={{ color: "var(--text-3)" }}>
            <span className="mr-1">Separation:</span>
            {[
              { id: "htdemucs_6s", label: "6 stems · guitar + piano" },
              { id: "htdemucs", label: "4 stems · cleaner + faster" },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setModel(m.id)}
                className={`pill ${model === m.id ? "on" : ""}`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </form>

        {/* Library grid */}
        {library.length > 0 && (
          <section className="mt-14 animate-fade-up" style={{ animationDelay: "0.18s" }}>
            <h2 className="font-display text-xl mb-4" style={{ fontWeight: 800 }}>
              Jump back in
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {library.map((t) => (
                <div
                  key={t.id}
                  onClick={() => onOpen(t.id)}
                  className="card p-3 cursor-pointer group"
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === "Enter" && onOpen(t.id)}
                >
                  <div
                    className="relative w-full aspect-square rounded-lg overflow-hidden mb-3"
                    style={{ background: "var(--elev)" }}
                  >
                    {t.hasCover ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={coverUrl(t.id, t.coverVersion)}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-3xl">🎵</div>
                    )}
                    {/* hover play badge */}
                    <span
                      className="absolute bottom-2 right-2 w-11 h-11 rounded-full flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200"
                      style={{ background: "var(--accent)", color: "#000", boxShadow: "0 8px 18px rgba(0,0,0,0.5)" }}
                      aria-hidden
                    >
                      ▶
                    </span>
                  </div>
                  <div className="text-sm font-bold truncate">{t.title}</div>
                  <div className="text-xs truncate mt-0.5" style={{ color: "var(--text-3)" }}>
                    {t.artist || "—"}
                    {t.key ? ` · ${t.key}` : ""}
                    {t.bpm ? ` · ${Math.round(t.bpm)} bpm` : ""}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
