import "server-only";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { addDays, parseISODate, startOfWeek, toISODate } from "@/lib/time";

// Time written by Auto, or by Claude through the connector, is a draft until its owner verifies or edits it.
// Until then it isn't in reports, budgets, payroll or invoices, and its week can't be submitted.

/** What an entry loses once its owner has checked it. */
export const CHECKED = { draftFrom: null, draftNote: null, draftMeetings: [] as string[] };

/** Remembers where a person puts a meeting, for the next time it comes up. */
export async function rememberMeetings(tx: Prisma.TransactionClient, userId: string, titles: string[], to: { projectId: string; taskId: string }) {
  for (const t of new Set(titles.map((x) => x.trim().toLowerCase().slice(0, 200)).filter(Boolean))) {
    await tx.meetingHabit.upsert({ where: { userId_title: { userId, title: t } }, create: { userId, title: t, ...to }, update: to });
  }
}

/** Days that still have drafts to check, oldest first. */
export async function draftDays(userId: string): Promise<string[]> {
  const rows = await db.timeEntry.findMany({ where: { userId, draftFrom: { not: null } }, distinct: ["spentDate"], select: { spentDate: true }, orderBy: { spentDate: "asc" } });
  return rows.map((r) => toISODate(r.spentDate));
}

/**
 * The oldest finished week with time its owner hasn't submitted. Only time entered here counts:
 * years of imported history were never meant to be submitted.
 */
export async function weekToSubmit(userId: string, today: string, weekStartsOn: number): Promise<{ start: string; others: number } | null> {
  const thisWeek = startOfWeek(today, weekStartsOn);
  const rows = await db.timeEntry.findMany({
    where: { userId, harvestId: null, holidayId: null, status: { in: ["UNSUBMITTED", "REJECTED"] }, spentDate: { gte: parseISODate(addDays(thisWeek, -70)), lt: parseISODate(thisWeek) } },
    distinct: ["spentDate"], select: { spentDate: true }, orderBy: { spentDate: "asc" },
  });
  const weeks = [...new Set(rows.map((r) => startOfWeek(toISODate(r.spentDate), weekStartsOn)))];
  return weeks.length ? { start: weeks[0], others: weeks.length - 1 } : null;
}
