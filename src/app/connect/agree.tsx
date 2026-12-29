"use client";
import { useState, useTransition } from "react";
import { answerConnect } from "./actions";

export function Agree({ ask }: { ask: Record<string, string> }) {
  const [pending, start] = useTransition(), [error, setError] = useState<string | null>(null);
  const go = (yes: boolean) => start(async () => { const r = await answerConnect(ask, yes); if (r.to) window.location.assign(r.to); else setError(r.error ?? "Something went wrong."); });
  return (
    <>
      <div className="flex gap-2"><button className="btn-primary" disabled={pending} onClick={() => go(true)}>Connect</button><button className="btn-secondary" disabled={pending} onClick={() => go(false)}>Cancel</button></div>
      {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
    </>
  );
}
