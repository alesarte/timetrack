import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getSettings } from "@/lib/data/settings";
import { lockedThrough } from "@/lib/deadline";
import { addDays, formatDate, parseISODate, startOfWeek } from "@/lib/time";

const REVISABLE = { in: ["UNSUBMITTED", "REJECTED"] as ("UNSUBMITTED" | "REJECTED")[] };

/** Hands in a week's time and expenses. Only the person can do this; nothing is submitted for them. With approval switched off they are approved right away. */
export async function submitFor(userId: string, day: string, actorId: string) {
  const s = await getSettings(), weekStart = startOfWeek(day, s.weekStartsOn), start = parseISODate(weekStart);
  const range = { gte: start, lte: parseISODate(addDays(weekStart, 6)) }, status = s.requireTimesheetApproval ? "SUBMITTED" : "APPROVED";
  if (await db.timeEntry.count({ where: { userId, spentDate: range, timerStartedAt: { not: null } } })) throw new Error("Stop your running timer before submitting.");
  await db.$transaction(async (tx) => {
    const drafts = await tx.timeEntry.count({ where: { userId, spentDate: range, draftFrom: { not: null } } });
    if (drafts) throw new Error(`Check the ${drafts === 1 ? "draft" : `${drafts} drafts`} in this week before submitting it.`);
    const loose = await tx.expense.count({ where: { userId, spentDate: range, status: REVISABLE, confirmedAt: null, harvestId: null } });
    if (loose) throw new Error(`Open Expenses and check the ${loose === 1 ? "expense" : `${loose} expenses`} marked "To check" before submitting this week.`);
    const submission = await tx.timesheetSubmission.upsert({
      where: { userId_weekStart: { userId, weekStart: start } },
      update: { status, submittedAt: new Date(), reviewedAt: null, reviewedById: null, reviewNote: null },
      create: { userId, weekStart: start, status },
    });
    const where = { userId, spentDate: range, status: REVISABLE };
    await tx.timeEntry.updateMany({ where, data: { status, submissionId: submission.id } });
    await tx.expense.updateMany({ where, data: { status, submissionId: submission.id } });
  });
  await audit(actorId, "submit", "TimesheetSubmission", null, null, { userId, weekStart });
}

/** Throws when a day is past the company's deadline. Administrators can still change it, and so can anyone whose week was sent back. */
export async function assertUnlocked(actor: { role: string }, ownerId: string, date: string) {
  const s = await getSettings(), through = lockedThrough(s);
  if (!through || date > through || actor.role === "ADMIN") return;
  const week = await db.timesheetSubmission.findUnique({ where: { userId_weekStart: { userId: ownerId, weekStart: parseISODate(startOfWeek(date, s.weekStartsOn)) } } });
  if (week?.status !== "REJECTED") throw new Error(`Timesheets are locked up to ${formatDate(through)}. Ask an administrator to make this change.`);
}
