"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { addDays, addMonths, formatDateLong, formatMonth, startOfWeek, weekdayShort } from "@/lib/time";

/** A calendar button. Picks any day in any month or year. */
export function DateJump({ date, today, weekStart, onPick }: { date: string; today: string; weekStart: string; onPick: (d: string) => void }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(date);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  const firstDay = new Date(`${weekStart}T00:00:00Z`).getUTCDay();
  const first = startOfWeek(`${month.slice(0, 7)}-01`, firstDay);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(first, i));
  const year = Number(month.slice(0, 4)), thisYear = Number(today.slice(0, 4));
  const years = Array.from({ length: thisYear + 2 - Math.min(year, thisYear - 5) + 1 }, (_, i) => Math.min(year, thisYear - 5) + i);
  return (
    <div ref={box} className="relative">
      <button type="button" className="grid h-9 w-9 place-items-center rounded-md border border-slate-300 bg-surface text-slate-600 hover:bg-slate-100" aria-label="Pick a date" title="Pick a date" aria-expanded={open}
        onClick={() => { setMonth(date); setOpen(!open); }}><Icon name="calendar" /></button>
      {open && (
        <div role="dialog" aria-label="Pick a date" className="card absolute left-0 top-11 z-30 w-72 p-3 shadow-lg max-sm:-left-24">
          <div className="mb-2 flex items-center gap-1.5">
            <button type="button" aria-label="Previous month" className="rounded px-2 py-1 hover:bg-slate-100" onClick={() => setMonth(addMonths(month, -1))}>‹</button>
            <select aria-label="Month" className="input min-w-0 flex-1 px-2 py-1" value={month.slice(5, 7)} onChange={(e) => setMonth(`${month.slice(0, 4)}-${e.target.value}-01`)}>
              {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0")).map((m) => <option key={m} value={m}>{formatMonth(`2026-${m}-01`).split(" ")[0]}</option>)}
            </select>
            <select aria-label="Year" className="input w-20 px-2 py-1" value={month.slice(0, 4)} onChange={(e) => setMonth(`${e.target.value}-${month.slice(5, 7)}-01`)}>
              {years.map((y) => <option key={y}>{y}</option>)}
            </select>
            <button type="button" aria-label="Next month" className="rounded px-2 py-1 hover:bg-slate-100" onClick={() => setMonth(addMonths(month, 1))}>›</button>
          </div>
          <div className="grid grid-cols-7 text-center text-sm">
            {cells.slice(0, 7).map((d) => <span key={d} className="py-1 text-[13px] text-slate-500">{weekdayShort(d).slice(0, 2)}</span>)}
            {cells.map((d) => (
              <button key={d} type="button" aria-label={`${formatDateLong(d)} ${d.slice(0, 4)}`} aria-current={d === date ? "date" : undefined} onClick={() => { setOpen(false); onPick(d); }}
                className={`h-9 rounded-md tabular-nums ${d === date ? "bg-tarn font-semibold text-white" : "hover:bg-slate-100"} ${d.slice(0, 7) !== month.slice(0, 7) && d !== date ? "text-slate-400" : ""} ${d === today ? "underline decoration-2 underline-offset-4" : ""}`}>
                {Number(d.slice(8))}
              </button>
            ))}
          </div>
          <button type="button" className="mt-2 w-full rounded-md py-1.5 text-sm font-medium text-brand-700 hover:bg-slate-100" onClick={() => { setOpen(false); onPick(today); }}>Today</button>
        </div>
      )}
    </div>
  );
}
