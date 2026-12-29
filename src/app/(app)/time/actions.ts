"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, canActOnEntry } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { getSettings } from "@/lib/data/settings";
import { parseHours, parseISODate, todayIn, toISODate, addDays, startOfWeek } from "@/lib/time";
import { resolveBillableRate } from "@/lib/rates";
import { assertUnlocked, submitFor } from "@/lib/data/submissions";
import { CHECKED, rememberMeetings } from "@/lib/data/drafts";
import { findOrPropose, unlistedProject } from "@/lib/data/proposals";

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

/** Throws if the entry is submitted, approved (when locking is on), invoiced or past the deadline. */
async function assertEditable(actor: { role: string }, entry: { status: string; invoiceId: string | null; userId: string; spentDate: Date }) {
  const settings = await getSettings();
  if (entry.invoiceId) throw new Error("This time has been invoiced and is locked.");
  if (entry.status === "SUBMITTED") throw new Error("This time is submitted for approval. Withdraw the week to make changes.");
  if (entry.status === "APPROVED" && settings.lockApprovedTime) throw new Error("This time is approved and locked.");
  await assertUnlocked(actor, entry.userId, toISODate(entry.spentDate));
}

async function loadOwnedEntry(entryId: string) {
  const user = await requireUser();
  const entry = await db.timeEntry.findUnique({ where: { id: entryId } });
  if (!entry || !(await canActOnEntry(user, entry.userId))) throw new Error("Entry not found.");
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
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Check what you entered." };
    const msg = e instanceof Error && !/prisma|sql|constraint/i.test(e.message) ? e.message : "Something went wrong. Please try again.";
    if (!(e instanceof Error) || msg !== e.message) console.error(e);
    return { ok: false, error: msg };
  }
}

// ---------------------------------------------------------------------------
// actions
// ---------------------------------------------------------------------------

/** What to record time against: a project and task, or the name of a project that isn't set up yet. */
const target = {
  projectId: z.string().max(40).default(""),
  taskId: z.string().max(40).default(""),
  newProject: z.object({ name: z.string().trim().min(1, "Enter the project's name.").max(200), client: z.string().trim().max(200).default("") }).nullish(),
};
type Target = { projectId: string; taskId: string; newProject?: { name: string; client: string } | null };

async function resolveTarget(userId: string, t: Target) {
  if (!t.newProject) {
    if (!t.projectId || !t.taskId) throw new Error("Choose a project and a task.");
    return { projectId: t.projectId, taskId: t.taskId, proposalId: null, ...(await validateAssignment(userId, t.projectId, t.taskId)) };
  }
  const { name, client } = t.newProject;
  const owner = await db.user.findUniqueOrThrow({ where: { id: userId } });
  return db.$transaction(async (tx) => {
    const hold = await unlistedProject(tx);
    const proposal = await findOrPropose(tx, userId, name, client || null);
    return { ...hold, proposalId: proposal.id, isBillable: false, billableRate: null, costRate: owner.costRate };
  });
}

async function describe(notes: string) {
  const text = notes.trim();
  if (!text && (await getSettings()).requireNotes) throw new Error("Add a description of the work.");
  return text || null;
}

const entrySchema = z.object({
  ...target,
  date: isoDate,
  hours: z.string().max(20).default(""),
  notes: z.string().max(5000).default(""),
});

/** Entries Claude logs through the connector are drafts, like Auto's. */
export async function createEntry(input: z.input<typeof entrySchema>, draftFrom?: "claude"): Promise<ActionResult> {
  return wrap(async () => {
    const user = await requireUser(), draft = z.literal("claude").optional().parse(draftFrom);
    const data = entrySchema.parse(input);
    const hours = parseHours(data.hours);
    if (hours === null) throw new Error("Hours must look like 1:30 or 1.5 (maximum 24).");
    const notes = draft ? data.notes.trim() || null : await describe(data.notes); // a draft can wait for its description
    await assertUnlocked(user, user.id, data.date);
    const against = await resolveTarget(user.id, data);

    // Blank hours on today means "start a timer", as in Harvest.
    const startTimer = data.hours.trim() === "" && data.date === todayIn(user.timezone);
    if (startTimer) await stopRunningTimers(user.id);

    const entry = await db.timeEntry.create({
      data: {
        userId: user.id,
        spentDate: parseISODate(data.date),
        hours,
        notes,
        ...against,
        timerStartedAt: startTimer ? new Date() : null,
        ...(draft ? { draftFrom: draft, draftNote: "logged from Claude" } : {}),
      },
    });
    await audit(user.id, "create", "TimeEntry", entry.id, null, entry);
  });
}

