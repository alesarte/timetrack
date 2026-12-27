// Pay periods and the parts of a payroll report. No database access, so it can be tested on its own.
import { leaveHours, type Term } from "./leave";
import { addDays, addMonths, parseISODate } from "./time";

export type PeriodKind = "month" | "two-weeks";
export type Period = { kind: PeriodKind; from: string; to: string; previous: string; next: string };

const monthEnd = (first: string) => addDays(addMonths(first, 1), -1);
const days = (a: string, b: string) => Math.round((parseISODate(b).getTime() - parseISODate(a).getTime()) / 86_400_000);

/** The calendar month, or the two weeks ending on payday, that holds a date. */
export function payPeriod(kind: PeriodKind, date: string, payday: string | null): Period {
  if (kind === "two-weeks" && payday) {
    const to = addDays(date, ((days(date, payday) % 14) + 14) % 14), from = addDays(to, -13);
    return { kind, from, to, previous: addDays(from, -1), next: addDays(to, 1) };
  }
  const from = `${date.slice(0, 7)}-01`, to = monthEnd(from);
  return { kind: "month", from, to, previous: addDays(from, -1), next: addDays(to, 1) };
}

export const previousMonth = (today: string) => payPeriod("month", addDays(`${today.slice(0, 7)}-01`, -1), null);

/** The share of a time off request that falls between two dates, for one that crosses the end of a period. */
export function leaveWithin(r: { start: string; end: string; hours: number }, from: string, to: string, who: { terms: Term[]; fallbackWeekly: number; holidays: string[] }): number {
  if (r.end < from || r.start > to) return 0;
  if (r.start >= from && r.end <= to) return r.hours;
  const whole = leaveHours({ ...who, start: r.start, end: r.end }).hours;
  if (!whole) return r.start >= from ? r.hours : 0;
  // The part before a date is worked out the same way in both periods, so the two add up to the request.
  const until = (d: string) => (d < r.start ? 0 : d >= r.end ? r.hours : Math.round((r.hours * leaveHours({ ...who, start: r.start, end: d }).hours / whole) * 100) / 100);
  return Math.round((until(to) - until(addDays(from, -1))) * 100) / 100;
}
