"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { LyricsData } from "@/lib/api";

function LyricsControls({
  onToggleRoman,
  showRoman,
  romanizing,
  onRefetch,
  refetching,
  onTranscribe,
  transcribing,
  isAi,
}: {
  onToggleRoman?: () => void;
  showRoman?: boolean;
  romanizing?: boolean;
  onRefetch?: () => void;
  refetching?: boolean;
  onTranscribe?: () => void;
  transcribing?: boolean;
  isAi?: boolean;
}) {
  return (
    <div className="absolute top-1 right-2 z-10 flex items-center gap-1.5">
      {isAi && (
        <span
          className="text-[10px] px-2 py-1 rounded-full"
          style={{ background: "rgba(0,0,0,0.4)", color: "var(--text-3)" }}
          title="Transcribed from the vocal stem by Whisper — may contain mistakes"
        >
          ✦ AI lyrics
        </span>
      )}
      {onTranscribe && !isAi && (
        <button
          onClick={onTranscribe}
          disabled={transcribing}
          title="Transcribe lyrics from the vocal stem with AI (Whisper) — replaces these lyrics"
          className="pill !py-1 !px-3 !text-[11px]"
        >
          {transcribing ? (
            <span className="spin inline-block w-3 h-3 rounded-full border-2 border-current border-t-transparent" />
          ) : (
            "✦ AI"
          )}
        </button>
      )}
      {onToggleRoman && (
        <button
          onClick={onToggleRoman}
          disabled={romanizing}
          title={showRoman ? "Show original script" : "Romanize (Hinglish / Latin script)"}
          className={`pill ${showRoman ? "on" : ""} !py-1 !px-3 !text-[11px]`}
        >
          {romanizing ? (
            <span className="spin inline-block w-3 h-3 rounded-full border-2 border-current border-t-transparent" />
          ) : showRoman ? (
            "Original"
          ) : (
            "अ→A Romanize"
          )}
        </button>
      )}
      {onRefetch && (
        <button
          onClick={onRefetch}
          disabled={refetching}
          title="Refetch lyrics"
          aria-label="Refetch lyrics"
          className="w-8 h-8 rounded-full flex items-center justify-center text-sm cursor-pointer"
          style={{ background: "rgba(0,0,0,0.4)", color: "var(--text-2)", border: "none" }}
        >
          <span className={refetching ? "spin inline-block" : ""} aria-hidden>↻</span>
        </button>
      )}
    </div>
  );
}

/** Static, non-scrolling lyric sheet — used for plain lyrics and for synced
 *  lyrics whose timing belongs to a different (live/remix) version. */
