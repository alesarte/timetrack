"use client";
import { useState, useTransition } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { Badge } from "@/components/ui";
import { addDays, countWeekdays, formatDateShort } from "@/lib/time";
import { requestTimeOff, cancelTimeOff, reviewTimeOff } from "./actions";

const range = (s: string, e: string) => (s === e ? formatDateShort(s) : `${formatDateShort(s)} – ${formatDateShort(e)}`);

export function RequestForm(p: { types: { id: string; name: string }[]; today: string; defaultHoursPerDay: number }) {
  // Default to the next working day, so a weekend doesn't start at "0 working days".
  let first = p.today;
  while (countWeekdays(first, first) === 0) first = addDays(first, 1);
  const [start, setStart] = useState(first);
  const [end, setEnd] = useState(first);
  const [hpd, setHpd] = useState(String(p.defaultHoursPerDay));
  const days = end >= start ? countWeekdays(start, end || start) : 0;
  return (
    <div className="card h-fit p-5">
      <h2 className="mb-4 font-bold">Request time off</h2>
      <ActionForm action={requestTimeOff} submitLabel="Send request" successMessage="Request sent." className="space-y-4">
        <Field label="Type">
          <select name="typeId" className="input">{p.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="First day"><input type="date" name="startDate" required className="input" value={start} onChange={(e) => { setStart(e.target.value); if (end < e.target.value) setEnd(e.target.value); }} /></Field>
          <Field label="Last day"><input type="date" name="endDate" required className="input" value={end} min={start} onChange={(e) => setEnd(e.target.value)} /></Field>
        </div>
        <Field label="Hours per day" hint={`${days} working day${days === 1 ? "" : "s"} = ${Math.round(days * Number(hpd || 0) * 100) / 100} hours`}>
          <input name="hoursPerDay" inputMode="decimal" className="input" value={hpd} onChange={(e) => setHpd(e.target.value)} />
        </Field>
        <Field label="Note (optional)"><input name="notes" className="input" /></Field>
      </ActionForm>
    </div>
  );
}

const tone = { PENDING: "amber", APPROVED: "green", DENIED: "red", CANCELLED: "slate" } as const;

export function MyRequests(p: { requests: { id: string; type: string; start: string; end: string; hours: number; status: string; notes: string | null; reviewNote: string | null; started: boolean }[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="card">
      <h2 className="border-b border-slate-100 px-5 py-3 font-bold">My requests</h2>
      {error && <p className="m-3 rounded-md bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
      <ul className="divide-y divide-slate-100 text-sm">
        {p.requests.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
            <div>
              <div className="font-medium">{r.type} · {range(r.start, r.end)} · {r.hours}h</div>
              {(r.notes || r.reviewNote) && <div className="text-slate-500">{r.notes}{r.reviewNote && ` · Manager: ${r.reviewNote}`}</div>}
            </div>
            <span className="ml-auto"><Badge tone={tone[r.status as keyof typeof tone] ?? "slate"}>{r.status.toLowerCase()}</Badge></span>
            {(r.status === "PENDING" || (r.status === "APPROVED" && !r.started)) && (
              <button className="btn-danger-link" disabled={pending}
                onClick={() => confirm("Cancel this request?") && start(async () => { const x = await cancelTimeOff(r.id); setError(x.ok ? null : x.error ?? "Failed"); })}>Cancel</button>
            )}
          </li>
        ))}
        {p.requests.length === 0 && <li className="px-5 py-4 text-slate-500">No requests this year.</li>}
      </ul>
    </div>
  );
}

export function ReviewList(p: { requests: { id: string; person: string; type: string; start: string; end: string; hours: number; notes: string | null; own: boolean }[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [denying, setDenying] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const act = (id: string, d: "APPROVED" | "DENIED") =>
    start(async () => { const r = await reviewTimeOff(id, d, note); setError(r.ok ? null : r.error ?? "Failed"); if (r.ok) { setDenying(null); setNote(""); } });
  return (
    <div className="card border-amber-300">
      <h2 className="border-b border-slate-100 px-5 py-3 font-bold">Requests to review</h2>
      {error && <p className="m-3 rounded-md bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
      <ul className="divide-y divide-slate-100 text-sm">
        {p.requests.map((r) => (
          <li key={r.id} className="px-5 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <div className="font-medium">{r.person}: {r.type}</div>
                <div className="text-slate-500">{range(r.start, r.end)} · {r.hours}h{r.notes && ` · ${r.notes}`}</div>
              </div>
              {r.own ? <span className="ml-auto text-slate-500">Your own request</span> : (
                <div className="ml-auto flex gap-2">
                  <button className="btn-primary" disabled={pending} onClick={() => act(r.id, "APPROVED")}>Approve</button>
                  <button className="btn-secondary" disabled={pending} onClick={() => setDenying(r.id)}>Deny</button>
                </div>
              )}
            </div>
            {denying === r.id && (
              <div className="mt-2 flex gap-2">
                <input className="input" autoFocus placeholder="Reason" value={note} onChange={(e) => setNote(e.target.value)} />
                <button className="btn-stop" disabled={pending} onClick={() => act(r.id, "DENIED")}>Deny</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
