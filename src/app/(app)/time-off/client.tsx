"use client";
import { useState, useTransition } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { Badge } from "@/components/ui";
import { addDays, countWeekdays, formatDateShort } from "@/lib/time";
import { leaveHours, ledger, showHours, termOn, type LeaveInput, type Used } from "@/lib/leave";
import { requestTimeOff, cancelTimeOff, reviewTimeOff } from "./actions";

const range = (s: string, e: string) => (s === e ? formatDateShort(s) : `${formatDateShort(s)} – ${formatDateShort(e)}`);

export function RequestForm(p: {
  types: { id: string; name: string; accrues: boolean }[]; today: string; weekly: number;
  allowNegative: boolean; leave: LeaveInput; used: (Used & { id: string })[]; holidays: { date: string; name: string }[];
  /** The request being changed, when this isn't a new one. */ change?: MyRequest; onDone?: () => void; /** Whether a change waits for an administrator. */ reviewed?: boolean;
}) {
  const c = p.change;
  // Default to the next working day, so a weekend doesn't start at "0 working days".
  const off = p.holidays.map((h) => h.date);
  let first = p.today;
  while (countWeekdays(first, first) === 0 || off.includes(first)) first = addDays(first, 1);
  const [typeId, setTypeId] = useState(c?.typeId ?? p.types[0]?.id ?? "");
  const [start, setStart] = useState(c?.start ?? first);
  const [end, setEnd] = useState(c?.end ?? first);
  const [own, setOwn] = useState(c ? String(c.total) : "");
  const used = p.used.filter((u) => u.id !== c?.id && u.id !== c?.replacesId);

  const valid = Boolean(start) && end >= start && end <= addDays(start, 366);
  const { hours: usual } = valid
    ? leaveHours({ start, end, terms: p.leave.terms, fallbackWeekly: p.weekly, holidays: off })
    : { hours: 0 };
  const hours = Number(own) || usual;
  const day = (termOn(p.leave.terms, start || p.today)?.weeklyHours ?? p.weekly) / 5;
  const type = p.types.find((t) => t.id === typeId);
  const left = type?.accrues && valid && hours > 0 ? ledger(p.leave, [...used, { start, hours }], end)?.balance ?? null : null;
  const hourly = type?.accrues && termOn(p.leave.terms, start || p.today)?.payType === "HOURLY";
  const skipped = p.holidays.filter((h) => h.date >= start && h.date <= end && countWeekdays(h.date, h.date) > 0);
  return (
    <div className={c ? "mt-1 w-full max-w-md rounded-lg border border-slate-200 p-4" : "card h-fit p-5"}>
      {!c && <h2 className="mb-4 font-bold">Request time off</h2>}
      <ActionForm submitLabel={c ? "Save change" : "Send request"} successMessage={c ? undefined : "Request sent."} className="space-y-4"
        action={async (prev, fd) => { const r = await requestTimeOff(prev, fd); if (r?.ok) p.onDone?.(); return r; }}
        extraButtons={c && <button type="button" className="btn-secondary" onClick={p.onDone}>Keep as it was</button>}>
        {c && <input type="hidden" name="changing" value={c.id} />}
        <Field label="Type">
          <select name="typeId" className="input" value={typeId} onChange={(e) => setTypeId(e.target.value)}>{p.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="First day"><input type="date" name="startDate" required className="input" value={start} onChange={(e) => { setStart(e.target.value); setOwn(""); if (end < e.target.value) setEnd(e.target.value); }} /></Field>
          <Field label="Last day"><input type="date" name="endDate" required className="input" value={end} min={start} onChange={(e) => { setEnd(e.target.value); setOwn(""); }} /></Field>
        </div>
        <Field label="Hours to use" hint="Worked out from your weekly hours. Change it if you're taking more or fewer.">
          <input name="totalHours" inputMode="decimal" className="input" placeholder={String(usual)} value={own} onChange={(e) => setOwn(e.target.value)} />
        </Field>
        <div className="rounded-lg bg-slate-50 p-3 text-sm">
          <div className="font-semibold">{showHours(hours, day)}</div>
          {skipped.length > 0 && <div className="text-slate-500">Not counting {skipped.map((h) => h.name).join(" or ")}.</div>}
          {left !== null && left >= 0 && <div className="text-slate-500">Leaves {showHours(left, day)} of {type?.name.toLowerCase()} on {formatDateShort(end)}.</div>}
        </div>
        {left !== null && left < 0 && (
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            {hourly ? `Hourly staff don't earn ${type?.name.toLowerCase()} time here. Choose an unpaid type instead.`
              : `This is ${showHours(-left, day)} more than you'll have earned by ${formatDateShort(end)}. ${p.allowNegative ? "You can still send it, and your manager will decide." : "Choose fewer hours or later dates."}`}
          </p>
        )}
        <Field label="Note (optional)"><input name="notes" className="input" defaultValue={c?.notes ?? ""} /></Field>
        {c?.status === "APPROVED" && p.reviewed !== false && <p className="text-sm text-slate-600">An administrator approves the change. Until then, your time off stays as it is.</p>}
      </ActionForm>
    </div>
  );
}

const tone = { PENDING: "amber", APPROVED: "green", DENIED: "red", CANCELLED: "slate" } as const;

export type MyRequest = { id: string; typeId: string; type: string; start: string; end: string; total: number; hours: string; status: string; notes: string | null; reviewNote: string | null; started: boolean; replacesId: string | null };

export function MyRequests({ requests, isAdmin, form }: { requests: MyRequest[]; isAdmin: boolean; form: Omit<Parameters<typeof RequestForm>[0], "change" | "onDone"> }) {
  const [changing, setChanging] = useState<string | null>(null);
  // Time off a change has already replaced would only repeat it.
  const p = { requests: requests.filter((r) => !(r.status === "CANCELLED" && requests.some((x) => x.replacesId === r.id && x.status === "APPROVED"))) };
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="card">
      <h2 className="border-b border-slate-100 px-5 py-3 font-bold">My requests</h2>
      {error && <p className="m-3 rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
      <ul className="divide-y divide-slate-100 text-sm">
        {p.requests.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
            <div>
              <div className="font-medium">{r.type} · {range(r.start, r.end)} · {r.hours}</div>
              {r.status === "PENDING" && r.replacesId && <div className="text-slate-600">A change to your approved time off, which stays booked until this is approved.</div>}
              {(r.notes || r.reviewNote) && <div className="text-slate-500">{r.notes}{r.reviewNote && ` · Reply: ${r.reviewNote}`}</div>}
            </div>
            <span className="ml-auto"><Badge tone={tone[r.status as keyof typeof tone] ?? "slate"}>{r.status.toLowerCase()}</Badge></span>
            {["PENDING", "APPROVED"].includes(r.status) && changing !== r.id && !requests.some((x) => x.replacesId === r.id && x.status === "PENDING") && <button className="font-medium text-brand-700 hover:underline" onClick={() => { setError(null); setChanging(r.id); }}>Change</button>}
            {(r.status === "PENDING" || (r.status === "APPROVED" && (!r.started || isAdmin))) && (
              <button className="btn-danger-link" disabled={pending}
                onClick={() => confirm(r.status === "APPROVED" ? "Cancel this time off? It's already approved, and the hours go back to your balance." : "Cancel this request?") && start(async () => { const x = await cancelTimeOff(r.id); setError(x.ok ? null : x.error ?? "Failed"); })}>Cancel</button>
            )}
            {changing === r.id && <RequestForm {...form} change={r} onDone={() => setChanging(null)} />}
          </li>
        ))}
        {p.requests.length === 0 && <li className="px-5 py-4 text-slate-500">No requests this leave year.</li>}
      </ul>
    </div>
  );
}

