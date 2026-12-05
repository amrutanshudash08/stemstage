"use client";

import { TrackMeta, coverUrl } from "@/lib/api";
import Logo from "./Logo";

export default function Sidebar({
  library,
  activeTrackId,
  onHome,
  onAddSong,
  onOpen,
  onDelete,
  onStorage,
  backendDown = false,
}: {
  library: TrackMeta[];
  activeTrackId: string | null;
  onHome: () => void;
  onAddSong: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onStorage: () => void;
  backendDown?: boolean;
}) {
  return (
    <aside className="w-72 shrink-0 hidden md:flex flex-col gap-2 p-2">
      {/* brand + new song */}
      <div className="glass-panel backdrop-blur-2xl backdrop-saturate-150 px-4 py-4">
        <button
          onClick={onHome}
          className="cursor-pointer transition-opacity hover:opacity-80"
          style={{ background: "none", border: "none", padding: 0 }}
          aria-label="Go to home"
        >
          <Logo />
        </button>

        <button onClick={onAddSong} className="side-row mt-4">
          <span
            className="art-tile w-9 h-9 flex items-center justify-center text-base"
            style={{ color: "rgba(255,255,255,0.8)" }}
            aria-hidden
          >
            ＋
          </span>
          <span className="text-sm font-semibold" style={{ color: "rgba(255,255,255,0.86)" }}>
            Add a song
          </span>
        </button>
      </div>

      {/* library */}
      <div className="glass-panel backdrop-blur-2xl backdrop-saturate-150 flex-1 min-h-0 flex flex-col px-2.5 py-3.5">
        <div className="side-label px-2.5 pb-2.5">Your Library</div>

        <div className="flex-1 overflow-y-auto pr-0.5 -mr-0.5">
          {backendDown ? (
            <p className="text-xs px-2.5 py-2 leading-relaxed flex items-center gap-2" style={{ color: "#ffb4b4" }}>
              <span className="spin inline-block w-3 h-3 shrink-0 rounded-full border-2 border-current border-t-transparent" />
              Can&apos;t reach the StemStage engine. Reconnecting…
            </p>
          ) : library.length === 0 && (
            <p className="text-xs px-2.5 py-2 leading-relaxed" style={{ color: "rgba(255,255,255,0.3)" }}>
              Songs you split will appear here.
            </p>
          )}

          {library.map((t) => {
            const active = t.id === activeTrackId;
            return (
              <div
                key={t.id}
                className={`side-row ${active ? "active" : ""}`}
                role="button"
                tabIndex={0}
                onClick={() => onOpen(t.id)}
                onKeyDown={(e) => e.key === "Enter" && onOpen(t.id)}
              >
                <div className="art-tile w-11 h-11">
                  {t.hasCover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={coverUrl(t.id, t.coverVersion)} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">🎵</div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div
                    className="text-[13px] font-semibold truncate leading-tight"
                    style={{ color: active ? "#fff" : "rgba(255,255,255,0.9)" }}
                  >
                    {t.title}
                  </div>
                  <div
                    className="text-[11px] truncate mt-0.5"
                    style={{ color: "rgba(255,255,255,0.42)" }}
                  >
                    {t.artist || "—"} · {t.stems.length} stems
                  </div>
                </div>

                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(t.id);
                  }}
                  aria-label={`Delete ${t.title}`}
                  className="row-action"
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>

        <button
          onClick={onStorage}
          className="side-row mt-1 !py-2"
          title="See how much space songs use, delete songs, clear cache"
        >
          <span aria-hidden className="w-9 flex justify-center text-sm" style={{ color: "var(--text-3)" }}>⛁</span>
          <span className="text-xs font-semibold" style={{ color: "var(--text-2)" }}>Storage &amp; cleanup</span>
        </button>
      </div>
    </aside>
  );
}
