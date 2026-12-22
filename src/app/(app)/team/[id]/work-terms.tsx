"use client";
import { useState, useTransition } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { Badge } from "@/components/ui";
import { annualHours, standardWeek, weeklyHours, type Term } from "@/lib/leave";
import { addAdjustment, deleteAdjustment, deleteWorkTerm, saveWorkTerm } from "../../time-off/actions";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const round = (n: number) => Math.round(n * 100) / 100;

export function WorkTerms(p: {
  userId: string; weekly: number; yearStart: string; typeName: string;
  terms: (Term & { id: string })[]; adjustments: { id: string; date: string; hours: number; note: string }[];
  balance: { hours: number; days: number | null } | null;
}) {
  const latest = p.terms[0];
  const [pay, setPay] = useState<"SALARIED" | "HOURLY" | "">(latest?.payType ?? "");
  const [week, setWeek] = useState((latest?.dayHours ?? standardWeek(p.weekly)).map((h) => (h ? String(round(h)) : "")));
  const [days, setDays] = useState(latest?.payType === "SALARIED" ? String(latest.vacationDays) : "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const remove = (run: () => Promise<{ ok: boolean; error?: string }>) =>
    confirm("Remove this? Balances will be recalculated.") && start(async () => { const r = await run(); setError(r.ok ? null : r.error ?? "Failed"); });

  const hours = week.map((h) => Number(h) || 0);
  const preview = annualHours({ from: "", payType: "SALARIED", dayHours: hours, vacationDays: Number(days) || 0 });
  return (
    <div className="card max-w-2xl p-5">
      <div className="mb-1 flex flex-wrap items-baseline gap-3">
        <h2 className="font-bold">Pay type and {p.typeName.toLowerCase()}</h2>
        {p.balance && <span className="ml-auto text-sm font-semibold">{p.balance.hours}h available now{p.balance.days !== null && ` (${p.balance.days} days)`}</span>}
      </div>
      <p className="mb-4 text-sm text-slate-500">Each change starts on a date, so time already earned stays as it was.</p>
      {error && <p role="alert" className="mb-3 rounded-md bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}

      {p.terms.length > 0 && (
        <ul className="mb-5 divide-y divide-slate-100 border-y border-slate-100 text-sm">
          {p.terms.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-3 py-2.5">
              <span className="w-28 font-medium">From {t.from}</span>
              <Badge tone={t.payType === "SALARIED" ? "brand" : "slate"}>{t.payType === "SALARIED" ? "Salaried" : "Hourly"}</Badge>
              <span className="text-slate-500">{round(weeklyHours(t))}h a week{t.payType === "SALARIED" ? ` · ${t.vacationDays} days a year = ${round(annualHours(t))}h, ${round(annualHours(t) / 26)}h every two weeks` : ` · doesn't earn ${p.typeName.toLowerCase()}`}</span>
              <button type="button" className="btn-danger-link ml-auto" disabled={pending} onClick={() => remove(() => deleteWorkTerm(t.id))}>Remove</button>
            </li>
          ))}
        </ul>
      )}

      <ActionForm action={saveWorkTerm.bind(null, p.userId)} submitLabel={latest ? "Save change" : "Save"} className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field label="Starting"><input type="date" name="effectiveFrom" required className="input" defaultValue={latest ? "" : p.yearStart} /></Field>
          <Field label="Pay type">
            <select name="payType" required className="input" value={pay} onChange={(e) => setPay(e.target.value as typeof pay)}>
              <option value="" disabled>Choose</option><option value="SALARIED">Salaried</option><option value="HOURLY">Hourly</option>
            </select>
          </Field>
          {pay === "SALARIED" && (
            <Field label={`${p.typeName} days a year`} hint={preview > 0 ? `= ${round(preview)}h a year` : undefined}>
              <input name="vacationDays" required inputMode="decimal" className="input" value={days} onChange={(e) => setDays(e.target.value)} />
            </Field>
          )}
        </div>
        {pay === "HOURLY" && <p className="text-sm text-slate-500">Hourly people don&apos;t earn {p.typeName.toLowerCase()} time. They can still request unpaid time off.</p>}
        <div>
          <div className="label">Usual hours each day ({round(hours.reduce((a, b) => a + b, 0))} a week)</div>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
            {DAYS.map((d, i) => (
              <label key={d} className="text-xs text-slate-500">{d}
                <input name={`day.${i}`} inputMode="decimal" className="input mt-1" placeholder="0" value={week[i]} onChange={(e) => setWeek(week.map((x, j) => (j === i ? e.target.value : x)))} />
              </label>
            ))}
          </div>
        </div>
      </ActionForm>

      {p.terms.length > 0 && (
        <div className="mt-6 border-t border-slate-100 pt-4">
          <h3 className="font-semibold">Opening balance and corrections</h3>
          <ul className="mb-3 divide-y divide-slate-100 text-sm">
            {p.adjustments.map((a) => (
              <li key={a.id} className="flex items-center gap-3 py-2">
                <span className="w-24 text-slate-500">{a.date}</span><span>{a.note}</span>
                <span className="ml-auto font-medium tabular-nums">{a.hours > 0 && "+"}{a.hours}h</span>
                <button type="button" className="btn-danger-link" disabled={pending} onClick={() => remove(() => deleteAdjustment(a.id))}>Remove</button>
              </li>
            ))}
          </ul>
          <ActionForm action={addAdjustment.bind(null, p.userId)} submitLabel="Add" successMessage="Added.">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-[150px_110px_1fr]">
              <Field label="Date"><input type="date" name="date" required className="input" defaultValue={p.yearStart} /></Field>
              <Field label="Hours"><input name="hours" required inputMode="text" placeholder="e.g. -7" className="input" /></Field>
              <Field label="Note" className="col-span-2 sm:col-span-1"><input name="note" required className="input" placeholder="Opening balance" /></Field>
            </div>
          </ActionForm>
        </div>
      )}
    </div>
  );
}
