import { requireUser } from "@/lib/authz";
import { db } from "@/lib/db";
import { holidayHoursFor } from "@/lib/data/timeoff";
import { getSettings, hoursFormat } from "@/lib/data/settings";
import { recentPicks, trackableProjects } from "@/lib/data/projects";
import { addDays, formatDate, parseISODate, startOfWeek, todayIn, toISODate, weekDays } from "@/lib/time";
import { claude, learnedCount } from "@/lib/auto/run";
import { draftDays } from "@/lib/data/drafts";
import { lockedThrough } from "@/lib/deadline";
import { heldToken } from "@/lib/auto/microsoft";
import { microsoftApp } from "@/lib/microsoft";
import { DayView } from "./day-view";
import { WeekView } from "./week-view";

export const metadata = { title: "Time" };

export type EntryDTO = {
  id: string;
  date: string;
  projectId: string;
  projectName: string;
  clientName: string;
  taskId: string;
  taskName: string;
  notes: string | null;
  hours: number;
  timerStartedAt: string | null;
  status: string;
  locked: boolean;
  /** Set while the project is still waiting to be set up. */
  proposal: { id: string; name: string; client: string } | null;
  /** Set until its owner checks it. */
  draft: { from: string; note: string | null } | null;
};

export default async function TimePage({ searchParams }: { searchParams: Promise<{ date?: string; view?: string; new?: string; auto?: string }> }) {
  const user = await requireUser();
  const settings = await getSettings();
  const sp = await searchParams;
  const today = todayIn(user.timezone);
  const date = sp.date && /^20\d{2}-\d{2}-\d{2}$/.test(sp.date) && !Number.isNaN(Date.parse(sp.date)) ? sp.date : today;
  const view = sp.view === "week" ? "week" : "day";
  const weekStart = startOfWeek(date, settings.weekStartsOn);
  const days = weekDays(weekStart);

  const [rows, projects, submission, timeOff, holidays] = await Promise.all([
    db.timeEntry.findMany({
      where: { userId: user.id, spentDate: { gte: parseISODate(weekStart), lte: parseISODate(addDays(weekStart, 6)) } },
      include: { project: { include: { client: true } }, task: true, proposal: true },
      orderBy: { createdAt: "asc" },
    }),
    trackableProjects(user.id),
    db.timesheetSubmission.findUnique({ where: { userId_weekStart: { userId: user.id, weekStart: parseISODate(weekStart) } } }),
    db.timeOffRequest.findMany({
      where: { userId: user.id, status: "APPROVED", startDate: { lte: parseISODate(addDays(weekStart, 6)) }, endDate: { gte: parseISODate(weekStart) } },
      include: { type: true },
    }),
    holidayHoursFor([user.id], weekStart, addDays(weekStart, 6)),
  ]);

  const through = user.role === "ADMIN" || submission?.status === "REJECTED" ? null : lockedThrough(settings);
  const entries: EntryDTO[] = rows.filter((e) => !e.holidayId).map((e) => ({
    id: e.id,
    date: toISODate(e.spentDate),
    projectId: e.projectId,
    projectName: e.proposal?.name ?? e.project.name,
    clientName: e.proposal ? e.proposal.clientName ?? "client not given" : e.project.client.name,
    taskId: e.taskId,
    taskName: e.task.name,
    notes: e.notes,
    hours: Number(e.hours),
    timerStartedAt: e.timerStartedAt?.toISOString() ?? null,
    status: e.status,
    locked: Boolean(e.invoiceId) || e.status === "SUBMITTED" || (e.status === "APPROVED" && settings.lockApprovedTime) || Boolean(through && toISODate(e.spentDate) <= through),
    proposal: e.proposal && { id: e.proposal.id, name: e.proposal.name, client: e.proposal.clientName ?? "" },
    draft: e.draftFrom ? { from: e.draftFrom, note: e.draftNote } : null,
  }));
  const recent = await recentPicks(user.id, projects);
  const auto = claude() ? { microsoft: heldToken(user.id) ? "connected" as const : microsoftApp() ? "ready" as const : "off" as const, learned: await learnedCount(user.id), waiting: (await draftDays(user.id)).find((d) => d !== date) ?? null, said: sp.auto ?? null } : null;

  const common = {
    auto, date, today, weekStart, days, entries, projects, recent,
    format: hoursFormat(settings), requireNotes: settings.requireNotes, through,
    submissionStatus: submission?.status ?? null,
    hasUnsubmitted: rows.some((e) => e.status === "UNSUBMITTED" || e.status === "REJECTED"),
    reviewNote: submission?.reviewNote ?? null,
    timeOff: timeOff.map((t) => ({ start: toISODate(t.startDate), end: toISODate(t.endDate), type: t.type.name })),
    holidays: holidays.map((h) => ({ date: h.date, name: h.name, statutory: h.statutory, hours: h.hours })),
  };
  const open = sp.new === "timer" || sp.new === "entry" ? sp.new : null;
  const page = view === "week" ? <WeekView {...common} /> : <DayView key={open ?? "day"} {...common} openWith={open} />;
  if (!through || (view === "week" ? weekStart : date) > through) return page;
  return (
    <>
      <p role="status" className="mb-4 rounded-lg bg-slate-100 px-4 py-2.5 text-sm text-slate-700">Timesheets are locked up to {formatDate(through)}. Ask an administrator to change anything before then.</p>
      {page}
    </>
  );
}
