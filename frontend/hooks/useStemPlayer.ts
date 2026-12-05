"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as Tone from "tone";
import { renderStems, renderedStemUrl, stemUrl } from "@/lib/api";
import { ClickSoundId, ClickVoice, makeClickVoice } from "@/lib/clickSounds";

// Dev console access: window.Tone
if (typeof window !== "undefined") {
  (window as unknown as { Tone: typeof Tone }).Tone = Tone;
}

export interface StemState {
  volume: number; // 0..1
  pan: number;    // -1 (left) .. 1 (right)
  muted: boolean;
  solo: boolean;
}

/** Waveform detail: peak buckets per second of audio (fine enough for a 15 s zoom). */
export const PEAK_RATE = 100;

export interface LoopRange {
  a: number;
  b: number;
}

export interface BeatGrid {
  beats: number[];      // song-time seconds
  downbeats: number[];  // subset of beats
  bpm: number | null;
}

interface Engine {
  players: Record<string, Tone.Player>;
  originals: Record<string, Tone.ToneAudioBuffer>; // as split, 1× speed, no transpose
  hq: Record<string, Tone.ToneAudioBuffer> | null;  // Rubber Band render currently loaded
  gains: Record<string, Tone.Gain>;
  panners: Record<string, Tone.Panner>;
  master: Tone.Gain;
  pitchShift: Tone.PitchShift;
  click: ClickVoice;
  clickGain: Tone.Gain;
  duration: number;
}

/** "live" = original stems with browser pitch correction (instant, a bit grainy);
 *  "rendering" = studio-quality version on its way; "hq" = Rubber Band stems playing. */
export type QualityState = "original" | "live" | "rendering" | "hq";

export interface ClickSettings {
  sound: ClickSoundId;
  volume: number;   // 0..1
  accent: boolean;  // different sound on beat 1
}
const CLICK_DEFAULTS: ClickSettings = { sound: "beep", volume: 0.8, accent: true };

function loadClickSettings(): ClickSettings {
  try {
    return { ...CLICK_DEFAULTS, ...JSON.parse(localStorage.getItem("stemstage_click") || "{}") };
  } catch {
    return CLICK_DEFAULTS;
  }
}

export const SPEED_MIN = 0.5;
export const SPEED_MAX = 1.5;
const LOOKAHEAD = 0.12;   // seconds of audio scheduled ahead by the scheduler
const TICK_MS = 25;

/**
 * Multi-stem player with its own song clock (Tone.Transport can't follow
 * playbackRate changes):
 *   Player(stem) → Gain(stem) → master Gain → [PitchShift] → speakers
 *   click Synth → speakers (never pitch-shifted)
 *
 * Speed changes the players' playbackRate; PitchShift cancels the resulting
 * pitch change and applies any transpose on top. Bypassed when the net shift
 * is 0 so normal playback stays pristine.
 *
 * Song position = anchorSong + (ctx.currentTime − anchorCtx) × rate. Every
 * play / seek / speed change / loop wrap re-anchors.
 */
