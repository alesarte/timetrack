import "server-only";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/data/settings";
import { reminderNow } from "@/lib/deadline";
import { sendMail } from "@/lib/mail";
import { addDays, countWeekdays, formatDate, parseISODate, startOfWeek, todayIn } from "@/lib/time";
import { clock } from "@/lib/display";

export type Reminder = { userId: string; stage: "before" | "after"; through: string; text: string };

/** Who should be reminded about their timesheet right now, by the company's rules. */
export async function reminders(only?: string): Promise<Reminder[]> {
  const s = await getSettings(), now = reminderNow(s);
  if (!now) return [];
  const { stage, period } = now, today = todayIn(s.defaultTimezone), until = period.to < today ? period.to : today;
  const people = await db.user.findMany({ where: { isActive: true, weeklyCapacityHours: { gt: 0 }, createdAt: { lte: new Date(`${period.to}T23:59:59Z`) }, ...(only ? { id: only } : {}) } });
  const userId = { in: people.map((u) => u.id) }, dates = { gte: parseISODate(period.from), lte: parseISODate(until) };
  let late: Set<string>;
  if (s.remindWho === "capacity") {
    const [worked, away] = await Promise.all([
      db.timeEntry.groupBy({ by: ["userId"], where: { userId, draftFrom: null, spentDate: dates }, _sum: { hours: true } }),
      db.timeOffRequest.groupBy({ by: ["userId"], where: { userId, status: "APPROVED", startDate: dates }, _sum: { totalHours: true } }),
    ]);
    const hours = (id: string) => Number(worked.find((w) => w.userId === id)?._sum.hours ?? 0) + Number(away.find((a) => a.userId === id)?._sum.totalHours ?? 0);
    late = new Set(people.filter((u) => hours(u.id) < (Number(u.weeklyCapacityHours) / 5) * countWeekdays(period.from, until) * (s.remindPercent / 100)).map((u) => u.id));
  } else {
    // Weeks that finished in this period. One that runs past the deadline belongs to the next.
    const weeks: string[] = [];
    for (let w = startOfWeek(period.from, s.weekStartsOn); addDays(w, 6) <= until; w = addDays(w, 7)) if (addDays(w, 6) >= period.from) weeks.push(w);
    const done = await db.timesheetSubmission.findMany({ where: { userId, weekStart: { in: weeks.map(parseISODate) }, status: { in: ["SUBMITTED", "APPROVED"] } }, select: { userId: true } });
    late = new Set(people.filter((u) => done.filter((d) => d.userId === u.id).length < weeks.length).map((u) => u.id));
  }
  const when = `${clock(s.deadlineHour)} on ${formatDate(period.to)}`;
  const text = stage === "before" ? `Timesheets are due by ${when}. Fill in and submit yours.` : `Timesheets were due by ${when}, and yours isn't finished.`;
  return people.filter((u) => late.has(u.id)).map((u) => ({ userId: u.id, stage, through: period.to, text }));
}

/** Emails each reminder once. A failed one is tried again on the next run. */
export async function emailReminders() {
  const s = await getSettings();
  if (!s.remind || !s.remindEmail || !s.mailFrom) return;
  for (const r of await reminders()) {
    const key = `reminder:${r.stage}:${r.through}:${r.userId}`;
    const before = await db.delivery.findUnique({ where: { key } });
    if (before && (before.status === "sent" || before.createdAt.getTime() > Date.now() - 60 * 60 * 1000)) continue;
    const row = await db.delivery.upsert({ where: { key }, create: { kind: "reminder", key, period: r.through }, update: { status: "sending", problem: null, createdAt: new Date() } });
    const u = await db.user.findUniqueOrThrow({ where: { id: r.userId } });
    try {
      await sendMail({ from: s.mailFrom, to: [u.email], subject: r.stage === "before" ? "Your timesheet is due soon" : "Your timesheet is overdue", text: `Hi ${u.firstName},\n\n${r.text}\n\n${process.env.AUTH_URL ?? ""}/time?view=week` });
      await db.delivery.update({ where: { id: row.id }, data: { status: "sent", items: 1, finishedAt: new Date() } });
    } catch (e) {
      await db.delivery.update({ where: { id: row.id }, data: { status: "failed", problem: e instanceof Error ? e.message : "Something went wrong.", finishedAt: new Date() } });
    }
  }
}
