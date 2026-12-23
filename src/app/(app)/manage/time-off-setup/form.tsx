"use client";
import { useActionState, useState, useTransition } from "react";
import { setupTimeOff } from "./actions";

const label = { add: "Add", change: "Change", same: "Already there", problem: "Problem" };
const tone = { add: "text-green-700", change: "text-amber-800", same: "text-slate-500", problem: "font-semibold text-red-700" };

export function SetupForm() {
  const [state, action, pending] = useActionState(setupTimeOff, undefined);
  const [, start] = useTransition();
  const [text, setText] = useState("");
  const send = (save: boolean) => { const fd = new FormData(); fd.set("text", text); if (save) fd.set("save", "1"); start(() => action(fd)); };
  const rows = state?.rows, current = state?.text === text.trim().replace(/\r\n?/g, "\n");
  const ready = current && rows && !state?.done && !rows.some((r) => r.state === "problem") && rows.some((r) => r.state === "add" || r.state === "change");
  return (
    <div className="max-w-4xl space-y-5">
      <div className="card space-y-4 p-5">
        <p className="text-slate-600">Fills in how each person works, opening balances, time off already taken, and holidays, all from one file. You see every change before anything is saved, and using the same file twice changes nothing.</p>
        <div><label className="label" htmlFor="setup-file">Setup file</label>
          <input id="setup-file" type="file" accept=".csv,text/csv,text/plain" className="file-input" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} /></div>
        <div><label className="label" htmlFor="setup-text">Or paste the lines</label>
          <textarea id="setup-text" rows={8} spellCheck={false} className="input font-mono text-[13px]" value={text} onChange={(e) => setText(e.target.value)} /></div>
        <button type="button" className="btn-primary" disabled={pending || !text.trim()} onClick={() => send(false)}>{pending ? "Checking…" : "Check the file"}</button>
        {state?.error && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-700">{state.error}</p>}
      </div>
      {current && rows && (
        <div className="card overflow-hidden">
          <h2 className="border-b border-slate-100 px-5 py-3 font-bold">{state?.done ? "Saved" : "What this will do"}</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {rows.map((r) => <li key={r.line} className="flex gap-4 px-5 py-2"><span className={`w-28 shrink-0 ${tone[r.state]}`}>{state?.done && r.state === "add" ? "Added" : state?.done && r.state === "change" ? "Changed" : label[r.state]}</span><span>{r.state === "problem" && `Line ${r.line}: `}{r.text}</span></li>)}
          </ul>
          {!state?.done && (
            <div className="border-t border-slate-100 px-5 py-4">
              {ready ? <button type="button" className="btn-primary" disabled={pending} onClick={() => send(true)}>Save these changes</button>
                : <p className="text-sm text-slate-600">{rows.some((r) => r.state === "problem") ? "Fix the problems above, then check the file again. Nothing has been saved." : "Everything in this file is already in place."}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
