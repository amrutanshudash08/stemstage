// Production backend: your laptop's GPU, exposed via a Cloudflare tunnel.
// (Quick-tunnel URLs change when the tunnel restarts — update this + redeploy.)
const MODAL_BASE = "https://stroke-hope-tears-boys.trycloudflare.com";

// Prefer an explicit env override; otherwise use localhost during local dev and
// the Modal backend everywhere else. Evaluated in the browser (this is a client
// app), so window.location is available when it matters.
export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE ||
  (typeof window !== "undefined" &&
  !/^(localhost|127\.0\.0\.1)/.test(window.location.hostname)
    ? MODAL_BASE
    : "http://localhost:8000");

// ---- passcode handling ----------------------------------------------------
let KEY = "";

export function loadApiKey(): string {
  if (typeof window !== "undefined") {
    KEY = window.localStorage.getItem("stemstage_key") ?? "";
  }
  return KEY;
}

export function setApiKey(key: string) {
  KEY = key;
  if (typeof window !== "undefined") {
    window.localStorage.setItem("stemstage_key", key);
  }
}

function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return KEY ? { ...extra, "X-StemStage-Key": KEY } : extra;
}

/** Media elements can't send headers — append the key as a query param. */
function withKey(url: string): string {
  if (!KEY) return url;
  return `${url}${url.includes("?") ? "&" : "?"}key=${encodeURIComponent(KEY)}`;
}

// ---- types ----------------------------------------------------------------
export interface TrackMeta {
  id: string;
  title: string;
  artist: string;
  duration: number | null;
  provider: string;
  source?: string;         // "youtube" | "soundcloud" — where the audio came from
  sourceTitle?: string;
  sourceUrl?: string;
  model: string;
  stems: string[];
  key?: string | null;
  bpm?: number | null;
  hasCover?: boolean;
  coverSource?: string;   // "apple" | "deezer" | "spotify" | "youtube"
  coverVersion?: number;
  created?: number;
}

export interface ChordSegment {
  start: number;
  end: number;
  chord: string; // "C", "F#m", "N"
}

export interface ChordData {
  key: string;
  bpm: number | null;
  chords: ChordSegment[];
}

export interface LyricLine {
  t: number;
  text: string;
}

export interface LyricsData {
  synced: boolean | null;
  lines?: LyricLine[];
  plain?: string;
  aligned?: boolean;   // false = timing belongs to a different version → show static
  romanized?: boolean;
  changed?: boolean;   // romanize actually altered the script (non-Latin source)
  source?: string;     // "whisper" = AI-transcribed from the vocal stem
}

export interface Section {
  start: number;
  end: number;
  label: string;  // "Intro", "Verse 1", "Chorus 2", "Part C" …
  group: string;  // same letter = musically similar
}

export interface AnalysisData {
  bpm: number | null;
  beats: number[];
  downbeats: number[];
  sections: Section[];
}

export interface TrackData {
  meta: TrackMeta;
  chords: ChordData | null;
  lyrics: LyricsData | null;
  analysis?: AnalysisData | null;
}

export interface JobStatus {
  stage:
    | "upload" | "resolve" | "download" | "separate" | "chords" | "analyze" | "lyrics"
    | "done" | "error";
  percent: number;
  error: string | null;
  trackId: string | null;
}

// ---- API calls ------------------------------------------------------------
export async function getHealth(): Promise<{ ok: boolean; auth: boolean }> {
  const res = await fetch(`${API_BASE}/api/health`);
  if (!res.ok) throw new Error("Backend unreachable");
  return res.json();
}

/** Returns true when the stored key is accepted (or auth is disabled). */
export async function checkAuth(): Promise<boolean> {
  const res = await fetch(`${API_BASE}/api/library`, { headers: authHeaders() });
  return res.status !== 401;
}

export async function createJob(url: string, model: string): Promise<string> {
  const res = await fetch(`${API_BASE}/api/jobs`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ url, model }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || "Failed to start job");
  return data.id;
}

export async function uploadFile(file: File, model: string): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  form.append("model", model);
  const res = await fetch(`${API_BASE}/api/upload`, {
    method: "POST",
    headers: authHeaders(),
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || "Upload failed");
  return data.id;
}

export async function getJob(id: string): Promise<JobStatus> {
  const res = await fetch(`${API_BASE}/api/jobs/${id}`, { headers: authHeaders() });
  if (!res.ok) throw new Error("Job not found");
  return res.json();
}

