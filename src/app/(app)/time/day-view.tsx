"use client";
import { holidayKind } from "@/lib/leave";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { Recent, TrackableProject } from "@/lib/data/projects";
import type { EntryDTO } from "./page";
import { addDays, formatHours, liveHours, weekdayShort } from "@/lib/time";
import { startTimer, stopTimer, submitWeek, withdrawWeek } from "./actions";
import { Icon } from "@/components/icons";
import { EntryDialog } from "./entry-dialog";
import { AutoButton, AutoResults, useAutoMarks, type AutoInfo } from "./auto";
import { TimeHeader, SubmissionBanner, WeekStep } from "./time-header";

type Props = {
  auto: AutoInfo | null;
  date: string; today: string; weekStart: string; days: string[];
  entries: EntryDTO[]; projects: TrackableProject[]; recent: Recent[]; format: "hhmm" | "decimal"; requireNotes: boolean; through: string | null;
  submissionStatus: string | null; reviewNote: string | null; hasUnsubmitted: boolean;
  timeOff: { start: string; end: string; type: string }[];
  holidays: { date: string; name: string; statutory: boolean; hours: number }[];
  /** Set by the sidebar buttons, which open the entry form from any page. */
  openWith: "timer" | "entry" | null;
};

/** Re-renders every 30 seconds while a timer runs, so totals tick. */
function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