export async function updateEntry(entryId: string, input: z.input<typeof entrySchema>, draftFrom?: "claude"): Promise<ActionResult> {
  return wrap(async () => {
    const draft = z.literal("claude").optional().parse(draftFrom);
    const { user, entry } = await loadOwnedEntry(id.parse(entryId));
    await assertEditable(user, entry);
    const data = entrySchema.parse(input);
    const hours = parseHours(data.hours);
    if (hours === null) throw new Error("Hours must look like 1:30 or 1.5 (maximum 24).");
    const notes = draft ? data.notes.trim() || null : await describe(data.notes);
    if (data.date !== toISODate(entry.spentDate)) await assertUnlocked(user, entry.userId, data.date);
    const against = await resolveTarget(entry.userId, data);
    // Editing hours on a running timer restarts the running segment from now.
    const updated = await db.timeEntry.update({
      where: { id: entry.id },
      data: {
        spentDate: parseISODate(data.date),
        hours,
        notes,
        ...against,
        timerStartedAt: entry.timerStartedAt ? new Date() : null,
        // An edit by its owner counts as checking it. One made by Claude has to be checked again.
        ...(draft ? { draftFrom: draft, draftNote: "changed from Claude" } : entry.userId === user.id ? CHECKED : {}),
      },
    });
    if (!draft && entry.draftFrom && entry.userId === user.id && !against.proposalId) await rememberMeetings(db, user.id, entry.draftMeetings, against);
    await audit(user.id, "update", "TimeEntry", entry.id, entry, updated);
  });
}

/** Turns a draft into a regular entry. One at a time, on purpose. */
export async function verifyEntry(entryId: string, description?: string): Promise<ActionResult> {
  return wrap(async () => {
    const { user, entry } = await loadOwnedEntry(id.parse(entryId));
    if (entry.userId !== user.id) throw new Error("Only the person whose time it is can verify a draft.");
    if (!entry.draftFrom) return;
    // Still allowed after a deadline locks the week, or the draft could never be settled.
    if (entry.invoiceId || !["UNSUBMITTED", "REJECTED"].includes(entry.status)) throw new Error("This time can't be changed any more.");
    const notes = await describe(z.string().max(5000).optional().parse(description) ?? entry.notes ?? "");
    const updated = await db.timeEntry.update({ where: { id: entry.id }, data: { notes, ...CHECKED } });
    if (!entry.proposalId) await rememberMeetings(db, user.id, entry.draftMeetings, { projectId: entry.projectId, taskId: entry.taskId });
    await audit(user.id, "verify", "TimeEntry", entry.id, entry, updated);
  });
}

export async function deleteEntry(entryId: string): Promise<ActionResult> {
  return wrap(async () => {
    const { user, entry } = await loadOwnedEntry(id.parse(entryId));
    // A draft was never counted, so it can go even after a deadline.
    if (!(entry.draftFrom && !entry.invoiceId && ["UNSUBMITTED", "REJECTED"].includes(entry.status))) await assertEditable(user, entry);
    await db.timeEntry.delete({ where: { id: entry.id } });
    await audit(user.id, "delete", "TimeEntry", entry.id, entry, null);
  });
}

