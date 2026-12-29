"use client";
import { useState, useTransition } from "react";
import { disconnectClaude } from "@/app/connect/actions";

/** Someone's own connection between Claude and Timetrack. */
export function ClaudeCard({ on, address, lastUsed }: { on: boolean; address: string; lastUsed: string | null }) {
  const [pending, start] = useTransition(), [copied, setCopied] = useState(false);
  return (
    <section className="card p-5">
      <h2 className="font-bold">Your Claude</h2>
      <p className="mt-2 text-sm text-slate-600">Ask Claude to log your time, check budgets or look something up in Timetrack. It only sees and changes what you can.</p>
      {on ? (
        <div className="mt-4 flex flex-wrap items-center gap-3 text-sm"><span>Connected{lastUsed && `, last used ${lastUsed}`}</span><button type="button" className="btn-secondary" disabled={pending} onClick={() => confirm("Disconnect Claude from Timetrack?") && start(() => disconnectClaude())}>Disconnect</button></div>
      ) : (
        <div className="mt-4 text-sm"><p>In Claude, open Settings, then Connectors, find Timetrack and choose Connect. If it isn&apos;t listed, ask the owner of our Claude team to add it with this address:</p>
          <div className="mt-2 flex flex-wrap items-center gap-2"><code className="rounded bg-slate-100 px-2 py-1">{address}</code><button type="button" className="btn-secondary" onClick={() => navigator.clipboard.writeText(address).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</button></div></div>
      )}
    </section>
  );
}