function StaticSheet({
  textLines,
  note,
  controls,
}: {
  textLines: string[];
  note?: string;
  controls: React.ReactNode;
}) {
  return (
    <div className="relative h-full overflow-y-auto px-5 py-2">
      {controls}
      {note && (
        <p
          className="text-[11px] mb-4 mt-1 px-2.5 py-1.5 rounded-full inline-block"
          style={{ background: "rgba(255,255,255,0.1)", color: "var(--text-2)" }}
        >
          {note}
        </p>
      )}
      <div className="pb-6">
        {textLines.map((line, i) => (
          <div
            key={i}
            className="text-lg font-semibold leading-relaxed"
            style={{ color: line.trim() ? "rgba(255,255,255,0.82)" : "transparent" }}
          >
            {line.trim() || "·"}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function LyricsPanel({
  lyrics,
  time,
  onSeek,
  onRefetch,
  refetching = false,
  onToggleRoman,
  showRoman = false,
  romanizing = false,
  onTranscribe,
  transcribing = false,
  transcribeError = null,
}: {
  lyrics: LyricsData | null;
  time: number;
  onSeek: (t: number) => void;
  onRefetch?: () => void;
  refetching?: boolean;
  onToggleRoman?: () => void;
  showRoman?: boolean;
  romanizing?: boolean;
  onTranscribe?: () => void;
  transcribing?: boolean;
  transcribeError?: string | null;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hovering, setHovering] = useState(false);
  const controls = (
    <LyricsControls
      onToggleRoman={onToggleRoman}
      showRoman={showRoman}
      romanizing={romanizing}
      onRefetch={onRefetch}
      refetching={refetching}
      onTranscribe={onTranscribe}
      transcribing={transcribing}
      isAi={lyrics?.source === "whisper"}
    />
  );

  const lines = useMemo(() => (lyrics?.synced && lyrics.lines ? lyrics.lines : []), [lyrics]);
  // Timing is only trustworthy when the match is aligned (default true).
  const scrollable = lines.length > 0 && lyrics?.aligned !== false;

  const activeIdx = useMemo(() => {
    if (!scrollable) return -1;
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].t <= time + 0.15) idx = i;
      else break;
    }
    return idx;
  }, [lines, time, scrollable]);

  // Auto-scroll active line to centre — paused while hovering (Apple Music style).
  useEffect(() => {
    if (!scrollable || hovering || activeIdx < 0) return;
    const container = containerRef.current;
    const el = container?.querySelector<HTMLElement>(`[data-line="${activeIdx}"]`);
    if (container && el) {
      container.scrollTo({
        top: el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2,
        behavior: "smooth",
      });
    }
  }, [activeIdx, hovering, scrollable]);

  // 1. Synced + aligned → the scrolling karaoke view.
  if (scrollable) {
    return (
      <div className="relative h-full">
        {controls}
        <div
          ref={containerRef}
          className="h-full overflow-y-auto px-2 scroll-smooth"
          onMouseEnter={() => setHovering(true)}
          onMouseLeave={() => setHovering(false)}
          style={{
            maskImage:
              "linear-gradient(180deg, transparent 0%, #000 10%, #000 86%, transparent 100%)",
          }}
        >
          <div style={{ height: "38%" }} aria-hidden />
          {lines.map((line, i) => (
            <button
              key={i}
              data-line={i}
              onClick={() => onSeek(line.t)}
              className={`lyric-line ${i === activeIdx ? "active" : i < activeIdx ? "past" : ""}`}
              title="Play from here"
            >
              {line.text || "♪"}
            </button>
          ))}
          <div style={{ height: "42%" }} aria-hidden />
        </div>
      </div>
    );
  }

  // 2. Synced lines but timing is off (live/remix) → static sheet, no scrolling.
  if (lines.length > 0) {
    return (
      <StaticSheet
        textLines={lines.map((l) => l.text)}
        note="This looks like a live/alternate version — timing won't line up, so here's the full lyric sheet."
        controls={controls}
      />
    );
  }

  // 3. Plain (unsynced) lyrics → static sheet.
  if (lyrics?.plain) {
    return (
      <StaticSheet
        textLines={lyrics.plain.split("\n")}
        note="No synced lyrics found — showing the full text."
        controls={controls}
      />
    );
  }

  // 4. Nothing found.
  return (
    <div className="h-full flex flex-col items-center justify-center gap-4">
      <span className="text-3xl" aria-hidden>🎶</span>
      <p className="text-xs" style={{ color: "var(--text-3)" }}>
        No lyrics found for this track.
      </p>
      <div className="flex items-center gap-2">
        {onRefetch && (
          <button onClick={onRefetch} disabled={refetching} className="btn-ghost px-5 py-2.5 text-sm cursor-pointer">
            {refetching ? "Searching…" : "↻ Search again"}
          </button>
        )}
        {onTranscribe && (
          <button onClick={onTranscribe} disabled={transcribing} className="btn-accent px-5 py-2.5 text-sm cursor-pointer">
            {transcribing ? "Listening to the vocals…" : "✦ Transcribe with AI"}
          </button>
        )}
      </div>
      {onTranscribe && (
        <p className="text-[11px] max-w-xs text-center" style={{ color: transcribeError ? "#ff8a8a" : "var(--text-4)" }}>
          {transcribeError ?? "Whisper listens to the isolated vocal stem and writes timed lyrics. Takes ~30–60 s."}
        </p>
      )}
    </div>
  );
}
