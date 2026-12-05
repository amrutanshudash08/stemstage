"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AnalysisData, LyricsData, TrackData, analyzeTrack, coverUrl, exportMix, refetchLyrics,
  romanizeLyrics, stemsZipUrl, transcribeLyrics,
} from "@/lib/api";
import { BeatGrid, useStemPlayer } from "@/hooks/useStemPlayer";
import { ShapeMode, formatTime, shapeShift, transposeChord, transposeKey } from "@/lib/music";
import ShapeControl from "./ShapeControl";
import LyricsPanel from "./LyricsPanel";
import StemLoader from "./StemLoader";
import PracticeBar from "./PracticeBar";
import Timeline from "./Timeline";

export default function Player({ track }: { track: TrackData }) {
  const { meta, chords } = track;
  // Beat grid + sections: computed during processing, or on demand for older tracks.
  const [analysis, setAnalysis] = useState<AnalysisData | null>(track.analysis ?? null);
  const [analyzing, setAnalyzing] = useState(false);
  useEffect(() => {
    setAnalysis(track.analysis ?? null);
    if (track.analysis) return;
    let cancelled = false;
    setAnalyzing(true);
    analyzeTrack(meta.id)
      .then((a) => !cancelled && setAnalysis(a))
      .catch(() => {})
      .finally(() => !cancelled && setAnalyzing(false));
    return () => {
      cancelled = true;
    };
  }, [track, meta.id]);

  const bpm = analysis?.bpm || chords?.bpm || null;
  const grid = useMemo<BeatGrid | null>(() => {
    if (analysis?.beats.length) {
      return { beats: analysis.beats, downbeats: analysis.downbeats, bpm };
    }
    if (!bpm || !meta.duration) return null;
    // No beat tracking yet → even grid from the tempo.
    const step = 60 / bpm;
    const beats = Array.from({ length: Math.floor(meta.duration / step) }, (_, i) => +(i * step).toFixed(3));
    return { beats, downbeats: beats.filter((_, i) => i % 4 === 0), bpm };
  }, [analysis, bpm, meta.duration]);

  const {
    ready, error, playing, countingIn, time, duration, transpose, speed, masterVolume, stemState, peaks,
    loop, loopOn, metronome, countIn, quality, clickSettings, setClickSettings, previewClick,
    play, pause, seek, setTranspose, setSpeed, setMasterVolume, updateStem,
    setLoop, setLoopOn, setMetronome, setCountIn,
  } = useStemPlayer(meta.id, meta.stems, grid);

  const [showLyrics, setShowLyrics] = useState(true);
  // Capo / keyboard-transpose: chords shown as the shapes to play.
  const [shapeMode, setShapeMode] = useState<ShapeMode>({ kind: "none", amount: 0 });
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  // Lyrics are refetchable/translatable in place, so keep them in local state.
  const [lyrics, setLyrics] = useState<LyricsData | null>(track.lyrics);
  const [refetching, setRefetching] = useState(false);
  const [romanized, setRomanized] = useState<LyricsData | null>(null);
  const [showRoman, setShowRoman] = useState(false);
  const [romanizing, setRomanizing] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [lyricsError, setLyricsError] = useState<string | null>(null);
  const seekbarRef = useRef<HTMLDivElement>(null);

  // Reset lyrics/romanization when the song changes (Player isn't remounted).
  useEffect(() => {
    setLyrics(track.lyrics);
    setShapeMode({ kind: "none", amount: 0 });
    setRomanized(null);
    setShowRoman(false);
  }, [track]);

  async function handleRefetchLyrics() {
    if (refetching) return;
    setRefetching(true);
    try {
      setLyrics(await refetchLyrics(meta.id));
      setRomanized(null);        // original changed → drop stale romanization
      setShowRoman(false);
    } catch {
      /* leave existing lyrics as-is */
    } finally {
      setRefetching(false);
    }
  }

  async function handleTranscribe() {
    if (transcribing) return;
    setTranscribing(true);
    setLyricsError(null);
    try {
      setLyrics(await transcribeLyrics(meta.id));
      setRomanized(null);
      setShowRoman(false);
    } catch (e) {
      setLyricsError(e instanceof Error ? e.message : "Transcription failed");
    } finally {
      setTranscribing(false);
    }
  }

  async function handleToggleRoman() {
    if (showRoman) {
      setShowRoman(false);
      return;
    }
    if (romanized) {
      setShowRoman(true);
      return;
    }
    setRomanizing(true);
    try {
      setRomanized(await romanizeLyrics(meta.id));
      setShowRoman(true);
    } catch {
      /* stay on original */
    } finally {
      setRomanizing(false);
    }
  }

  const hasLyrics = !!(lyrics?.lines?.length || lyrics?.plain);
  const displayLyrics = showRoman && romanized ? romanized : lyrics;

  const shift = shapeShift(transpose, shapeMode);
  const shapesActive = shift !== transpose;
  const currentSeg = useMemo(
    () => chords?.chords.find((c) => c.start <= time && time < c.end && c.chord !== "N") ?? null,
    [chords, time]
  );
  const currentChord = currentSeg ? transposeChord(currentSeg.chord, shift) : null;
  const soundingChord = currentSeg ? transposeChord(currentSeg.chord, transpose) : null;
  const shapeLabel = shapeMode.kind === "capo"
    ? `capo ${shapeMode.amount}`
    : `keys ${shapeMode.amount > 0 ? "+" : ""}${shapeMode.amount}`;

  const sections = analysis?.sections ?? null;
  const currentSection = sections?.find((s) => s.start <= time && time < s.end) ?? null;

  function goToEnd() {
    pause();
    seek(duration);
  }

  function toggleLoop() {
    if (loopOn) return setLoopOn(false);
    if (loop) return setLoopOn(true);
    // nothing set yet → loop the section you're in (or the next 8 s)
    if (currentSection) setLoop({ a: currentSection.start, b: currentSection.end }, true);
    else setLoop({ a: time, b: Math.min(duration, time + 8) }, true);
  }
  function setLoopA() {
    const b = loop && loop.b > time + 0.25 ? loop.b : Math.min(duration, time + 8);
    setLoop({ a: time, b }, true);
  }
  function setLoopB() {
    const a = loop && loop.a < time - 0.25 ? loop.a : Math.max(0, time - 8);
    setLoop({ a, b: time }, true);
  }

  // Keyboard: Space play/pause · L loop · M click · [ ] loop points · , . speed · ←/→ 5 s
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || e.ctrlKey || e.metaKey || e.altKey) return;
      const actions: Record<string, () => void> = {
        Space: () => (playing ? pause() : void play()),
        KeyL: toggleLoop,
        KeyM: () => setMetronome(!metronome),
        BracketLeft: setLoopA,
        BracketRight: setLoopB,
        Comma: () => setSpeed(speed - 0.05),
        Period: () => setSpeed(speed + 0.05),
        ArrowLeft: () => seek(time - 5),
        ArrowRight: () => seek(time + 5),
        Home: () => seek(0),
        End: goToEnd,
      };
      const fn = actions[e.code];
      if (!fn) return;
      e.preventDefault();
      fn();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function handleSeekClick(e: React.MouseEvent) {
    const bar = seekbarRef.current;
    if (!bar || !duration) return;
    const rect = bar.getBoundingClientRect();
    seek(((e.clientX - rect.left) / rect.width) * duration);
  }

  async function handleDownload() {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      // Bake in what you hear: fader levels with mute/solo applied.
      const anySolo = Object.values(stemState).some((s) => s.solo);
      const gains: Record<string, number> = {};
      const pans: Record<string, number> = {};
      for (const [name, s] of Object.entries(stemState)) {
        const audible = anySolo ? s.solo : !s.muted;
        gains[name] = audible ? s.volume : 0;
        pans[name] = s.pan;
      }
      const { blob, filename } = await exportMix(meta.id, gains, transpose, speed, pans);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : "Export failed");
    } finally {
      setExporting(false);
    }
  }

  if (error) {
    return (
      <div className="panel h-full flex items-center justify-center">
        <div className="text-center max-w-md px-8">
          <div className="text-3xl mb-3">⚠️</div>
          <p className="text-sm" style={{ color: "var(--text-2)" }}>{error}</p>
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="panel h-full flex flex-col items-center justify-center">
        <StemLoader
          coverSrc={meta.hasCover ? coverUrl(meta.id, meta.coverVersion) : null}
          caption="Loading stems"
          sub={meta.title}
        />
      </div>
    );
  }

  const pct = duration ? (time / duration) * 100 : 0;

  return (
    <>
      {/* ── main stage ─────────────────────────────────────── */}
      <div className="panel h-full relative overflow-hidden">
        {/* blurred cover backdrop */}
        {meta.hasCover && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={coverUrl(meta.id, meta.coverVersion)}
            alt=""
            aria-hidden
            className="absolute inset-0 w-full h-full object-cover"
            style={{ filter: "blur(90px) saturate(140%)", transform: "scale(1.3)", opacity: 0.22 }}
          />
        )}
        <div
          className="absolute inset-0"
          style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.2), rgba(18,18,18,0.9) 60%)" }}
          aria-hidden
        />

        <div className="relative z-10 h-full flex flex-col">
          {/* header: identity · current chord · lyrics toggle */}
          <div className="flex items-center gap-4 px-5 pt-4">
            <div className="w-16 h-16 rounded-lg overflow-hidden shrink-0"
              style={{ background: "var(--elev)", boxShadow: "0 12px 30px -8px rgba(0,0,0,0.7)" }}>
              {meta.hasCover ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={coverUrl(meta.id, meta.coverVersion)} alt="" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-2xl">🎵</div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="font-display text-xl leading-tight truncate" style={{ fontWeight: 800 }}>
                {meta.title}
              </h1>
              <div className="flex items-center gap-1.5 text-[10px] mt-1.5 min-w-0">
                <span className="text-xs truncate mr-1" style={{ color: "var(--text-2)" }}>
                  {meta.artist || "Unknown artist"}
                </span>
                {chords?.key && (
                  <span className="px-2 py-0.5 rounded-full font-semibold" style={{ background: "rgba(255,255,255,0.12)" }}>
                    {transposeKey(chords.key, transpose)}
                    {transpose !== 0 && <span style={{ color: "var(--text-3)" }}> (was {chords.key})</span>}
                  </span>
                )}
                {chords?.key && shapesActive && (
                  <span className="px-2 py-0.5 rounded-full font-semibold"
                    style={{ background: "rgba(30,215,96,0.15)", color: "var(--accent-2)" }}>
                    play in {transposeKey(chords.key, shift)} · {shapeLabel}
                  </span>
                )}
                {bpm && <span className="px-2 py-0.5 rounded-full font-semibold" style={{ background: "rgba(255,255,255,0.12)" }}>{Math.round(bpm)} bpm</span>}
                <span className="px-2 py-0.5 rounded-full font-semibold" style={{ background: "rgba(255,255,255,0.12)" }}>{meta.stems.length} stems</span>
                {meta.sourceTitle && (meta.source === "soundcloud" || meta.provider !== "youtube") && (
                  <span className="text-[10px] truncate ml-1" style={{ color: "rgba(255,255,255,0.4)" }}
                    title={meta.sourceTitle}>
                    {meta.source === "upload"
                      ? `From your file: “${meta.sourceTitle}”`
                      : `Audio via ${meta.source === "soundcloud" ? "SoundCloud" : "YouTube"}: “${meta.sourceTitle}”`}
                  </span>
                )}
              </div>
            </div>
            {chords && (
              <div className="shrink-0 flex flex-col items-center justify-center rounded-xl px-5 py-1.5 min-w-[96px]"
                style={{ background: "rgba(0,0,0,0.35)", border: "1px solid rgba(255,255,255,0.06)" }}>
                <span className="text-[9px] uppercase tracking-[0.2em]"
                  style={{ color: shapesActive ? "var(--accent-2)" : "var(--text-3)" }}>
                  {shapesActive ? `Play · ${shapeLabel}` : "Chord"}
                </span>
                <span className="font-display text-3xl leading-none mt-0.5" style={{ fontWeight: 900 }}>
                  {currentChord ?? "—"}
                </span>
                {shapesActive && soundingChord && (
                  <span className="text-[10px] mt-0.5" style={{ color: "var(--text-3)" }}>sounds {soundingChord}</span>
                )}
              </div>
            )}
          </div>

          {/* practice controls */}
          <div className="flex items-center justify-between gap-3 px-5 pt-3">
            <PracticeBar
              speed={speed}
              onSpeed={setSpeed}
              loopOn={loopOn}
              onLoopToggle={toggleLoop}
              onSetA={setLoopA}
              onSetB={setLoopB}
              metronome={metronome}
              onMetronome={setMetronome}
              countIn={countIn}
              onCountIn={setCountIn}
              countingIn={countingIn}
              quality={quality}
              clickSettings={clickSettings}
              onClickSettings={setClickSettings}
              onPreviewClick={previewClick}
              bpm={bpm}
            />
            <div className="flex items-center gap-2 shrink-0">
              {chords && (
                <ShapeControl mode={shapeMode} onChange={setShapeMode} chords={chords.chords} transpose={transpose} />
              )}
              <button className={`pill ${showLyrics ? "on" : ""}`} onClick={() => setShowLyrics((v) => !v)}>
                Lyrics
              </button>
            </div>
          </div>

          {/* timeline (+ lyrics) */}
          <div className="flex-1 min-h-0 flex gap-4 px-5 pb-5 pt-3">
            <div className="flex-1 min-w-0 min-h-0">
              <Timeline
                stems={meta.stems}
                stemState={stemState}
                peaks={peaks}
                duration={duration}
                time={time}
                playing={playing}
                chords={chords?.chords ?? null}
                transpose={shift}
                chordLabel={shapesActive ? shapeLabel : transpose ? `${transpose > 0 ? "+" : ""}${transpose}` : ""}
                sections={sections}
                loop={loop}
                loopOn={loopOn}
                analyzing={analyzing}
                onSeek={seek}
                onLoop={setLoop}
                onStemChange={updateStem}
              />
            </div>
            {showLyrics && (
              <div className="w-[340px] shrink-0 min-h-0 rounded-xl overflow-hidden pt-2"
                style={{ background: "rgba(0,0,0,0.25)", border: "1px solid rgba(255,255,255,0.06)" }}>
                <LyricsPanel
                  lyrics={displayLyrics}
                  time={time}
                  onSeek={seek}
                  onRefetch={handleRefetchLyrics}
                  refetching={refetching}
                  onToggleRoman={hasLyrics ? handleToggleRoman : undefined}
                  showRoman={showRoman}
                  romanizing={romanizing}
                  onTranscribe={meta.stems.includes("vocals") ? handleTranscribe : undefined}
                  transcribing={transcribing}
                  transcribeError={lyricsError}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── now-playing bar ────────────────────────────────── */}
      <div
        className="fixed bottom-0 left-0 right-0 z-30 grid grid-cols-[1fr_auto_1fr] items-center gap-4 px-4"
        style={{ height: 88, background: "#000", borderTop: "1px solid var(--border)" }}
      >
        {/* left: identity */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-14 h-14 rounded-md overflow-hidden shrink-0" style={{ background: "var(--elev)" }}>
            {meta.hasCover ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={coverUrl(meta.id, meta.coverVersion)} alt="" className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center">🎵</div>
            )}
          </div>
          <div className="min-w-0 hidden sm:block">
            <div className="text-sm font-semibold truncate">{meta.title}</div>
            <div className="text-xs truncate" style={{ color: "var(--text-3)" }}>
              {meta.artist || "—"}
            </div>
          </div>
        </div>

        {/* center: transport */}
        <div className="flex flex-col items-center gap-1.5 w-[36rem] max-w-[46vw]">
          <div className="flex items-center gap-4">
            <button onClick={() => seek(0)} aria-label="Go to start" title="Go to start (Home)" className="tbtn w-8 h-8">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <rect x="4" y="4" width="3" height="16" rx="1" /><path d="M20 5v14L9 12z" />
              </svg>
            </button>
            <button onClick={() => seek(Math.max(0, time - 10))} aria-label="Back 10 seconds" className="tbtn w-8 h-8 text-[11px] font-bold">
              −10
            </button>
            <button
              onClick={playing ? pause : play}
              aria-label={playing ? "Pause" : "Play"}
              className="tbtn tbtn--play w-10 h-10 text-sm"
            >
              {playing ? "❚❚" : "▶"}
            </button>
            <button onClick={() => seek(Math.min(duration, time + 10))} aria-label="Forward 10 seconds" className="tbtn w-8 h-8 text-[11px] font-bold">
              +10
            </button>
            <button onClick={goToEnd} aria-label="Go to end" title="Go to end (End)" className="tbtn w-8 h-8">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <path d="M4 5v14l11-7z" /><rect x="17" y="4" width="3" height="16" rx="1" />
              </svg>
            </button>
          </div>
          <div className="flex items-center gap-2 w-full">
            <span className="text-[10px] tabular-nums w-9 text-right" style={{ color: "var(--text-3)" }}>
              {formatTime(time)}
            </span>
            <div ref={seekbarRef} className="seekbar flex-1 relative" onClick={handleSeekClick}>
              {loop && (
                <div
                  className="absolute top-0 bottom-0 pointer-events-none rounded-full"
                  style={{
                    left: `${(loop.a / (duration || 1)) * 100}%`,
                    width: `${((loop.b - loop.a) / (duration || 1)) * 100}%`,
                    background: loopOn ? "rgba(30,215,96,0.45)" : "rgba(255,255,255,0.18)",
                  }}
                />
              )}
              <div className="seekbar__fill" style={{ width: `${pct}%` }} />
              <div className="seekbar__head" style={{ left: `${pct}%` }} />
            </div>
            <span className="text-[10px] tabular-nums w-9" style={{ color: "var(--text-3)" }}>
              {formatTime(duration)}
            </span>
          </div>
        </div>

        {/* right: transpose · download · volume */}
        <div className="flex items-center justify-end gap-3">
          {/* transpose */}
          <div
            className="flex items-center gap-0.5 rounded-full px-1.5 py-1"
            style={{ background: "var(--panel-2)" }}
            title="Transpose (semitones)"
          >
            <button
              onClick={() => setTranspose(transpose - 1)}
              disabled={transpose <= -6}
              aria-label="Transpose down"
              className="tbtn w-6 h-6 text-sm"
            >
              −
            </button>
            <span
              className="w-8 text-center text-xs font-bold tabular-nums"
              style={{ color: transpose === 0 ? "var(--text-3)" : "var(--accent-2)" }}
            >
              {transpose > 0 ? `+${transpose}` : transpose}
            </span>
            <button
              onClick={() => setTranspose(transpose + 1)}
              disabled={transpose >= 6}
              aria-label="Transpose up"
              className="tbtn w-6 h-6 text-sm"
            >
              +
            </button>
          </div>

          {/* download mix */}
          <button
            onClick={handleDownload}
            disabled={exporting}
            aria-label="Download this mix"
            title={exportError ?? "Download MP3 of this mix (faders + transpose baked in)"}
            className="btn-accent flex items-center gap-1.5 px-4 py-2 text-xs cursor-pointer"
          >
            {exporting ? (
              <span className="spin inline-block w-3.5 h-3.5 rounded-full border-2 border-black/30" style={{ borderTopColor: "#000" }} />
            ) : (
              <span aria-hidden>⤓</span>
            )}
            {exporting ? "Rendering…" : "Download mix"}
          </button>
          <a
            href={stemsZipUrl(meta.id)}
            download
            className="btn-ghost px-3 py-2 text-xs"
            title="Download every stem separately (zip)"
          >
            Stems
          </a>

          {/* master volume */}
          <div className="hidden lg:flex items-center gap-2 w-32" title="Playback volume">
            <span aria-hidden className="text-xs" style={{ color: "var(--text-3)" }}>
              {masterVolume === 0 ? "🔇" : "🔊"}
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(masterVolume * 100)}
              onChange={(e) => setMasterVolume(Number(e.target.value) / 100)}
              className="fader"
              style={{ ["--fill" as string]: `${Math.round(masterVolume * 100)}%` }}
              aria-label="Master volume"
            />
          </div>
        </div>
      </div>
    </>
  );
}
