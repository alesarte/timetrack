"use client";
import { Icon } from "@/components/icons";
import { Stepper, Switch } from "@/components/ui";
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
      <Stepper back={[href(addMonths(date, -1)), "Previous month"]} next={[href(addMonths(date, 1)), "Next month"]}><span className="stepper-label min-w-32 justify-center">{formatMonth(date)}</span></Stepper>
      <DateJump date={date} today={today} weekStart={weekStart} onPick={(d) => router.push(href(d))} />
      <h1 className="page-title">
        {date === today && view === "day" ? <span className="text-slate-500">Today: </span> : null}
        {title}
      </h1>
      {!isCurrent && (
        <Link href={href(today)} className="text-sm font-medium text-brand-700 hover:underline">Return to today</Link>
      )}
      <div className="ml-auto"><Switch label="View" items={[{ href: href(date, "day"), label: "Day", on: view === "day" }, { href: href(date, "week"), label: "Week", on: view === "week" }]} /></div>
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
    <div className={`mb-4 rounded-lg border px-4 py-2.5 text-sm ${styles[status]}`}>
      {text[status]}
      {note && <span className="block text-xs opacity-80">Note: {note}</span>}
    </div>
  );
}

/** Steps a week at a time, at the ends of the week itself, since the arrows at the top move by month. */
export function WeekStep({ to, view, back }: { to: string; view: "day" | "week"; back?: boolean }) {
  const label = back ? "Previous week" : "Next week";
  return <Link href={`/time?date=${to}&view=${view}`} aria-label={label} title={label} className="grid w-8 shrink-0 place-items-center self-stretch rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"><Icon name={back ? "back" : "next"} className="h-4 w-4" /></Link>;
}