export function useStemPlayer(trackId: string | null, stems: string[], grid: BeatGrid | null) {
  const engineRef = useRef<Engine | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [countingIn, setCountingIn] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [transpose, setTransposeState] = useState(0);
  const [speed, setSpeedState] = useState(1);
  const [masterVolume, setMasterVolumeState] = useState(1);
  const [stemState, setStemState] = useState<Record<string, StemState>>({});
  const [peaks, setPeaks] = useState<Record<string, Float32Array>>({});
  const [loop, setLoopState] = useState<LoopRange | null>(null);
  const [loopOn, setLoopOnState] = useState(false);
  const [metronome, setMetronomeState] = useState(false);
  const [countIn, setCountInState] = useState(false);
  const [quality, setQuality] = useState<QualityState>("original");
  const [clickSettings, setClickSettingsState] = useState<ClickSettings>(CLICK_DEFAULTS);
  const clickRef = useRef<ClickSettings>(CLICK_DEFAULTS);
  // read the saved choice once on the client
  useEffect(() => {
    const saved = loadClickSettings();
    clickRef.current = saved;
    setClickSettingsState(saved);
  }, []);

  // Clock + scheduler state lives in refs (read every 25 ms, no re-renders).
  const clk = useRef({
    playing: false,
    anchorSong: 0,
    anchorCtx: 0,
    rate: 1,
    transpose: 0,
    scheduledUntil: 0,      // ctx time up to which clicks/loop are scheduled
    countInClicks: [] as { t: number; accent: boolean }[],
    loop: null as LoopRange | null,
    loopOn: false,
    metronome: false,
    countIn: false,
    hqActive: false,        // buffers are pre-rendered for exactly (rate, transpose)
    renderSeq: 0,           // newest render request (older ones are ignored)
  });
  const gridRef = useRef<BeatGrid | null>(grid);
  useEffect(() => {
    gridRef.current = grid;
  }, [grid]);

  const ctxNow = () => Tone.getContext().rawContext.currentTime;

  const songTime = useCallback(() => {
    const c = clk.current;
    if (!c.playing) return c.anchorSong;
    return c.anchorSong + Math.max(0, ctxNow() - c.anchorCtx) * c.rate;
  }, []);

  // ---- build / teardown ----------------------------------------------
  useEffect(() => {
    if (!trackId || stems.length === 0) return;
    let cancelled = false;
    setReady(false);
    setError(null);
    setPlaying(false);
    setCountingIn(false);
    setTime(0);
    setTransposeState(0);
    setSpeedState(1);
    setLoopState(null);
    setLoopOnState(false);
    setQuality("original");
    const c = clk.current;
    Object.assign(c, {
      playing: false, anchorSong: 0, anchorCtx: 0, rate: 1, transpose: 0,
      scheduledUntil: 0, countInClicks: [], loop: null, loopOn: false,
      hqActive: false, renderSeq: c.renderSeq + 1,
    });

    const master = new Tone.Gain(1);
    const pitchShift = new Tone.PitchShift({ pitch: 0, windowSize: 0.1 });
    master.toDestination(); // bypass path (no net pitch shift)
    const clickGain = new Tone.Gain(clickRef.current.volume).toDestination();
    const click = makeClickVoice(clickRef.current.sound, clickGain);

    const players: Record<string, Tone.Player> = {};
    const gains: Record<string, Tone.Gain> = {};
    const panners: Record<string, Tone.Panner> = {};
    for (const name of stems) {
      const panner = new Tone.Panner(0).connect(master);
      const gain = new Tone.Gain(1).connect(panner);
      const player = new Tone.Player({ url: stemUrl(trackId, name) });
      player.connect(gain);
      players[name] = player;
      gains[name] = gain;
      panners[name] = panner;
    }

    Tone.loaded()
      .then(() => {
        if (cancelled) return;
        let dur = 0;
        for (const name of stems) dur = Math.max(dur, players[name].buffer.duration);
        const originals = Object.fromEntries(stems.map((s) => [s, players[s].buffer]));
        engineRef.current = {
          players, originals, hq: null, gains, panners, master, pitchShift, click, clickGain, duration: dur,
        };
        setDuration(dur);
        setStemState(
          Object.fromEntries(stems.map((s) => [s, { volume: 1, pan: 0, muted: false, solo: false }]))
        );
        setPeaks(Object.fromEntries(stems.map((s) => [s, computePeaks(players[s].buffer, dur)])));
        setReady(true);
      })
      .catch((e) => {
        if (!cancelled) setError(`Failed to load stems: ${e?.message ?? e}`);
      });

    return () => {
      cancelled = true;
      c.playing = false;
      const all = [
        ...Object.values(players), ...Object.values(gains), ...Object.values(panners),
        master, pitchShift, clickGain,
      ];
      (engineRef.current?.click ?? click).dispose();
      for (const node of all) {
        try {
          if (node instanceof Tone.Player) node.stop();
        } catch {}
        node.dispose();
      }
      const hq = engineRef.current?.hq;
      if (hq) Object.values(hq).forEach((b) => b.dispose());
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackId, stems.join(",")]);

  // ---- low-level player control ---------------------------------------
  const startPlayersAt = useCallback((when: number, offset: number) => {
    const eng = engineRef.current;
    if (!eng) return;
    const c = clk.current;
    // Rendered stems are already stretched: play at 1× from the stretched
    // position. Originals play at the speed rate from the song position.
    const rate = c.hqActive ? 1 : c.rate;
    const off = c.hqActive ? offset / c.rate : offset;
    for (const p of Object.values(eng.players)) {
      p.playbackRate = rate;
      if (off >= p.buffer.duration - 0.01) {
        p.stop(when); // this stem has already ended at that point
        continue;
      }
      try {
        p.start(when, off); // restarts in place if already playing (gapless loop wrap)
      } catch {
        // a start is already pending at exactly `when` (e.g. seek during count-in)
        p.stop();
        p.start(when, off);
      }
    }
  }, []);

  const stopPlayers = useCallback(() => {
    const eng = engineRef.current;
    if (!eng) return;
    // stop() also cancels starts scheduled in the future (pause during count-in)
    for (const p of Object.values(eng.players)) {
      try {
        p.stop();
      } catch {}
    }
  }, []);

  // ---- pitch routing (transpose + speed compensation) -------------------
  const applyPitch = useCallback(() => {
    const eng = engineRef.current;
    if (!eng) return;
    const { transpose: tr, rate, hqActive } = clk.current;
    const net = hqActive ? 0 : tr - 12 * Math.log2(rate);
    eng.master.disconnect();
    eng.pitchShift.disconnect();
    if (Math.abs(net) < 0.01) {
      eng.master.toDestination();
    } else {
      eng.pitchShift.pitch = net;
      eng.master.connect(eng.pitchShift);
      eng.pitchShift.toDestination();
    }
  }, []);

  // ---- studio-quality renders ---------------------------------------------
  /** Swap every player to `bufs` (hq = rendered for the current setting),
   *  continuing seamlessly from the current song position. */
  const swapBuffers = useCallback(
    (bufs: Record<string, Tone.ToneAudioBuffer>, hq: boolean) => {
      const eng = engineRef.current;
      if (!eng) return;
      const c = clk.current;
      const pos = songTime();
      const wasPlaying = c.playing && !c.countInClicks.length;
      if (wasPlaying) for (const p of Object.values(eng.players)) p.stop();
      for (const [name, p] of Object.entries(eng.players)) if (bufs[name]) p.buffer = bufs[name];
      c.hqActive = hq;
      applyPitch();
      if (wasPlaying) {
        const at = ctxNow() + 0.03;
        c.anchorSong = pos;
        c.anchorCtx = at;
        c.scheduledUntil = at;
        startPlayersAt(at, pos);
      } else if (c.playing) {
        startPlayersAt(c.anchorCtx, c.anchorSong); // during a count-in
      } else {
        c.anchorSong = pos;
      }
    },
    [songTime, applyPitch, startPlayersAt]
  );

  /** Back to the original stems (before changing speed/transpose live). */
  const revertToOriginals = useCallback(() => {
    const eng = engineRef.current;
    if (!eng || !clk.current.hqActive) return;
    const old = eng.hq;
    swapBuffers(eng.originals, false);
    eng.hq = null;
    if (old) setTimeout(() => Object.values(old).forEach((b) => b.dispose()), 500);
  }, [swapBuffers]);

  const renderTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Debounced: once speed/transpose settle, fetch Rubber Band stems and swap. */
  const requestRender = useCallback(() => {
    const c = clk.current;
    const seq = ++c.renderSeq;
    if (renderTimer.current) clearTimeout(renderTimer.current);
    if (Math.abs(c.rate - 1) < 0.001 && c.transpose === 0) {
      setQuality("original");
      return;
    }
    setQuality("live");
    renderTimer.current = setTimeout(async () => {
      if (!trackId || seq !== c.renderSeq) return;
      const want = { rate: c.rate, transpose: c.transpose };
      setQuality("rendering");
      try {
        const { variant } = await renderStems(trackId, want.rate, want.transpose);
        const bufs = await Promise.all(
          stems.map((s) => new Tone.ToneAudioBuffer().load(renderedStemUrl(trackId, variant, s)))
        );
        const eng = engineRef.current;
        if (!eng || seq !== c.renderSeq || c.rate !== want.rate || c.transpose !== want.transpose) {
          bufs.forEach((b) => b.dispose());
          return;
        }
        const map = Object.fromEntries(stems.map((s, i) => [s, bufs[i]]));
        const old = eng.hq;
        eng.hq = map;
        swapBuffers(map, true);
        if (old) setTimeout(() => Object.values(old).forEach((b) => b.dispose()), 500);
        setQuality("hq");
      } catch {
        if (seq === c.renderSeq) setQuality("live"); // keep the live version
      }
    }, 700);
  }, [trackId, stems, swapBuffers]);

  // ---- scheduler: clicks, loop wrap, end of song -------------------------
  const scheduleClicks = useCallback((from: number, to: number) => {
    const eng = engineRef.current;
    const c = clk.current;
    if (!eng || to <= from) return;
    // count-in clicks are absolute ctx times
    for (const ci of c.countInClicks) {
      if (ci.t > from && ci.t <= to) {
        eng.click.play(ci.t, ci.accent && clickRef.current.accent);
      }
    }
    if (!c.metronome) return;
    const g = gridRef.current;
    if (!g || g.beats.length === 0) return;
    // map song-time beats into ctx time with the current anchor
    const songFrom = c.anchorSong + (from - c.anchorCtx) * c.rate;
    const songTo = c.anchorSong + (to - c.anchorCtx) * c.rate;
    const down = new Set(g.downbeats.map((t) => t.toFixed(3)));
    for (const bt of g.beats) {
      if (bt <= songFrom) continue;
      if (bt > songTo) break;
      if (bt < c.anchorSong) continue; // before the playback start point
      const at = c.anchorCtx + (bt - c.anchorSong) / c.rate;
      eng.click.play(at, clickRef.current.accent && down.has(bt.toFixed(3)));
    }
  }, []);

  useEffect(() => {
    if (!ready) return;
    const id = setInterval(() => {
      const c = clk.current;
      const eng = engineRef.current;
      if (!c.playing || !eng) return;
      const now = ctxNow();
      const horizon = now + LOOKAHEAD;
      let from = Math.max(c.scheduledUntil, now);

      if (c.countInClicks.length && now >= c.anchorCtx) {
        c.countInClicks = [];
        setCountingIn(false);
      }

      // Loop wrap: schedule the jump back to A sample-accurately at B.
      if (c.loopOn && c.loop) {
        const { a, b } = c.loop;
        const tB = c.anchorCtx + (b - c.anchorSong) / c.rate;
        if (tB <= horizon) {
          const at = Math.max(tB, now + 0.005);
          scheduleClicks(from, at);
          startPlayersAt(at, a);
          c.anchorSong = a;
          c.anchorCtx = at;
          from = at;
        }
      }

      scheduleClicks(from, horizon);
      c.scheduledUntil = horizon;

      // End of song (no loop) → stop and rewind.
      if (songTime() >= eng.duration - 0.05) {
        stopPlayers();
        c.playing = false;
        c.anchorSong = 0;
        setPlaying(false);
        setTime(0);
      }
    }, TICK_MS);
    return () => clearInterval(id);
  }, [ready, scheduleClicks, startPlayersAt, stopPlayers, songTime]);

  // ---- UI clock -----------------------------------------------------------
  // rAF for smoothness + interval fallback so time keeps flowing when the
  // tab isn't painting (hidden window, background tab).
  useEffect(() => {
    if (!ready) return;
    let raf = 0;
    let last = -1;
    const read = () => {
      const t = songTime();
      if (Math.abs(t - last) > 0.04) {
        last = t;
        setTime(t);
      }
    };
    const tick = () => {
      read();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const interval = setInterval(read, 250);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(interval);
    };
  }, [ready, songTime]);

  // ---- gain application ---------------------------------------------------
  const applyGains = useCallback((state: Record<string, StemState>) => {
    const eng = engineRef.current;
    if (!eng) return;
    const anySolo = Object.values(state).some((s) => s.solo);
    for (const [name, s] of Object.entries(state)) {
      const audible = anySolo ? s.solo : !s.muted;
      eng.gains[name]?.gain.rampTo(audible ? s.volume : 0, 0.06);
      eng.panners[name]?.pan.rampTo(s.pan, 0.06);
    }
  }, []);

  const updateStem = useCallback(
    (name: string, patch: Partial<StemState>) => {
      setStemState((prev) => {
        const next = { ...prev, [name]: { ...prev[name], ...patch } };
        applyGains(next);
        return next;
      });
    },
    [applyGains]
  );

  // ---- transport -----------------------------------------------------------
  const play = useCallback(async () => {
    const eng = engineRef.current;
    if (!eng || clk.current.playing) return;
    await Tone.start();
    const c = clk.current;
    let pos = c.anchorSong;
    if (pos >= eng.duration - 0.1) pos = 0;
    // Inside an active loop? Fine. Outside it → start from A.
    if (c.loopOn && c.loop && (pos < c.loop.a || pos >= c.loop.b)) pos = c.loop.a;

    const now = ctxNow();
    let start = now + 0.05;
    c.countInClicks = [];
    if (c.countIn) {
      const bpm = gridRef.current?.bpm || 100;
      const beat = 60 / bpm / c.rate;
      for (let i = 0; i < 4; i++) c.countInClicks.push({ t: start + i * beat, accent: i === 0 });
      start += 4 * beat;
      setCountingIn(true);
    }
    c.anchorSong = pos;
    c.anchorCtx = start;
    c.scheduledUntil = now;
    c.playing = true;
    startPlayersAt(start, pos);
    setPlaying(true);
  }, [startPlayersAt]);

  const pause = useCallback(() => {
    const c = clk.current;
    if (!c.playing) return;
    c.anchorSong = songTime();
    c.playing = false;
    c.countInClicks = [];
    stopPlayers();
    engineRef.current?.click.silence();
    setPlaying(false);
    setCountingIn(false);
    setTime(c.anchorSong);
  }, [songTime, stopPlayers]);

  const seek = useCallback(
    (t: number) => {
      const eng = engineRef.current;
      const c = clk.current;
      const clamped = Math.max(0, Math.min(t, (eng?.duration ?? t) - 0.1));
      if (c.playing && !c.countInClicks.length) {
        const at = ctxNow() + 0.03;
        c.anchorSong = clamped;
        c.anchorCtx = at;
        c.scheduledUntil = at;
        startPlayersAt(at, clamped);
      } else {
        c.anchorSong = clamped;
        if (c.playing) startPlayersAt(c.anchorCtx, clamped); // during count-in
      }
      setTime(clamped);
    },
    [startPlayersAt]
  );

  const setMasterVolume = useCallback((v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    engineRef.current?.master.gain.rampTo(clamped, 0.05);
    setMasterVolumeState(clamped);
  }, []);

  // ---- transpose + speed -----------------------------------------------------
  const setTranspose = useCallback(
    (n: number) => {
      const clamped = Math.max(-6, Math.min(6, n));
      if (clamped === clk.current.transpose) return;
      revertToOriginals();
      clk.current.transpose = clamped;
      applyPitch();
      setTransposeState(clamped);
      requestRender();
    },
    [applyPitch, revertToOriginals, requestRender]
  );

  const setSpeed = useCallback(
    (r: number) => {
      const rate = Math.round(Math.max(SPEED_MIN, Math.min(SPEED_MAX, r)) * 100) / 100;
      const c = clk.current;
      if (rate === c.rate) return;
      revertToOriginals();
      const eng = engineRef.current;
      if (c.playing && !c.countInClicks.length) {
        // re-anchor at the current spot, then change rate live (no restart)
        const now = ctxNow();
        c.anchorSong = songTime();
        c.anchorCtx = now;
        c.scheduledUntil = now;
      }
      c.rate = rate;
      if (eng) for (const p of Object.values(eng.players)) p.playbackRate = rate;
      applyPitch();
      setSpeedState(rate);
      requestRender();
    },
    [applyPitch, songTime, revertToOriginals, requestRender]
  );

  // ---- loop / metronome / count-in ---------------------------------------------
  const setLoop = useCallback((range: LoopRange | null, enable?: boolean) => {
    const c = clk.current;
    const fixed = range && range.b - range.a >= 0.25 ? { a: range.a, b: range.b } : null;
    c.loop = fixed;
    setLoopState(fixed);
    if (enable !== undefined) {
      c.loopOn = enable && !!fixed;
      setLoopOnState(c.loopOn);
    } else if (!fixed) {
      c.loopOn = false;
      setLoopOnState(false);
    }
  }, []);

  const setLoopOn = useCallback((on: boolean) => {
    const c = clk.current;
    c.loopOn = on && !!c.loop;
    setLoopOnState(c.loopOn);
  }, []);

  const setMetronome = useCallback((on: boolean) => {
    const c = clk.current;
    c.metronome = on;
    c.scheduledUntil = ctxNow(); // start clicking from now
    setMetronomeState(on);
  }, []);

  /** Change click sound / volume / accent (saved for next time). */
  const setClickSettings = useCallback((patch: Partial<ClickSettings>) => {
    const next = { ...clickRef.current, ...patch };
    const eng = engineRef.current;
    if (eng) {
      if (patch.sound && patch.sound !== clickRef.current.sound) {
        const old = eng.click;
        eng.click = makeClickVoice(next.sound, eng.clickGain);
        setTimeout(() => old.dispose(), 400); // let any scheduled click finish
      }
      eng.clickGain.gain.rampTo(next.volume, 0.03);
    }
    clickRef.current = next;
    setClickSettingsState(next);
    try {
      localStorage.setItem("stemstage_click", JSON.stringify(next));
    } catch {}
  }, []);

  /** One bar of the current click sound, right now (for choosing a sound). */
  const previewClick = useCallback(async () => {
    const eng = engineRef.current;
    if (!eng) return;
    // Click already running with the song? You'll hear the new sound on the
    // next beat — a preview bar on top would collide with it.
    if (clk.current.playing && clk.current.metronome) return;
    await Tone.start();
    const t = ctxNow() + 0.05;
    const beat = 60 / (gridRef.current?.bpm || 110);
    for (let i = 0; i < 4; i++) eng.click.play(t + i * beat, i === 0 && clickRef.current.accent);
  }, []);

  const setCountIn = useCallback((on: boolean) => {
    clk.current.countIn = on;
    setCountInState(on);
  }, []);

  return {
    ready,
    error,
    playing,
    countingIn,
    time,
    duration,
    transpose,
    speed,
    masterVolume,
    stemState,
    peaks,
    loop,
    loopOn,
    metronome,
    countIn,
    quality,
    clickSettings,
    setClickSettings,
    previewClick,
    play,
    pause,
    seek,
    setTranspose,
    setSpeed,
    setMasterVolume,
    updateStem,
    setLoop,
    setLoopOn,
    setMetronome,
    setCountIn,
  };
}

/** Max-abs peak per bucket across channels. Absolute (not normalised per
 *  stem) so quiet stems look quiet, like a DAW overview. */
function computePeaks(buffer: Tone.ToneAudioBuffer, songDuration: number): Float32Array {
  const buckets = Math.max(1, Math.ceil(songDuration * PEAK_RATE));
  const out = new Float32Array(buckets);
  const raw = buffer.get();
  if (!raw || !songDuration) return out;
  const perBucket = raw.sampleRate / PEAK_RATE;
  for (let ch = 0; ch < raw.numberOfChannels; ch++) {
    const data = raw.getChannelData(ch);
    for (let b = 0; b < buckets; b++) {
      const start = Math.floor(b * perBucket);
      const end = Math.min(data.length, Math.floor((b + 1) * perBucket));
      let m = out[b];
      // stride keeps this fast on 6 × 10M samples; peaks survive a stride of 2
      for (let i = start; i < end; i += 2) {
        const v = Math.abs(data[i]);
        if (v > m) m = v;
      }
      out[b] = m;
    }
  }
  return out;
}
