"use client";
import { holidayKind } from "@/lib/leave";
import { useState, useTransition } from "react";
import { formatHours, weekdayShort } from "@/lib/time";
import { Badge } from "@/components/ui";
import { reviewSubmission, reopenSubmission } from "./actions";

type Props = {
  id: string; status: string; isAdmin: boolean; isOwn: boolean; format: "hhmm" | "decimal";
  person: string; week: string; submittedAt: string; reviewedBy: string | null;
  holidays: { date: string; name: string; statutory: boolean; hours: number }[];
  entries: { id: string; date: string; project: string; task: string; notes: string | null; hours: number; billable: boolean; approved?: boolean }[];
  expenses: { id: string; date: string; project: string; category: string; notes: string | null; amount: number; billable: boolean; reimbursable: boolean }[];
};

export function ReviewCard(p: Props) {
  const [open, setOpen] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fmt = (h: number) => formatHours(h, p.format);
  const holidayTotal = p.holidays.reduce((s, h) => s + h.hours, 0);
  const total = holidayTotal + p.entries.reduce((s, e) => s + e.hours, 0);
  const billable = p.entries.filter((e) => e.billable).reduce((s, e) => s + e.hours, 0);
  const expenseTotal = p.expenses.reduce((s, e) => s + e.amount, 0);
  const reimburseTotal = p.expenses.reduce((s, e) => s + (e.reimbursable ? e.amount : 0), 0);
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => { setError(null); const r = await fn(); if (!r.ok) setError(r.error ?? "Failed"); });
  const canReview = p.status === "SUBMITTED" && (!p.isOwn || p.isAdmin);

  return (
    <div className="card">
      <div className="flex flex-wrap items-center gap-4 px-5 py-4">
        <button onClick={() => setOpen(!open)} className="text-left" aria-expanded={open}>
          <div className="font-semibold text-slate-900">{open ? "▾" : "▸"} {p.person}</div>
          <div className="text-sm text-slate-500">
            {p.week} · submitted {new Date(p.submittedAt).toLocaleDateString("en-CA")}
            {p.reviewedBy && ` · approved by ${p.reviewedBy}`}
            {p.status === "SUBMITTED" && p.entries.some((e) => e.approved) && " · partly approved"}
          </div>
        </button>
        <div className="ml-auto text-right">
          <div className="text-xl font-bold tabular-nums">{fmt(total)}</div>
          <div className="text-xs text-slate-500">{fmt(billable)} billable{holidayTotal > 0 && ` · ${fmt(holidayTotal)} holiday`}{p.expenses.length > 0 && ` · $${expenseTotal.toFixed(2)} expenses`}{reimburseTotal > 0 && ` · $${reimburseTotal.toFixed(2)} to reimburse`}</div>
        </div>
        {canReview && !rejecting && (
          <div className="flex gap-2">
            <button className="btn-primary" disabled={pending} onClick={() => act(() => reviewSubmission(p.id, "APPROVED", ""))}>Approve</button>
            <button className="btn-secondary" disabled={pending} onClick={() => setRejecting(true)}>Reject</button>
          </div>
        )}
        {p.status === "SUBMITTED" && p.isOwn && !p.isAdmin && <span className="text-sm text-slate-500">Your own time: another manager must approve it</span>}
        {p.status === "APPROVED" && p.isAdmin && (
          <button className="btn-secondary" disabled={pending} onClick={() => confirm("Reopen this week so the time can be edited?") && act(() => reopenSubmission(p.id))}>Reopen</button>
        )}
      </div>
      {rejecting && (
        <div className="flex gap-2 border-t border-slate-100 px-5 py-3">
          <input className="input" autoFocus placeholder="What needs to change?" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn-stop" disabled={pending} onClick={() => act(() => reviewSubmission(p.id, "REJECTED", note))}>Send back</button>
          <button className="btn-secondary" onClick={() => setRejecting(false)}>Cancel</button>
        </div>
      )}
      {error && <p className="mx-5 mb-3 rounded-md bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
      {open && (
        <table className="w-full border-t border-slate-100 text-sm">
          <tbody className="divide-y divide-slate-100">
            {p.holidays.map((h) => (
              <tr key={h.date} className="stat-pattern">
                <td className="px-5 py-2"><span className="rounded bg-surface px-1">{weekdayShort(h.date)}</span></td>
                <td className="px-2 py-2" colSpan={2}><span className="rounded bg-surface px-1">{h.name}: {holidayKind(h.statutory)}</span></td>
                <td className="px-5 py-2 text-right tabular-nums">{h.hours > 0 && <span className="rounded bg-surface px-1">{fmt(h.hours)}</span>}</td>
              </tr>
            ))}
            {p.entries.map((e) => (
              <tr key={e.id}>
                <td className="w-16 px-5 py-2 text-slate-500">{weekdayShort(e.date)}</td>
                <td className="px-2 py-2">{e.project}</td>
                <td className="px-2 py-2">{e.task}{e.notes && <span className="text-slate-500"> – {e.notes}</span>}</td>
                <td className="px-5 py-2 text-right tabular-nums">
                  {e.approved && p.status === "SUBMITTED" && <span className="mr-2 text-xs font-semibold text-green-700">✓ approved</span>}
                  {fmt(e.hours)}{!e.billable && <span className="ml-1 text-xs text-slate-400">NB</span>}
                </td>
              </tr>
            ))}
            {p.expenses.map((x) => (
              <tr key={x.id} className="bg-slate-50/50">
                <td className="px-5 py-2 text-slate-500">{weekdayShort(x.date)}</td>
                <td className="px-2 py-2">{x.project}</td>
                <td className="px-2 py-2">Expense: {x.category}{x.notes && <span className="text-slate-500"> – {x.notes}</span>}
                  <span className="ml-2 inline-flex gap-1"><Badge>{x.billable ? "Billable" : "Not billable"}</Badge>{x.reimbursable && <Badge tone="amber">Reimburse</Badge>}</span></td>
                <td className="px-5 py-2 text-right tabular-nums">${x.amount.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