export async function startTimer(entryId: string): Promise<ActionResult> {
  return wrap(async () => {
    const { user, entry } = await loadOwnedEntry(id.parse(entryId));
    if (entry.userId !== user.id) throw new Error("You can only run your own timers.");
    if (!entry.notes?.trim() && (await getSettings()).requireNotes) throw new Error("Add a description first, using Edit.");
    const today = todayIn(user.timezone);
    await stopRunningTimers(user.id);

    if (toISODate(entry.spentDate) !== today) {
      // Restarting an entry from another day starts a fresh copy today.
      const rates = entry.proposalId
        ? { isBillable: false, billableRate: null, costRate: user.costRate, proposalId: entry.proposalId }
        : await validateAssignment(user.id, entry.projectId, entry.taskId);
      const copy = await db.timeEntry.create({
        data: {
          userId: user.id, projectId: entry.projectId, taskId: entry.taskId,
          spentDate: parseISODate(today), hours: 0, notes: entry.notes, ...rates, timerStartedAt: new Date(),
        },
      });
      await audit(user.id, "create", "TimeEntry", copy.id, null, copy);
      return;
    }
    await assertEditable(user, entry);
    await db.timeEntry.update({ where: { id: entry.id }, data: { timerStartedAt: new Date(), ...CHECKED } });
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

const cellSchema = z.object({ ...target, proposalId: z.string().max(40).nullish(), date: isoDate, hours: z.string().max(20), notes: z.string().max(5000).optional() });

/** Sets the total for one project/task/day cell in the week grid. */
export async function saveWeekCell(input: z.input<typeof cellSchema>): Promise<ActionResult> {
  return wrap(async () => {
    const user = await requireUser();
    const data = cellSchema.parse(input);
    const hours = parseHours(data.hours);
    if (hours === null) throw new Error("Hours must look like 1:30 or 1.5 (maximum 24).");
    const spentDate = parseISODate(data.date);
    const existing = data.newProject ? [] : await db.timeEntry.findMany({
      where: { userId: user.id, projectId: data.projectId, taskId: data.taskId, proposalId: data.proposalId ?? null, spentDate, holidayId: null },
    });
    if (existing.length > 1) throw new Error("This day has several entries. Edit them in Day view.");
    const entry = existing[0];
    if (entry) {
      await assertEditable(user, entry);
      if (entry.timerStartedAt) throw new Error("Stop the running timer before editing this cell.");
      if (hours === 0) {
        await db.timeEntry.delete({ where: { id: entry.id } });
        await audit(user.id, "delete", "TimeEntry", entry.id, entry, null);
      } else {
        const notes = await describe(data.notes ?? entry.notes ?? "");
        const updated = await db.timeEntry.update({ where: { id: entry.id }, data: { hours, notes, ...CHECKED } });
        if (entry.draftFrom && !entry.proposalId) await rememberMeetings(db, user.id, entry.draftMeetings, { projectId: entry.projectId, taskId: entry.taskId });
        await audit(user.id, "update", "TimeEntry", entry.id, entry, updated);
      }
    } else if (hours > 0) {
      await assertUnlocked(user, user.id, data.date);
      const notes = await describe(data.notes ?? "");
      // A row for a project that isn't set up yet names it again, so its time stays together.
      const proposal = data.proposalId ? await db.projectProposal.findFirst({ where: { id: data.proposalId, status: "PENDING", timeEntries: { some: { userId: user.id } } } }) : null;
      if (data.proposalId && !proposal) throw new Error("That project has been set up. Reload the page to see it.");
      const against = await resolveTarget(user.id, proposal ? { ...data, newProject: { name: proposal.name, client: proposal.clientName ?? "" } } : data);
      const created = await db.timeEntry.create({ data: { userId: user.id, spentDate, hours, notes, ...against } });
      await audit(user.id, "create", "TimeEntry", created.id, null, created);
    }
  });
}

/** Submits a week's time and expenses for approval. */
export async function submitWeek(weekStartIso: string): Promise<ActionResult> {
  return wrap(async () => {
    const user = await requireUser();
    await submitFor(user.id, isoDate.parse(weekStartIso), user.id);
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
      where: { userId: user.id, holidayId: null, proposalId: null, spentDate: { lt: parseISODate(isoDate.parse(weekStartIso)) } },
      orderBy: { spentDate: "desc" },
    });
    if (!last) return { ok: true, rows: [] };
    const settings = await getSettings();
    const ws = startOfWeek(toISODate(last.spentDate), settings.weekStartsOn);
    const rows = await db.timeEntry.findMany({
      where: { userId: user.id, holidayId: null, proposalId: null, spentDate: { gte: parseISODate(ws), lte: parseISODate(addDays(ws, 6)) } },
      distinct: ["projectId", "taskId"],
      select: { projectId: true, taskId: true },
    });
    return { ok: true, rows };
  } catch {
    return { ok: false, error: "Could not copy rows." };
  }
}

/** Adds a project to, or takes it off, the signed-in person's own shortlist. */
export async function starProject(projectId: string, on: boolean): Promise<ActionResult> {
  const user = await requireUser();
  const { count } = await db.projectUser.updateMany({ where: { projectId: id.parse(projectId), userId: user.id, isActive: true }, data: { isStarred: z.boolean().parse(on) } });
  if (!count) return { ok: false, error: "You are not assigned to that project." };
  revalidatePath("/time");
  revalidatePath("/expenses");
  return { ok: true };
}
