"use client";
import Link from "next/link";
import { addDays, formatDateLong, formatDateShort } from "@/lib/time";

export function TimeHeader(props: { view: "day" | "week"; date: string; today: string; weekStart: string; action?: React.ReactNode }) {
  const { view, date, today, weekStart } = props;
  const step = view === "week" ? 7 : 1;
  const href = (d: string, v = view) => `/time?date=${d}&view=${v}`;
  const title = view === "week" ? `${formatDateShort(weekStart)} – ${formatDateShort(addDays(weekStart, 6))}` : formatDateLong(date);
  const isCurrent = view === "week" ? addDays(weekStart, 0) <= today && today <= addDays(weekStart, 6) : date === today;

  return (
    <div className="mb-5 flex flex-wrap items-center gap-3">
      <div className="flex overflow-hidden rounded-md border border-slate-300 bg-surface">
        <Link aria-label="Previous" href={href(addDays(date, -step))} className="px-3 py-1.5 text-slate-600 hover:bg-slate-100">‹</Link>
        <Link aria-label="Next" href={href(addDays(date, step))} className="border-l border-slate-300 px-3 py-1.5 text-slate-600 hover:bg-slate-100">›</Link>
      </div>
      <h1 className="page-title">
        {date === today && view === "day" ? <span className="text-slate-500">Today: </span> : null}
        {title}
      </h1>
      {!isCurrent && (
        <Link href={href(today)} className="text-sm font-medium text-brand-700 hover:underline">Return to today</Link>
      )}
      <div className="ml-auto flex overflow-hidden rounded-md border border-slate-300 bg-surface text-sm font-medium">
        <Link href={href(date, "day")} className={`px-4 py-1.5 ${view === "day" ? "bg-tarn text-white" : "text-slate-600 hover:bg-slate-100"}`}>Day</Link>
        <Link href={href(date, "week")} className={`border-l border-slate-300 px-4 py-1.5 ${view === "week" ? "bg-tarn text-white" : "text-slate-600 hover:bg-slate-100"}`}>Week</Link>
      </div>
      {props.action}
    </div>
  );
}

export function SubmissionBanner({ status, note }: { status: string | null; note: string | null }) {
  if (!status) return null;
  const styles: Record<string, string> = {
    SUBMITTED: "bg-amber-50 text-amber-800 border-amber-200",
    APPROVED: "bg-green-50 text-green-800 border-green-200",
    REJECTED: "bg-red-50 text-red-800 border-red-200",
  };
  const text: Record<string, string> = {
    SUBMITTED: "This week is submitted and waiting for approval.",
    APPROVED: "This week has been approved.",
    REJECTED: "This week was rejected. Make your changes and resubmit.",
  };
  if (!text[status]) return null;
  return (
    <div className={`mb-4 rounded-md border px-4 py-2.5 text-sm ${styles[status]}`}>
      {text[status]}
      {note && <span className="block text-xs opacity-80">Manager note: {note}</span>}
    </div>
  );
}
