import { addDays, addMonths, startOfWeek } from "@/lib/time";
import { localParts } from "@/lib/zone";

export type DeadlineRules = { deadlineEvery: string; deadlineHour: number; weekStartsOn: number; defaultTimezone: string };
/** A stretch of days whose time is due together, and the hours until it is due (negative once it has passed). */
export type Period = { from: string; to: string; hoursLeft: number };

const hoursBetween = (aDay: string, aHour: number, bDay: string, bHour: number) => (Date.parse(`${bDay}T00:00:00Z`) - Date.parse(`${aDay}T00:00:00Z`)) / 3_600_000 + bHour - aHour;

/** The period that ends next, and the one before it. Deadlines fall on a period's last day. */
export function periods(rules: DeadlineRules, now = new Date()): { current: Period; previous: Period } {
  const { date, hour } = localParts(now, rules.defaultTimezone);
  const start = rules.deadlineEvery === "week" ? startOfWeek(date, rules.weekStartsOn) : `${date.slice(0, 7)}-01`;
  const next = (d: string, n: number) => (rules.deadlineEvery === "week" ? addDays(d, 7 * n) : addMonths(d, n));
  const period = (from: string): Period => { const to = addDays(next(from, 1), -1); return { from, to, hoursLeft: hoursBetween(date, hour, to, rules.deadlineHour) }; };
  return { current: period(start), previous: period(next(start, -1)) };
}

/** Time up to and including this day is locked, or null when nothing is. */
export function lockedThrough(rules: DeadlineRules & { autoLock: boolean; lockAfterDays: number }, now = new Date()): string | null {
  if (!rules.autoLock) return null;
  let { current: p } = periods(rules, now);
  // Long grace periods can reach back over several weeks.
  for (let i = 0; i < 60; i++) {
    if (p.hoursLeft + rules.lockAfterDays * 24 <= 0) return p.to;
    const to = addDays(p.from, -1), from = rules.deadlineEvery === "week" ? addDays(p.from, -7) : addMonths(p.from, -1);
    p = { from, to, hoursLeft: p.hoursLeft - hoursBetween(to, 0, p.to, 0) };
  }
  return null;
}

/** Which reminder applies now: before the deadline, or in the week after it. */
export function reminderNow(rules: DeadlineRules & { remind: boolean; remindBeforeHours: number; remindAfterHours: number }, now = new Date()): { stage: "before" | "after"; period: Period } | null {
  if (!rules.remind) return null;
  const { current, previous } = periods(rules, now);
  if (current.hoursLeft > 0 && current.hoursLeft <= rules.remindBeforeHours) return { stage: "before", period: current };
  for (const p of [current, previous]) if (p.hoursLeft <= -rules.remindAfterHours && p.hoursLeft > -rules.remindAfterHours - 24 * 7) return { stage: "after", period: p };
  return null;
}
