"use client";
import { useState, useTransition } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { Badge } from "@/components/ui";
import { AUGUST_HOLIDAY, PROVINCES } from "@/lib/leave";
import { formatDateShort, weekdayShort } from "@/lib/time";
import { addHoliday, addStandardHolidays, deleteHoliday, setHolidayProvinces } from "../actions";

export function HolidayList({ year, rows }: { year: number; rows: { id: string; date: string; name: string; statutoryIn: string[]; weekend: boolean }[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (f: () => Promise<{ ok: boolean; error?: string }>) => start(async () => { const r = await f(); setError(r.ok ? null : r.error ?? "Failed"); });
  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-md bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
      <div className="card divide-y divide-slate-100 text-sm">
        {rows.length > 0 && <p className="px-4 py-2.5 text-slate-500">Tick the provinces where the day is statutory. Everyone else sees it as observed by Aurora.</p>}
        {rows.map((h) => (
          <div key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
            <span className="w-24 shrink-0 text-slate-500">{weekdayShort(h.date)} {formatDateShort(h.date)}</span>
            <span className="min-w-0 flex-1 basis-40 font-medium">{h.name === AUGUST_HOLIDAY ? "Heritage Day (AB), BC Day (BC)" : h.name}</span>
            {h.weekend && <Badge tone="amber">On a weekend</Badge>}
            <fieldset disabled={pending} className="flex items-center gap-3">
              <legend className="sr-only">Where {h.name} is statutory</legend>
              {Object.entries(PROVINCES).map(([v, l]) => (
                <label key={v} className="flex items-center gap-1.5"><input type="checkbox" checked={h.statutoryIn.includes(v)} title={l}
                  onChange={(e) => { const next = e.target.checked ? [...h.statutoryIn, v] : h.statutoryIn.filter((x) => x !== v); run(() => setHolidayProvinces(h.id, next)); }} />{v}</label>
              ))}
            </fieldset>
            <button className="btn-danger-link" disabled={pending} onClick={() => confirm(`Remove ${h.name}?`) && run(() => deleteHoliday(h.id))}>Remove</button>
          </div>
        ))}
        {rows.length === 0 && (
          <div className="p-6 text-center">
            <p className="mb-3 text-slate-500">No holidays for {year} yet.</p>
            <button className="btn-primary" disabled={pending} onClick={() => run(() => addStandardHolidays(year))}>Add the 12 usual holidays for {year}</button>
          </div>
        )}
      </div>
      {rows.some((h) => h.weekend) && <p className="text-sm text-slate-500">Salaried people get an average day&apos;s hours for a weekend holiday too. If you observe it on another day, remove it and add that day instead.</p>}
      <ActionForm action={addHoliday} submitLabel="Add holiday" successMessage="Added." className="card p-4">
        <div className="grid gap-3 sm:grid-cols-[160px_1fr_auto]">
          <Field label="Date"><input type="date" name="date" required className="input" min={`${year}-01-01`} max={`${year}-12-31`} /></Field>
          <Field label="Name"><input name="name" required className="input" /></Field>
          <fieldset><legend className="label">Statutory in</legend><div className="flex gap-3 py-2 text-sm">{Object.keys(PROVINCES).map((v) => <label key={v} className="flex items-center gap-1.5"><input type="checkbox" name={`in${v}`} defaultChecked />{v}</label>)}</div></fieldset>
        </div>
      </ActionForm>
    </div>
  );
}
