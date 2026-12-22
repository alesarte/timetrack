"use client";
import { useState, useTransition } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { Badge } from "@/components/ui";
import { formatDateShort, weekdayShort } from "@/lib/time";
import { addHoliday, addStandardHolidays, deleteHoliday } from "../actions";

export function HolidayList({ year, rows }: { year: number; rows: { id: string; date: string; name: string; weekend: boolean }[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (f: () => Promise<{ ok: boolean; error?: string }>) => start(async () => { const r = await f(); setError(r.ok ? null : r.error ?? "Failed"); });
  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-md bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
      <div className="card divide-y divide-slate-100 text-sm">
        {rows.map((h) => (
          <div key={h.id} className="flex items-center gap-3 px-4 py-2.5">
            <span className="w-28 text-slate-500">{weekdayShort(h.date)} {formatDateShort(h.date)}</span>
            <span className="font-medium">{h.name}</span>
            {h.weekend && <Badge tone="amber">On a weekend</Badge>}
            <button className="btn-danger-link ml-auto" disabled={pending} onClick={() => confirm(`Remove ${h.name}?`) && run(() => deleteHoliday(h.id))}>Remove</button>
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
        <div className="grid grid-cols-[160px_1fr] gap-3">
          <Field label="Date"><input type="date" name="date" required className="input" min={`${year}-01-01`} max={`${year}-12-31`} /></Field>
          <Field label="Name"><input name="name" required className="input" /></Field>
        </div>
      </ActionForm>
    </div>
  );
}