export async function getTrack(id: string): Promise<TrackData> {
  const res = await fetch(`${API_BASE}/api/tracks/${id}`, { headers: authHeaders() });
  if (!res.ok) throw new Error("Track not found");
  return res.json();
}

export async function getLibrary(): Promise<TrackMeta[]> {
  const res = await fetch(`${API_BASE}/api/library`, { headers: authHeaders() });
  if (!res.ok) return [];
  const data = await res.json();
  return data.tracks ?? [];
}

export async function deleteTrack(id: string): Promise<void> {
  await fetch(`${API_BASE}/api/tracks/${id}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
}

export async function refetchLyrics(trackId: string): Promise<LyricsData> {
  const res = await fetch(`${API_BASE}/api/tracks/${trackId}/refetch-lyrics`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.detail || "Couldn't refresh lyrics");
  }
  return res.json();
}

export async function analyzeTrack(trackId: string): Promise<AnalysisData> {
  const res = await fetch(`${API_BASE}/api/tracks/${trackId}/analyze`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("Analysis failed");
  return res.json();
}

export async function transcribeLyrics(trackId: string): Promise<LyricsData> {
  const res = await fetch(`${API_BASE}/api/tracks/${trackId}/transcribe-lyrics`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.detail || "Couldn't transcribe lyrics");
  }
  return res.json();
}

export async function romanizeLyrics(trackId: string): Promise<LyricsData> {
  const res = await fetch(`${API_BASE}/api/tracks/${trackId}/romanize-lyrics`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.detail || "Couldn't romanize lyrics");
  }
  return res.json();
}

export async function exportMix(
  trackId: string,
  gains: Record<string, number>,
  semitones: number,
  speed = 1,
  pans: Record<string, number> = {}
): Promise<{ blob: Blob; filename: string }> {
  const res = await fetch(`${API_BASE}/api/tracks/${trackId}/export`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ gains, pans, semitones, speed, format: "mp3" }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.detail || "Export failed");
  }
  const disposition = res.headers.get("Content-Disposition") || "";
  const m = disposition.match(/filename\*=UTF-8''(.+)$/);
  const filename = m ? decodeURIComponent(m[1]) : `${trackId}-mix.mp3`;
  return { blob: await res.blob(), filename };
}

export const stemUrl = (trackId: string, stem: string) =>
  withKey(`${API_BASE}/files/${trackId}/stems/${stem}.m4a`);

export async function renderStems(
  trackId: string,
  speed: number,
  semitones: number
): Promise<{ variant: string }> {
  const res = await fetch(`${API_BASE}/api/tracks/${trackId}/render`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ speed, semitones }),
  });
  if (!res.ok) throw new Error("Render failed");
  return res.json();
}

export const renderedStemUrl = (trackId: string, variant: string, stem: string) =>
  withKey(`${API_BASE}/files/${trackId}/render/${variant}/${stem}.m4a`);

export const stemsZipUrl = (trackId: string) =>
  withKey(`${API_BASE}/api/tracks/${trackId}/stems.zip`);

/** `version` changes when the cover is re-fetched, so browsers drop the cached image. */
export const coverUrl = (trackId: string, version?: number) =>
  withKey(`${API_BASE}/files/${trackId}/cover.jpg${version ? `?v=${version}` : ""}`);

export function detectProvider(url: string): "youtube" | "spotify" | "apple" | null {
  if (/youtube\.com|youtu\.be/i.test(url)) return "youtube";
  if (/open\.spotify\.com/i.test(url)) return "spotify";
  if (/music\.apple\.com/i.test(url)) return "apple";
  return null;
}

// ---- storage ------------------------------------------------------------------
export interface StorageTrack {
  id: string;
  title: string;
  artist: string;
  hasCover?: boolean;
  coverVersion?: number;
  bytes: number;
  cacheBytes: number;
}

export interface StorageInfo {
  tracks: StorageTrack[];
  tempBytes: number;
  totalBytes: number;
  cacheBytes: number;
}

export async function getStorage(): Promise<StorageInfo> {
  const res = await fetch(`${API_BASE}/api/storage`, { headers: authHeaders() });
  if (!res.ok) throw new Error("Couldn't read storage");
  return res.json();
}

export async function clearCache(): Promise<{ freedBytes: number }> {
  const res = await fetch(`${API_BASE}/api/storage/clear-cache`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("Couldn't clear cache");
  return res.json();
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(0, Math.round(n / 1024))} KB`;
  if (n < 1024 ** 3) return `${Math.round(n / 1024 ** 2)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}
