import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getSettings } from "@/lib/data/settings";
import { lockedThrough } from "@/lib/deadline";
import { addDays, formatDate, parseISODate, startOfWeek } from "@/lib/time";

const REVISABLE = { in: ["UNSUBMITTED", "REJECTED"] as ("UNSUBMITTED" | "REJECTED")[] };

/** Hands in a week's time and expenses. With approval switched off they are approved right away. */
export async function submitFor(userId: string, day: string, actorId: string | null) {
  const s = await getSettings(), weekStart = startOfWeek(day, s.weekStartsOn), start = parseISODate(weekStart);
  const range = { gte: start, lte: parseISODate(addDays(weekStart, 6)) }, status = s.requireTimesheetApproval ? "SUBMITTED" : "APPROVED";
  if (await db.timeEntry.count({ where: { userId, spentDate: range, timerStartedAt: { not: null } } })) throw new Error("Stop your running timer before submitting.");
  await db.$transaction(async (tx) => {
    const submission = await tx.timesheetSubmission.upsert({
      where: { userId_weekStart: { userId, weekStart: start } },
      update: { status, submittedAt: new Date(), reviewedAt: null, reviewedById: null, reviewNote: null },
      create: { userId, weekStart: start, status },
    });
    const where = { userId, spentDate: range, status: REVISABLE };
    await tx.timeEntry.updateMany({ where, data: { status, submissionId: submission.id } });
    await tx.expense.updateMany({ where, data: { status, submissionId: submission.id } });
  });
  await audit(actorId, actorId ? "submit" : "submit_automatically", "TimesheetSubmission", null, null, { userId, weekStart });
}

/** Throws when a day is past the company's deadline. Administrators can still change it, and so can anyone whose week was sent back. */
export async function assertUnlocked(actor: { role: string }, ownerId: string, date: string) {
  const s = await getSettings(), through = lockedThrough(s);
  if (!through || date > through || actor.role === "ADMIN") return;
  const week = await db.timesheetSubmission.findUnique({ where: { userId_weekStart: { userId: ownerId, weekStart: parseISODate(startOfWeek(date, s.weekStartsOn)) } } });
  if (week?.status !== "REJECTED") throw new Error(`Timesheets are locked up to ${formatDate(through)}. Ask an administrator to make this change.`);
}

/** Once a deadline has locked a week, hands in whatever was left unsubmitted. Weeks that run past the deadline wait for the next one. */
export async function submitLockedWeeks() {
  const s = await getSettings(), through = lockedThrough(s);
  if (!s.autoSubmit || !through) return;
  const current = startOfWeek(through, s.weekStartsOn), lastDay = addDays(current, 6) <= through ? addDays(current, 6) : addDays(current, -1);
  // Recent weeks only, so switching this on never sweeps up years of history.
  const where = { spentDate: { gte: parseISODate(addDays(through, -45)), lte: parseISODate(lastDay) }, status: "UNSUBMITTED" as const };
  const select = { userId: true, spentDate: true };
  const [time, expenses] = await Promise.all([db.timeEntry.findMany({ where, select }), db.expense.findMany({ where, select })]);
  const weeks = new Set([...time, ...expenses].map((e) => `${e.userId} ${startOfWeek(e.spentDate.toISOString().slice(0, 10), s.weekStartsOn)}`));
  for (const w of weeks) {
    const [userId, start] = w.split(" ");
    await submitFor(userId, start, null).catch((e) => console.error("[schedule] A week couldn't be submitted:", e instanceof Error ? e.message : e));
  }
}
