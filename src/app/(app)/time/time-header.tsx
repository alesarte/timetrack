"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DateJump } from "@/components/date-jump";
import { addDays, addMonths, formatDateLong, formatDateShort, formatMonth } from "@/lib/time";

export function TimeHeader(props: { view: "day" | "week"; date: string; today: string; weekStart: string; action?: React.ReactNode; auto?: React.ReactNode }) {
  const { view, date, today, weekStart } = props;
  const router = useRouter();
  const href = (d: string, v = view) => `/time?date=${d}&view=${v}`;
  const title = view === "week" ? `${formatDateShort(weekStart)} – ${formatDateShort(addDays(weekStart, 6))}` : formatDateLong(date);
  const isCurrent = view === "week" ? addDays(weekStart, 0) <= today && today <= addDays(weekStart, 6) : date === today;

  return (
    <div className="mb-5 flex flex-wrap items-center gap-3">
      <div className="flex items-stretch overflow-hidden rounded-md border border-slate-300 bg-surface text-sm">
        <Link aria-label="Previous month" title="Previous month" href={href(addMonths(date, -1))} className="px-3 py-1.5 text-base text-slate-600 hover:bg-slate-100">‹</Link>
        <span className="flex min-w-36 items-center justify-center border-x border-slate-300 px-2 font-medium">{formatMonth(date)}</span>
        <Link aria-label="Next month" title="Next month" href={href(addMonths(date, 1))} className="px-3 py-1.5 text-base text-slate-600 hover:bg-slate-100">›</Link>
      </div>
      <DateJump date={date} today={today} weekStart={weekStart} onPick={(d) => router.push(href(d))} />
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
      {/* On a row of their own, so they stay on the left whatever the width of the window. */}
      {(props.action || props.auto) && <div className="flex w-full gap-2">{props.action}{props.auto}</div>}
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
      {note && <span className="block text-xs opacity-80">Note: {note}</span>}
    </div>
  );
}

/** Steps a week at a time, at the ends of the week itself, since the arrows at the top move by month. */
export function WeekStep({ to, view, back }: { to: string; view: "day" | "week"; back?: boolean }) {
  const label = back ? "Previous week" : "Next week";
  return <Link href={`/time?date=${to}&view=${view}`} aria-label={label} title={label} className="grid w-8 shrink-0 place-items-center self-stretch rounded text-lg text-slate-500 hover:bg-slate-100">{back ? "‹" : "›"}</Link>;
}
