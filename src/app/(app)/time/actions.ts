"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, canActOnEntry } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { getSettings } from "@/lib/data/settings";
import { parseHours, parseISODate, todayIn, toISODate, addDays, startOfWeek } from "@/lib/time";
import { resolveBillableRate } from "@/lib/rates";

export type ActionResult = { ok: true } | { ok: false, error: string };

const id = z.string().min(1).max(40);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** Confirms the user is assigned to the project and the task is active on it; returns rate info. */
async function validateAssignment(userId: string, projectId: string, taskId: string) {
  const [pu, pt] = await Promise.all([
    db.projectUser.findUnique({
      where: { projectId_userId: { projectId, userId } },
      include: { project: true, user: true },
    }),
    db.projectTask.findUnique({ where: { projectId_taskId: { projectId, taskId } }, include: { task: true } }),
  ]);
  if (!pu || !pu.isActive || !pu.project.isActive) throw new Error("You are not assigned to that project.");
  if (!pt || !pt.isActive || !pt.task.isActive) throw new Error("That task is not available on this project.");
  const { isBillable, rate } = resolveBillableRate({
    billBy: pu.project.billBy,
    projectIsBillable: pu.project.isBillable,
    taskIsBillable: pt.isBillable,
    projectRate: pu.project.hourlyRate,
    taskAssignmentRate: pt.hourlyRate,
    taskDefaultRate: pt.task.defaultHourlyRate,
    userAssignmentRate: pu.hourlyRate,
    userDefaultRate: pu.user.defaultHourlyRate,
  });
  return { isBillable, billableRate: rate, costRate: pu.user.costRate };
}

/** Throws if the entry is submitted, approved (when locking is on) or invoiced. */
async function assertEditable(entry: { status: string; invoiceId: string | null }) {
  const settings = await getSettings();
  if (entry.invoiceId) throw new Error("This time has been invoiced and is locked.");
  if (entry.status === "SUBMITTED") throw new Error("This time is submitted for approval. Ask a manager to reject it to make changes.");
  if (entry.status === "APPROVED" && settings.lockApprovedTime) throw new Error("This time is approved and locked.");
}

async function loadOwnedEntry(entryId: string) {
  const user = await requireUser();
  const entry = await db.timeEntry.findUnique({ where: { id: entryId } });
  if (!entry || !(await canActOnEntry(user, entry.userId, entry.projectId))) throw new Error("Entry not found.");
  if (entry.holidayId) throw new Error("Holiday time is filled in for you. An administrator can change it in Settings, under Holidays.");
  return { user, entry };
}

function elapsedHours(startedAt: Date) {
  return Math.max(0, Date.now() - startedAt.getTime()) / 3_600_000;
}

/** Stops whatever timer this user has running, folding elapsed time into hours. */
async function stopRunningTimers(userId: string) {
  const running = await db.timeEntry.findMany({ where: { userId, timerStartedAt: { not: null } } });
  for (const e of running) {
    const hours = Math.min(24, Math.round((Number(e.hours) + elapsedHours(e.timerStartedAt!)) * 100) / 100);
    await db.timeEntry.update({ where: { id: e.id }, data: { hours, timerStartedAt: null } });
  }
}

async function wrap(fn: () => Promise<void>): Promise<ActionResult> {
  try {
    await fn();
    revalidatePath("/time");
    revalidatePath("/", "layout"); // the timer in the sidebar shows on every page
    return { ok: true };
  } catch (e) {
    // Never echo database internals to the browser.
    const msg = e instanceof Error && !/prisma|sql|constraint/i.test(e.message) ? e.message : "Something went wrong. Please try again.";
    if (!(e instanceof Error) || msg !== e.message) console.error(e);
    return { ok: false, error: msg };
  }
}

// ---------------------------------------------------------------------------
// actions
// ---------------------------------------------------------------------------

const entrySchema = z.object({
  projectId: id,
  taskId: id,
  date: isoDate,
  hours: z.string().max(20).default(""),
  notes: z.string().max(5000).default(""),
});

export async function createEntry(input: z.input<typeof entrySchema>): Promise<ActionResult> {
  return wrap(async () => {
    const user = await requireUser();
    const data = entrySchema.parse(input);
    const hours = parseHours(data.hours);
    if (hours === null) throw new Error("Hours must look like 1:30 or 1.5 (maximum 24).");
    const rates = await validateAssignment(user.id, data.projectId, data.taskId);

    // Blank hours on today means "start a timer", as in Harvest.
    const startTimer = data.hours.trim() === "" && data.date === todayIn(user.timezone);
    if (startTimer) await stopRunningTimers(user.id);

    const entry = await db.timeEntry.create({
      data: {
        userId: user.id,
        projectId: data.projectId,
        taskId: data.taskId,
        spentDate: parseISODate(data.date),
        hours,
        notes: data.notes.trim() || null,
        ...rates,
        timerStartedAt: startTimer ? new Date() : null,
      },
    });
    await audit(user.id, "create", "TimeEntry", entry.id, null, entry);
  });
}

