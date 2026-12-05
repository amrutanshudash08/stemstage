"use client";

import { useState } from "react";
import { checkAuth, setApiKey } from "@/lib/api";
import Logo from "./Logo";

export default function PasscodeGate({ onUnlock }: { onUnlock: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim() || busy) return;
    setBusy(true);
    setError(false);
    setApiKey(code.trim());
    const ok = await checkAuth().catch(() => false);
    setBusy(false);
    if (ok) onUnlock();
    else setError(true);
  }

  return (
    <div className="h-screen flex flex-col items-center justify-center gap-8 px-6" style={{ background: "var(--bg)" }}>
      <Logo size="lg" />
      <form onSubmit={submit} className="w-full max-w-sm flex flex-col items-center gap-4">
        <p className="text-sm text-center" style={{ color: "var(--text-2)" }}>
          This stage is invite-only. Enter the passcode to jam.
        </p>
        <input
          type="password"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Passcode"
          autoFocus
          className="w-full text-center text-lg font-semibold rounded-full px-5 py-3 outline-none"
          style={{
            background: "var(--elev)",
            color: "var(--text)",
            border: error ? "1px solid #f87171" : "1px solid transparent",
          }}
        />
        {error && (
          <p className="text-xs" style={{ color: "#f87171" }}>
            That passcode didn&apos;t work — try again.
          </p>
        )}
        <button type="submit" disabled={!code.trim() || busy} className="btn-accent px-8 py-3 text-sm cursor-pointer">
          {busy ? "Checking…" : "Enter"}
        </button>
      </form>
    </div>
  );
}
