"use client";
import { useState, useTransition } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { Badge } from "@/components/ui";
import { formatDateShort, weekdayShort } from "@/lib/time";
import { addHoliday, addStandardHolidays, deleteHoliday, setHolidayKind } from "../actions";

export function HolidayList({ year, rows }: { year: number; rows: { id: string; date: string; name: string; statutory: boolean; weekend: boolean }[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (f: () => Promise<{ ok: boolean; error?: string }>) => start(async () => { const r = await f(); setError(r.ok ? null : r.error ?? "Failed"); });
  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-md bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
      <div className="card divide-y divide-slate-100 text-sm">
        {rows.map((h) => (
          <div key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
            <span className="w-24 shrink-0 text-slate-500">{weekdayShort(h.date)} {formatDateShort(h.date)}</span>
            <span className="min-w-0 flex-1 basis-40 font-medium">{h.name}</span>
            {h.weekend && <Badge tone="amber">On a weekend</Badge>}
            <select aria-label={`Type of holiday, ${h.name}`} className="input min-w-48 flex-1 sm:max-w-52" disabled={pending} value={h.statutory ? "statutory" : "observed"}
              onChange={(e) => { const v = e.target.value === "statutory"; run(() => setHolidayKind(h.id, v)); }}>
              <option value="statutory">Statutory holiday</option>
              <option value="observed">Observed by Aurora</option>
            </select>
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
        <div className="grid gap-3 sm:grid-cols-[160px_1fr_200px]">
          <Field label="Date"><input type="date" name="date" required className="input" min={`${year}-01-01`} max={`${year}-12-31`} /></Field>
          <Field label="Name"><input name="name" required className="input" /></Field>
          <Field label="Type"><select name="kind" className="input"><option value="statutory">Statutory holiday</option><option value="observed">Observed by Aurora</option></select></Field>
        </div>
      </ActionForm>
    </div>
  );
}