export async function updateEntry(entryId: string, input: z.input<typeof entrySchema>): Promise<ActionResult> {
  return wrap(async () => {
    const { user, entry } = await loadOwnedEntry(id.parse(entryId));
    await assertEditable(entry);
    const data = entrySchema.parse(input);
    const hours = parseHours(data.hours);
    if (hours === null) throw new Error("Hours must look like 1:30 or 1.5 (maximum 24).");
    const rates = await validateAssignment(entry.userId, data.projectId, data.taskId);
    // Editing hours on a running timer restarts the running segment from now.
    const updated = await db.timeEntry.update({
      where: { id: entry.id },
      data: {
        projectId: data.projectId,
        taskId: data.taskId,
        spentDate: parseISODate(data.date),
        hours,
        notes: data.notes.trim() || null,
        ...rates,
        timerStartedAt: entry.timerStartedAt ? new Date() : null,
      },
    });
    await audit(user.id, "update", "TimeEntry", entry.id, entry, updated);
  });
}

export async function deleteEntry(entryId: string): Promise<ActionResult> {
  return wrap(async () => {
    const { user, entry } = await loadOwnedEntry(id.parse(entryId));
    await assertEditable(entry);
    await db.timeEntry.delete({ where: { id: entry.id } });
    await audit(user.id, "delete", "TimeEntry", entry.id, entry, null);
  });
}

export async function startTimer(entryId: string): Promise<ActionResult> {
  return wrap(async () => {
    const { user, entry } = await loadOwnedEntry(id.parse(entryId));
    if (entry.userId !== user.id) throw new Error("You can only run your own timers.");
    const today = todayIn(user.timezone);
    await stopRunningTimers(user.id);

    if (toISODate(entry.spentDate) !== today) {
      // Restarting an entry from another day starts a fresh copy today.
      const rates = await validateAssignment(user.id, entry.projectId, entry.taskId);
      const copy = await db.timeEntry.create({
        data: {
          userId: user.id, projectId: entry.projectId, taskId: entry.taskId,
          spentDate: parseISODate(today), hours: 0, notes: entry.notes, ...rates, timerStartedAt: new Date(),
        },
      });
      await audit(user.id, "create", "TimeEntry", copy.id, null, copy);
      return;
    }
    await assertEditable(entry);
    await db.timeEntry.update({ where: { id: entry.id }, data: { timerStartedAt: new Date() } });
    await audit(user.id, "timer_start", "TimeEntry", entry.id);
  });
}

export async function stopTimer(entryId: string): Promise<ActionResult> {
  return wrap(async () => {
    const { user, entry } = await loadOwnedEntry(id.parse(entryId));
    if (!entry.timerStartedAt) return;
    await stopRunningTimers(entry.userId);
    await audit(user.id, "timer_stop", "TimeEntry", entry.id);
  });
}

// ---------------------------------------------------------------------------
// Week view
// ---------------------------------------------------------------------------

const cellSchema = z.object({ projectId: id, taskId: id, date: isoDate, hours: z.string().max(20) });

/** Sets the total for one project/task/day cell in the week grid. */
export async function saveWeekCell(input: z.input<typeof cellSchema>): Promise<ActionResult> {
  return wrap(async () => {
    const user = await requireUser();
    const data = cellSchema.parse(input);
    const hours = parseHours(data.hours);
    if (hours === null) throw new Error("Hours must look like 1:30 or 1.5 (maximum 24).");
    const existing = await db.timeEntry.findMany({
      where: { userId: user.id, projectId: data.projectId, taskId: data.taskId, spentDate: parseISODate(data.date), holidayId: null },
    });
    if (existing.length > 1) throw new Error("This day has several entries. Edit them in Day view.");
    const entry = existing[0];
    if (entry) {
      await assertEditable(entry);
      if (entry.timerStartedAt) throw new Error("Stop the running timer before editing this cell.");
      if (hours === 0 && !entry.notes) {
        await db.timeEntry.delete({ where: { id: entry.id } });
        await audit(user.id, "delete", "TimeEntry", entry.id, entry, null);
      } else {
        const updated = await db.timeEntry.update({ where: { id: entry.id }, data: { hours } });
        await audit(user.id, "update", "TimeEntry", entry.id, entry, updated);
      }
    } else if (hours > 0) {
      const rates = await validateAssignment(user.id, data.projectId, data.taskId);
      const created = await db.timeEntry.create({
        data: { userId: user.id, projectId: data.projectId, taskId: data.taskId, spentDate: parseISODate(data.date), hours, ...rates },
      });
      await audit(user.id, "create", "TimeEntry", created.id, null, created);
    }
  });
}

