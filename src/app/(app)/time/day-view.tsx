"use client";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import type { TrackableProject } from "@/lib/data/projects";
import type { EntryDTO } from "./page";
import { formatHours, liveHours, weekdayShort } from "@/lib/time";
import { startTimer, stopTimer, submitWeek, withdrawWeek } from "./actions";
import { EntryDialog } from "./entry-dialog";
import { TimeHeader, SubmissionBanner } from "./time-header";

type Props = {
  date: string; today: string; weekStart: string; days: string[];
  entries: EntryDTO[]; projects: TrackableProject[]; format: "hhmm" | "decimal";
  submissionStatus: string | null; reviewNote: string | null; hasUnsubmitted: boolean;
  timeOff: { start: string; end: string; type: string }[];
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
  const [dialog, setDialog] = useState<{ entry: EntryDTO | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const running = p.entries.some((e) => e.timerStartedAt);
  const now = useNow(running);
  const fmt = (h: number) => formatHours(h, p.format);
  const dayEntries = p.entries.filter((e) => e.date === p.date);
  const totalFor = (d: string) => p.entries.filter((e) => e.date === d).reduce((s, e) => s + liveHours({ hours: e.hours, timerStartedAt: e.timerStartedAt }, now), 0);
  const weekTotal = p.days.reduce((s, d) => s + totalFor(d), 0);
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => { setError(null); const r = await fn(); if (!r.ok) setError(r.error ?? "Failed"); });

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
      <TimeHeader view="day" date={p.date} today={p.today} weekStart={p.weekStart} />
      <SubmissionBanner status={p.submissionStatus} note={p.reviewNote} />
      {p.timeOff.filter((t) => t.start <= p.date && p.date <= t.end).map((t) => (
        <div key={t.start + t.type} className="mb-4 rounded-md border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm text-sky-800">You&apos;re booked off today: {t.type}.</div>
      ))}

      <div className="flex gap-5">
        <button onClick={() => setDialog({ entry: null })} title="New entry (N)"
          className="flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-lg bg-go text-white shadow hover:bg-go-hover">
          <span className="text-4xl leading-none">+</span>
          <span className="text-xs font-semibold">Track time</span>
        </button>

        <div className="card flex flex-1 overflow-x-auto">
          {p.days.map((d) => (
            <Link key={d} href={`/time?date=${d}&view=day`}
              className={`flex min-w-20 flex-1 flex-col items-center justify-center border-r border-slate-100 py-3 text-sm ${
                d === p.date ? "bg-brand-50 font-bold text-brand-700 shadow-[inset_0_-3px_0] shadow-brand-500" : "text-slate-600 hover:bg-slate-50"
              }`}>
              <span className={d === p.today ? "underline decoration-2 underline-offset-4" : ""}>{weekdayShort(d)}</span>
              <span className="tabular-nums text-slate-500">{fmt(totalFor(d))}</span>
            </Link>
          ))}
          <div className="flex min-w-24 flex-col items-center justify-center bg-slate-50 py-3 text-sm">
            <span className="font-semibold">Week total</span>
            <span className="tabular-nums font-bold">{fmt(weekTotal)}</span>
          </div>
        </div>
      </div>

      {error && <p className="mt-4 rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="card mt-5 divide-y divide-slate-100">
        {dayEntries.length === 0 && (
          <div className="p-10 text-center text-slate-500">
            <p className="mb-2 text-base">No time tracked for this day.</p>
            <p className="text-sm">Press <kbd className="rounded border bg-slate-100 px-1.5">N</kbd> or the green button to add an entry.</p>
          </div>
        )}
        {dayEntries.map((e) => {
          const isRunning = Boolean(e.timerStartedAt);
          return (
            <div key={e.id} className={`flex items-center gap-4 px-5 py-4 ${isRunning ? "bg-brand-50" : ""}`}>
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-slate-900">
                  {e.projectName} <span className="font-normal text-slate-500">({e.clientName})</span>
                </div>
                <div className="text-sm text-slate-700">
                  {e.taskName}
                  {e.notes && <span className="text-slate-500"> – {e.notes}</span>}
                </div>
                {e.status !== "UNSUBMITTED" && (
                  <span className="mt-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold uppercase text-slate-500">{e.status.toLowerCase()}</span>
                )}
              </div>
              <div className="w-20 text-right text-xl font-semibold tabular-nums">{fmt(liveHours({ hours: e.hours, timerStartedAt: e.timerStartedAt }, now))}</div>
              {!e.locked && (
                isRunning ? (
                  <button className="btn-stop w-24" disabled={pending} onClick={() => run(() => stopTimer(e.id))}>■ Stop</button>
                ) : (
                  <button className="btn-secondary w-24" disabled={pending} onClick={() => run(() => startTimer(e.id))}>▶ Start</button>
                )
              )}
              <button className="btn-secondary" onClick={() => setDialog({ entry: e })}>{e.locked ? "View" : "Edit"}</button>
            </div>
          );
        })}
        {dayEntries.length > 0 && (
          <div className="flex items-center justify-between bg-slate-50 px-5 py-3">
            <span className="text-sm font-semibold text-slate-500">Total</span>
            <span className="text-xl font-bold tabular-nums">{fmt(totalFor(p.date))}</span>
          </div>
        )}
      </div>

      <WeekSubmit weekStart={p.weekStart} status={p.submissionStatus} hasUnsubmitted={p.hasUnsubmitted} pending={pending} run={run} />

      {dialog && (
        <EntryDialog key={dialog.entry?.id ?? "new"} open onClose={() => setDialog(null)} date={p.date} today={p.today}
          projects={p.projects} entry={dialog.entry} format={p.format} />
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