export function ReviewList(p: { requests: { id: string; person: string; type: string; start: string; end: string; hours: string; notes: string | null; warnings: string[]; calendar: React.ReactNode }[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [denying, setDenying] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const act = (id: string, d: "APPROVED" | "DENIED") =>
    start(async () => { const r = await reviewTimeOff(id, d, note); setError(r.ok ? null : r.error ?? "Failed"); if (r.ok) { setDenying(null); setNote(""); } });
  return (
    <div className="card border-amber-300">
      <h2 className="border-b border-slate-100 px-5 py-3 font-bold">Time off requests to review</h2>
      {error && <p className="m-3 rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
      <ul className="divide-y divide-slate-100 text-sm">
        {p.requests.map((r) => (
          <li key={r.id} className="px-5 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <div className="font-medium">{r.person}: {r.type}</div>
                <div className="text-slate-500">{range(r.start, r.end)} · {r.hours}{r.notes && ` · ${r.notes}`}</div>
                {r.warnings.map((w) => <div key={w} className="mt-1 text-amber-800">{w}</div>)}
              </div>
              <div className="ml-auto flex gap-2">
                  <button className="btn-primary" disabled={pending} onClick={() => act(r.id, "APPROVED")}>Approve</button>
                  <button className="btn-secondary" disabled={pending} onClick={() => setDenying(r.id)}>Deny</button>
                </div>
            </div>
            <div className="mt-3">{r.calendar}</div>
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