/** Submits a week's time and expenses for approval. */
export async function submitWeek(weekStartIso: string): Promise<ActionResult> {
  return wrap(async () => {
    const user = await requireUser();
    const settings = await getSettings();
    const weekStart = startOfWeek(isoDate.parse(weekStartIso), settings.weekStartsOn);
    const range = { gte: parseISODate(weekStart), lte: parseISODate(addDays(weekStart, 6)) };

    const running = await db.timeEntry.count({ where: { userId: user.id, spentDate: range, timerStartedAt: { not: null } } });
    if (running) throw new Error("Stop your running timer before submitting.");

    const status = settings.requireTimesheetApproval ? "SUBMITTED" : "APPROVED";
    await db.$transaction(async (tx) => {
      const submission = await tx.timesheetSubmission.upsert({
        where: { userId_weekStart: { userId: user.id, weekStart: parseISODate(weekStart) } },
        update: { status, submittedAt: new Date(), reviewedAt: null, reviewedById: null, reviewNote: null },
        create: { userId: user.id, weekStart: parseISODate(weekStart), status },
      });
      const where = { userId: user.id, spentDate: range, status: { in: ["UNSUBMITTED", "REJECTED"] as ("UNSUBMITTED" | "REJECTED")[] } };
      await tx.timeEntry.updateMany({ where, data: { status, submissionId: submission.id } });
      await tx.expense.updateMany({ where, data: { status, submissionId: submission.id } });
    });
    await audit(user.id, "submit", "TimesheetSubmission", null, null, { weekStart });
  });
}

/** Withdraws a submitted week the manager has not reviewed yet. */
export async function withdrawWeek(weekStartIso: string): Promise<ActionResult> {
  return wrap(async () => {
    const user = await requireUser();
    const sub = await db.timesheetSubmission.findUnique({
      where: { userId_weekStart: { userId: user.id, weekStart: parseISODate(isoDate.parse(weekStartIso)) } },
    });
    if (!sub || sub.status !== "SUBMITTED") throw new Error("Nothing to withdraw.");
    await db.$transaction(async (tx) => {
      const where = { submissionId: sub.id, status: "SUBMITTED" as const };
      await tx.timeEntry.updateMany({ where, data: { status: "UNSUBMITTED", submissionId: null } });
      await tx.expense.updateMany({ where, data: { status: "UNSUBMITTED", submissionId: null } });
      // Items approved earlier in this week stay approved.
      const kept = (await tx.timeEntry.count({ where: { submissionId: sub.id } })) + (await tx.expense.count({ where: { submissionId: sub.id } }));
      if (kept) await tx.timesheetSubmission.update({ where: { id: sub.id }, data: { status: "APPROVED" } });
      else await tx.timesheetSubmission.delete({ where: { id: sub.id } });
    });
    await audit(user.id, "withdraw", "TimesheetSubmission", sub.id);
  });
}

/** Copies project/task rows from the most recent earlier week that had time, as zero-hour placeholders. */
export async function copyPreviousRows(weekStartIso: string): Promise<{ ok: true; rows: { projectId: string; taskId: string }[] } | { ok: false; error: string }> {
  try {
    const user = await requireUser();
    const last = await db.timeEntry.findFirst({
      where: { userId: user.id, holidayId: null, spentDate: { lt: parseISODate(isoDate.parse(weekStartIso)) } },
      orderBy: { spentDate: "desc" },
    });
    if (!last) return { ok: true, rows: [] };
    const settings = await getSettings();
    const ws = startOfWeek(toISODate(last.spentDate), settings.weekStartsOn);
    const rows = await db.timeEntry.findMany({
      where: { userId: user.id, holidayId: null, spentDate: { gte: parseISODate(ws), lte: parseISODate(addDays(ws, 6)) } },
      distinct: ["projectId", "taskId"],
      select: { projectId: true, taskId: true },
    });
    return { ok: true, rows };
  } catch {
    return { ok: false, error: "Could not copy rows." };
  }
}