export function DayView(p: Props) {
  const [dialog, setDialog] = useState<{ entry: EntryDTO | null; timer?: boolean } | null>(p.openWith ? { entry: null, timer: p.openWith === "timer" } : null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const running = p.entries.some((e) => e.timerStartedAt);
  const now = useNow(running);
  const fmt = (h: number) => formatHours(h, p.format);
  const dayEntries = p.entries.filter((e) => e.date === p.date);
  const holiday = p.holidays.find((h) => h.date === p.date);
  const totalFor = (d: string) => (p.holidays.find((h) => h.date === d)?.hours ?? 0) + p.entries.filter((e) => e.date === d).reduce((s, e) => s + liveHours({ hours: e.hours, timerStartedAt: e.timerStartedAt }, now), 0);
  const weekTotal = p.days.reduce((s, d) => s + totalFor(d), 0);
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => { setError(null); const r = await fn(); if (!r.ok) setError(r.error ?? "Failed"); });

  const marks = useAutoMarks();
  const router = useRouter();
  const closeDialog = () => {
    setDialog(null);
    // Drop "?new=" so a refresh, or the same button again, behaves as expected.
    if (p.openWith) router.replace("/time", { scroll: false });
  };

  // "N" opens a new entry, like Harvest's keyboard shortcut.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (e.key.toLowerCase() === "n" && !dialog && !["INPUT", "TEXTAREA", "SELECT"].includes(tag)) { e.preventDefault(); setDialog({ entry: null }); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog]);

  return (
    <div>
      <TimeHeader view="day" date={p.date} today={p.today} weekStart={p.weekStart}
        auto={p.auto && <AutoButton info={p.auto} view="day" date={p.date} today={p.today} />}
        action={<button className="btn-primary" onClick={() => setDialog({ entry: null })} title="New entry (N)"><Icon name="plus" className="h-[18px] w-[18px]" />Track time</button>} />
      <SubmissionBanner status={p.submissionStatus} note={p.reviewNote} />
      <AutoResults />
      {p.timeOff.filter((t) => t.start <= p.date && p.date <= t.end).map((t) => (
        <div key={t.start + t.type} className="mb-4 rounded-md border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm text-sky-800">You&apos;re booked off today: {t.type}.</div>
      ))}

      <div className="flex overflow-x-auto overflow-y-hidden border-b border-slate-200">
          <WeekStep back view="day" to={addDays(p.date, -7)} />
          {p.days.map((d) => (
            <Link key={d} href={`/time?date=${d}&view=day`}
              className={`flex min-w-[46px] flex-1 sm:min-w-[60px] flex-col justify-center border-b-[3px] px-1.5 pb-2 sm:px-2 pt-2.5 text-sm ${
                p.holidays.some((h) => h.date === d) ? "stat-pattern" : ""} ${
                d === p.date ? "border-glow font-semibold text-slate-800" : "border-transparent text-slate-500 hover:bg-slate-50"
              }`}>
              <span className={d === p.today ? "underline decoration-2 underline-offset-4" : ""}>{weekdayShort(d)} {Number(d.slice(8))}</span>
              <span className="tabular-nums">{fmt(totalFor(d))}</span>
            </Link>
          ))}
          <WeekStep view="day" to={addDays(p.date, 7)} />
          <div className="flex min-w-24 flex-col items-end justify-center px-2 py-2.5 text-sm font-semibold">
            <span className="font-semibold">Week total</span>
            <span className="tabular-nums">{fmt(weekTotal)}</span>
          </div>
      </div>

      {error && <p className="mt-4 rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="card mt-5 overflow-hidden divide-y divide-slate-100">
        {holiday && (
          <div className="stat-pattern flex flex-wrap items-center gap-3 px-4 py-4 sm:gap-4">
            <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
              <span className="inline-block rounded bg-surface px-2 py-1">
                <span className="block font-semibold text-slate-900">{holiday.name}</span>
                <span className="block text-sm text-slate-600">{holidayKind(holiday.statutory)}{holiday.hours > 0 && ", time added for you"}</span>
              </span>
            </div>
            {holiday.hours > 0 && <span className="rounded bg-surface px-2 py-1 text-xl font-semibold tabular-nums">{fmt(holiday.hours)}</span>}
          </div>
        )}
        {holiday && dayEntries.length === 0 && !p.submissionStatus && (
          <p className="px-4 py-3 text-sm text-slate-500">Working this day? Track your time as usual.</p>
        )}
        {dayEntries.length === 0 && !holiday && (
          <div className="p-10 text-center text-slate-500">
            <p className="mb-2 text-base">No time tracked for this day.</p>
            <p className="text-sm">Press <kbd className="rounded border bg-slate-100 px-1.5">N</kbd> or use Track time to add an entry.</p>
          </div>
        )}
        {dayEntries.map((e) => {
          const isRunning = Boolean(e.timerStartedAt);
          return (
            <div key={e.id} className={`flex flex-wrap items-center gap-3 px-4 py-4 sm:gap-4 ${isRunning ? "bg-live" : marks.get(e.id) ? "auto-mark" : ""}`}>
              <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                <div className="font-semibold text-slate-900">
                  {e.projectName} <span className="font-normal text-slate-500">({e.clientName})</span>
                </div>
                <div className="text-sm text-slate-700">
                  {e.taskName}
                  {e.notes && <span className="text-slate-500"> – {e.notes}</span>}
                </div>
                {e.proposal && <span className="mt-1 mr-1.5 inline-block rounded bg-amber-50 px-1.5 py-0.5 text-[13px] font-medium text-amber-800">Waiting for the project to be set up</span>}
                {marks.get(e.id) && <span className="mt-1 mr-1.5 inline-block rounded bg-surface px-1.5 py-0.5 text-[13px] font-medium text-brand-700">{marks.get(e.id) === "added" ? "New from Auto" : "Changed by Auto"}</span>}
                {e.status !== "UNSUBMITTED" && (
                  <span className="mt-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[13px] font-medium capitalize text-slate-600">{e.status.toLowerCase()}</span>
                )}
              </div>
              <div className="mr-auto w-16 text-xl sm:mr-0 sm:text-right font-semibold tabular-nums">{fmt(liveHours({ hours: e.hours, timerStartedAt: e.timerStartedAt }, now))}</div>
              {!e.locked && (
                isRunning ? (
                  <button className="btn-stop w-24" disabled={pending} onClick={() => run(() => stopTimer(e.id))}><Icon name="stop" className="h-4 w-4" />Stop</button>
                ) : (
                  <button className="btn-secondary w-24" disabled={pending} onClick={() => run(() => startTimer(e.id))}><Icon name="stopwatch" className="h-4 w-4" />Start</button>
                )
              )}
              <button className="btn-secondary" onClick={() => setDialog({ entry: e })}>{e.locked ? "View" : "Edit"}</button>
            </div>
          );
        })}
        {(dayEntries.length > 0 || (holiday?.hours ?? 0) > 0) && (
          <div className="flex items-center justify-between bg-slate-50 px-5 py-3">
            <span className="text-sm font-semibold text-slate-500">Total</span>
            <span className="text-xl font-bold tabular-nums">{fmt(totalFor(p.date))}</span>
          </div>
        )}
      </div>

      <WeekSubmit weekStart={p.weekStart} status={p.submissionStatus} hasUnsubmitted={p.hasUnsubmitted} pending={pending} run={run} />

      {dialog && (
        <EntryDialog key={dialog.entry?.id ?? "new"} open timer={dialog.timer} onClose={closeDialog} date={p.date} today={p.today}
          projects={p.projects} recent={p.recent} entry={dialog.entry} format={p.format} requireNotes={p.requireNotes} />
      )}
    </div>
  );
}

export function WeekSubmit(props: { weekStart: string; status: string | null; hasUnsubmitted: boolean; pending: boolean; run: (fn: () => Promise<{ ok: boolean; error?: string }>) => void }) {
  const { weekStart, status, hasUnsubmitted, pending, run } = props;
  // Offer "submit" whenever something in the week hasn't been submitted, including
  // items added after the week was approved.
  if (status !== "SUBMITTED" && !hasUnsubmitted) return null;
  return (
    <div className="mt-5 flex justify-end">
      {status === "SUBMITTED" && !hasUnsubmitted ? (
        <button className="btn-secondary" disabled={pending} onClick={() => run(() => withdrawWeek(weekStart))}>Withdraw submission</button>
      ) : (
        <button className="btn-primary" disabled={pending}
          onClick={() => confirm("Submit this week's time and expenses for approval?") && run(() => submitWeek(weekStart))}>
          {status === "APPROVED" ? "Submit new items for approval" : "Submit week for approval"}
        </button>
      )}
    </div>
  );
}
