"use client";

import { useCallback, useEffect, useState } from "react";
import { StorageInfo, clearCache, coverUrl, deleteTrack, formatBytes, getStorage } from "@/lib/api";

/** Disk usage per song, with delete buttons and a "clear cache" for files
 *  StemStage can regenerate (speed/pitch renders, exports, temp downloads). */
export default function StorageModal({
  open,
  onClose,
  onDeleted,
}: {
  open: boolean;
  onClose: () => void;
  onDeleted: (id: string) => void;
}) {
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null); // track id or "cache"
  const [confirm, setConfirm] = useState<string | null>(null); // track id or "all"
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(() => {
    getStorage()
      .then((i) => {
        setInfo(i);
        setError(null);
      })
      .catch(() => setError("Can't reach the StemStage engine."));
  }, []);

  useEffect(() => {
    if (!open) return;
    setConfirm(null);
    setNote(null);
    load();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, load, onClose]);

  if (!open) return null;

  async function remove(ids: string[]) {
    setBusy(ids.length > 1 ? "all" : ids[0]);
    let freed = 0;
    for (const id of ids) {
      freed += info?.tracks.find((t) => t.id === id)?.bytes ?? 0;
      await deleteTrack(id);
      onDeleted(id);
    }
    setBusy(null);
    setConfirm(null);
    setNote(`Freed ${formatBytes(freed)}.`);
    load();
  }

  async function wipeCache() {
    setBusy("cache");
    try {
      const { freedBytes } = await clearCache();
      setNote(`Freed ${formatBytes(freedBytes)}. Songs and stems are untouched.`);
    } catch {
      setNote("Couldn't clear the cache.");
    }
    setBusy(null);
    load();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6"
      style={{ background: "rgba(0,0,0,0.7)", backdropFilter: "blur(6px)" }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      role="dialog" aria-modal="true" aria-label="Storage">
      <div className="w-full max-w-lg max-h-[85vh] flex flex-col rounded-2xl overflow-hidden animate-fade-up"
        style={{ background: "#121212", border: "1px solid var(--border)", boxShadow: "0 30px 80px rgba(0,0,0,0.7)" }}>
        {/* header */}
        <div className="px-6 pt-5 pb-4" style={{ borderBottom: "1px solid var(--border)" }}>
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl" style={{ fontWeight: 900 }}>Storage</h2>
            <button onClick={onClose} aria-label="Close" className="tbtn w-8 h-8 text-sm">✕</button>
          </div>
          {info && (
            <>
              <p className="text-xs mt-1" style={{ color: "var(--text-3)" }}>
                StemStage is using <b style={{ color: "#fff" }}>{formatBytes(info.totalBytes)}</b> on this computer
                {" · "}{info.tracks.length} song{info.tracks.length === 1 ? "" : "s"}
              </p>
              <div className="flex items-center justify-between gap-3 mt-4 rounded-xl px-4 py-3"
                style={{ background: "rgba(255,255,255,0.05)" }}>
                <div className="text-xs leading-relaxed">
                  <div className="font-semibold text-[13px]">Cache · {formatBytes(info.cacheBytes)}</div>
                  <div style={{ color: "var(--text-3)" }}>
                    Speed/key renders, exported mixes, leftover downloads. Safe to clear; remade when needed.
                  </div>
                </div>
                <button onClick={wipeCache} disabled={busy !== null || info.cacheBytes === 0}
                  className="btn-accent shrink-0 px-4 py-2 text-xs cursor-pointer">
                  {busy === "cache" ? "Clearing…" : "Clear cache"}
                </button>
              </div>
            </>
          )}
          {note && <p className="text-xs mt-3" style={{ color: "var(--accent-2)" }}>{note}</p>}
          {error && <p className="text-xs mt-3" style={{ color: "#ff8a8a" }}>{error}</p>}
        </div>

        {/* songs */}
        <div className="flex-1 overflow-y-auto px-3 py-2">
          {info?.tracks.length === 0 && (
            <p className="text-xs px-3 py-6 text-center" style={{ color: "var(--text-3)" }}>No songs saved.</p>
          )}
          {info?.tracks.map((t) => (
            <div key={t.id} className="flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-white/5">
              <div className="w-10 h-10 rounded-md overflow-hidden shrink-0" style={{ background: "var(--elev)" }}>
                {t.hasCover ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={coverUrl(t.id, t.coverVersion)} alt="" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">🎵</div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[13px] font-semibold truncate">{t.title}</div>
                <div className="text-[11px]" style={{ color: "var(--text-3)" }}>
                  {formatBytes(t.bytes)}{t.cacheBytes > 0 ? ` · ${formatBytes(t.cacheBytes)} cache` : ""}
                </div>
              </div>
              {confirm === t.id ? (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button onClick={() => setConfirm(null)} className="btn-ghost px-3 py-1.5 text-[11px] cursor-pointer">Keep</button>
                  <button onClick={() => remove([t.id])} disabled={busy !== null}
                    className="px-3 py-1.5 text-[11px] rounded-full font-semibold cursor-pointer border-0"
                    style={{ background: "#ef4444", color: "#fff" }}>
                    {busy === t.id ? "Deleting…" : "Delete"}
                  </button>
                </div>
              ) : (
                <button onClick={() => setConfirm(t.id)} className="btn-ghost shrink-0 px-3 py-1.5 text-[11px] cursor-pointer"
                  aria-label={`Delete ${t.title}`}>
                  Delete
                </button>
              )}
            </div>
          ))}
        </div>

        {/* delete all */}
        {info && info.tracks.length > 1 && (
          <div className="px-6 py-3 flex items-center justify-between" style={{ borderTop: "1px solid var(--border)" }}>
            <span className="text-[11px]" style={{ color: "var(--text-3)" }}>
              Deleting a song removes its stems, lyrics and chords. You can split it again later.
            </span>
            {confirm === "all" ? (
              <div className="flex items-center gap-1.5 shrink-0 ml-3">
                <button onClick={() => setConfirm(null)} className="btn-ghost px-3 py-1.5 text-[11px] cursor-pointer">Cancel</button>
                <button onClick={() => remove(info.tracks.map((t) => t.id))} disabled={busy !== null}
                  className="px-3 py-1.5 text-[11px] rounded-full font-semibold cursor-pointer border-0"
                  style={{ background: "#ef4444", color: "#fff" }}>
                  {busy === "all" ? "Deleting…" : `Delete all ${info.tracks.length}`}
                </button>
              </div>
            ) : (
              <button onClick={() => setConfirm("all")} className="shrink-0 ml-3 text-[11px] cursor-pointer bg-transparent border-0"
                style={{ color: "#ff8a8a" }}>
                Delete all songs
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
