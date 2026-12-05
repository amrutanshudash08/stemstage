"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Sidebar from "@/components/Sidebar";
import HomeScreen from "@/components/HomeScreen";
import ProcessingScreen from "@/components/ProcessingScreen";
import Player from "@/components/Player";
import PasscodeGate from "@/components/PasscodeGate";
import StorageModal from "@/components/StorageModal";
import {
  JobStatus,
  TrackData,
  TrackMeta,
  checkAuth,
  createJob,
  deleteTrack,
  getJob,
  getLibrary,
  getTrack,
  loadApiKey,
  uploadFile,
} from "@/lib/api";

type View = "home" | "processing" | "player";
type Auth = "checking" | "locked" | "open";

export default function Home() {
  const [auth, setAuth] = useState<Auth>("checking");
  const [view, setView] = useState<View>("home");
  const [jobStatus, setJobStatus] = useState<JobStatus | null>(null);
  const [isUpload, setIsUpload] = useState(false);
  const [jobModel, setJobModel] = useState("htdemucs_6s");
  const [track, setTrack] = useState<TrackData | null>(null);
  const [library, setLibrary] = useState<TrackMeta[]>([]);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [storageOpen, setStorageOpen] = useState(false);
  const [focusTick, setFocusTick] = useState(0); // "Add a song" → focus the link box
  const [backendDown, setBackendDown] = useState(false);

  const refreshLibrary = useCallback(() => {
    getLibrary()
      .then((lib) => {
        setLibrary(lib);
        setBackendDown(false);
      })
      .catch(() => setBackendDown(true));
  }, []);

  // Engine unreachable → keep retrying quietly until it's back.
  useEffect(() => {
    if (!backendDown) return;
    const id = setInterval(refreshLibrary, 3000);
    return () => clearInterval(id);
  }, [backendDown, refreshLibrary]);

  useEffect(() => {
    loadApiKey();
    checkAuth()
      .then((ok) => {
        setAuth(ok ? "open" : "locked");
        if (ok) refreshLibrary();
      })
      .catch(() => {
        // backend not up yet (still starting, or down): show the app with the
        // "reconnecting" state, which retries until it answers
        setAuth("open");
        setBackendDown(true);
      });
    return () => stopPolling();
  }, [refreshLibrary]);

  function stopPolling() {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }

  function handleSubmit(url: string, model: string) {
    setIsUpload(false);
    setJobModel(model);
    setJobStatus({ stage: "resolve", percent: 0, error: null, trackId: null });
    void runJob(() => createJob(url, model));
  }

  function handleUpload(file: File, model: string) {
    setIsUpload(true);
    setJobModel(model);
    setJobStatus({ stage: "upload", percent: 0, error: null, trackId: null });
    void runJob(() => uploadFile(file, model));
  }

  async function runJob(start: () => Promise<string>) {
    setView("processing");
    try {
      const jobId = await start();
      pollRef.current = setInterval(async () => {
        try {
          const status = await getJob(jobId);
          setJobStatus(status);
          if (status.stage === "done" && status.trackId) {
            stopPolling();
            const data = await getTrack(status.trackId);
            setTrack(data);
            setView("player");
            refreshLibrary();
          } else if (status.stage === "error") {
            stopPolling();
          }
        } catch {
          /* transient poll failure — keep trying */
        }
      }, 1200);
    } catch (e) {
      setJobStatus({
        stage: "error",
        percent: 0,
        error:
          e instanceof Error && !/fetch/i.test(e.message)
            ? e.message
            : "Can't reach the StemStage backend. Is it running on port 8000?",
        trackId: null,
      });
    }
  }

  async function handleOpen(trackId: string) {
    try {
      const data = await getTrack(trackId);
      setTrack(data);
      setView("player");
    } catch {
      /* stay put */
    }
  }

  async function handleDelete(trackId: string) {
    await deleteTrack(trackId);
    setLibrary((lib) => lib.filter((t) => t.id !== trackId));
    if (track?.meta.id === trackId) {
      setTrack(null);
      setView("home");
    }
  }

  function handleAddSong() {
    handleHome();
    setFocusTick((t) => t + 1);
  }

  /** Storage panel already deleted it on the server — just update the UI. */
  function handleRemoved(trackId: string) {
    setLibrary((lib) => lib.filter((t) => t.id !== trackId));
    if (track?.meta.id === trackId) {
      setTrack(null);
      setView("home");
    }
  }

  function handleHome() {
    stopPolling();
    setJobStatus(null);
    setView("home");
    refreshLibrary();
  }

  const playerActive = view === "player" && !!track;

  if (auth === "checking") {
    return <div className="h-screen" style={{ background: "var(--bg)" }} />;
  }
  if (auth === "locked") {
    return (
      <PasscodeGate
        onUnlock={() => {
          setAuth("open");
          refreshLibrary();
        }}
      />
    );
  }

  return (
    <div className="h-screen flex flex-col" style={{ background: "var(--bg)" }}>
      <div
        className="flex flex-1 min-h-0"
        style={{ paddingBottom: playerActive ? 88 : 0 }}
      >
        <Sidebar
          library={library}
          activeTrackId={playerActive ? track!.meta.id : null}
          onHome={handleHome}
          onAddSong={handleAddSong}
          onOpen={handleOpen}
          onDelete={handleDelete}
          onStorage={() => setStorageOpen(true)}
          backendDown={backendDown}
        />
        <StorageModal open={storageOpen} onClose={() => setStorageOpen(false)} onDeleted={handleRemoved} />
        <main className="flex-1 min-w-0 min-h-0 p-2 md:pl-0">
          {view === "home" && (
            <HomeScreen library={library} onSubmit={handleSubmit} onUpload={handleUpload} onOpen={handleOpen} focusTick={focusTick} />
          )}
          {view === "processing" && (
            <ProcessingScreen status={jobStatus} onCancel={handleHome} isUpload={isUpload} model={jobModel} />
          )}
          {playerActive && <Player track={track!} />}
        </main>
      </div>
    </div>
  );
}
