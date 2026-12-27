// How vacation is earned, carried over and used. No database access, so the
// request form in the browser and the server work out the same numbers.
import { addDays, countWeekdays, parseISODate, toISODate } from "./time";

export type Term = {
  from: string;
  payType: "SALARIED" | "HOURLY";
  weeklyHours: number;
  vacationHours: number; // a year
};
export type LeaveInput = {
  terms: Term[];
  adjustments: { date: string; hours: number }[];
  startMonth: number; // month the leave year starts, 1 to 12
  carryoverDays: number | null; // null = no limit
  payday: string | null; // any payday; null = every two weeks from the start of the leave year
};
export type Used = { start: string; hours: number };

/** Vacation is added every second week, on payday: 1/26 of the year each time. */
const PERIODS = 26;
const PERIOD_DAYS = 14;

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** One day of leave is a fifth of the week, so a week off is always five days, however the hours fall. */
export const hoursPerLeaveDay = (t: Pick<Term, "weeklyHours">) => t.weeklyHours / 5;
export const annualHours = (t: Term) => (t.payType === "SALARIED" ? t.vacationHours : 0);

/** Whether the law sets the day or the company chooses to observe it. */
export const holidayKind = (statutory: boolean) => (statutory ? "Statutory holiday" : "Observed by Aurora");

/** Hours first, with days in brackets at the person's average day: "14h (2 days)". */
export function showHours(hours: number, dayHours: number): string {
  const h = `${round(hours)}h`;
  if (!dayHours || round(hours) === 0) return h;
  const days = Math.round((hours / dayHours) * 10) / 10;
  return `${h} (${days} day${Math.abs(days) === 1 ? "" : "s"})`;
}

/**
 * Hours a holiday adds to someone's timesheet: an average day for salaried
 * people, whichever day it falls on, so everyone gets the same share. Hourly
 * people see the holiday with no hours.
 */
export function holidayHours(date: string, terms: Term[], from: string | null): number {
  if (from && date < from) return 0;
  const t = termOn(terms, date);
  return t?.payType === "SALARIED" ? round(hoursPerLeaveDay(t)) : 0;
}

export function termOn(terms: Term[], date: string): Term | null {
  let found: Term | null = null;
  for (const t of terms) if (t.from <= date && (!found || t.from > found.from)) found = t;
  return found;
}

export function leaveYearStart(date: string, startMonth: number): string {
  const [y, m] = date.split("-").map(Number);
  return `${m >= startMonth ? y : y - 1}-${String(startMonth).padStart(2, "0")}-01`;
}
const nextYear = (start: string) => `${Number(start.slice(0, 4)) + 1}${start.slice(4)}`;
export const leaveYearEnd = (date: string, startMonth: number) => addDays(nextYear(leaveYearStart(date, startMonth)), -1);
export function leaveYearLabel(date: string, startMonth: number): string {
  const y = Number(leaveYearStart(date, startMonth).slice(0, 4));
  return startMonth === 1 ? String(y) : `${y}–${String((y + 1) % 100).padStart(2, "0")}`;
}

export type Ledger = {
  yearStart: string;
  carriedOver: number; // at the start of this leave year, after the limit
  lapsed: number; // lost to the limit at the start of this leave year
  earned: number;
  adjusted: number; // opening balance and corrections dated in this leave year
  used: number;
  balance: number;
};

function firstPaydayOf(yearStart: string, payday: string | null): string {
  if (!payday) return addDays(yearStart, PERIOD_DAYS - 1);
  const gap = Math.round((parseISODate(yearStart).getTime() - parseISODate(payday).getTime()) / 86_400_000);
  return addDays(yearStart, ((-gap % PERIOD_DAYS) + PERIOD_DAYS) % PERIOD_DAYS);
}

/** The balance at the end of `asOf`. Null until the person has working terms. */
export function ledger(input: LeaveInput, used: Used[], asOf: string): Ledger | null {
  const terms = [...input.terms].sort((a, b) => a.from.localeCompare(b.from));
  const first = terms[0]?.from;
  if (!first || first > asOf) return null;

  let carriedOver = 0;
  let lapsed = 0;
  for (let ys = leaveYearStart(first, input.startMonth); ; ys = nextYear(ys)) {
    const end = addDays(nextYear(ys), -1);
    const until = end < asOf ? end : asOf;
    const inYear = (d: string) => d >= ys && d >= first && d <= until;

    let earned = 0;
    let payday = firstPaydayOf(ys, input.payday);
    // Some years hold 27 paydays; the last adds nothing, so nobody earns more than their year.
    for (let n = 0; n < PERIODS && payday <= until; n++, payday = addDays(payday, PERIOD_DAYS)) {
      const t = termOn(terms, payday);
      if (t) earned += annualHours(t) / PERIODS;
    }
    const adjusted = input.adjustments.filter((a) => inYear(a.date)).reduce((s, a) => s + a.hours, 0);
    const taken = used.filter((u) => inYear(u.start)).reduce((s, u) => s + u.hours, 0);
    const balance = carriedOver + earned + adjusted - taken;

    if (end >= asOf) {
      return { yearStart: ys, carriedOver: round(carriedOver), lapsed: round(lapsed), earned: round(earned), adjusted: round(adjusted), used: round(taken), balance: round(balance) };
    }
    // The limit is in days, so it follows the hours the person works. Time owed carries over in full.
    const t = [...terms].reverse().find((x) => x.from <= end && x.payType === "SALARIED");
    const limit = input.carryoverDays === null || !t ? Infinity : input.carryoverDays * hoursPerLeaveDay(t);
    carriedOver = Math.min(balance, limit);
    lapsed = balance - carriedOver;
  }
}

/**
 * Weekdays and hours between two dates, leaving out holidays. People choose
 * their own days, so each weekday is a fifth of their week and a week off is
 * always one week's hours.
 */
export function leaveHours(p: { start: string; end: string; terms: Term[]; fallbackWeekly: number; holidays: string[] }) {
  const off = new Set(p.holidays);
  let days = 0;
  let hours = 0;
  for (let d = p.start; d <= p.end; d = addDays(d, 1)) {
    if (off.has(d) || countWeekdays(d, d) === 0) continue;
    days++;
    hours += (termOn(p.terms, d)?.weeklyHours ?? p.fallbackWeekly) / 5;
  }
  return { days, hours: round(hours) };
}

export const PROVINCES = { AB: "Alberta", BC: "British Columbia" } as const;
export type Province = keyof typeof PROVINCES;
export const isProvince = (v: string): v is Province => v in PROVINCES;

/** Before this, holidays were recorded in Harvest. */
export const HOLIDAYS_FROM_YEAR = 2027;

/** One day, two names: the early August holiday is called something different in each province. */
export const AUGUST_HOLIDAY = "August holiday";
export const holidayName = (name: string, province: string) => (name === AUGUST_HOLIDAY ? (province === "BC" ? "BC Day" : province === "AB" ? "Heritage Day" : name) : name);

// Alberta sets nine general holidays and British Columbia eleven. Aurora gives everyone the same twelve.
const NOT_STATUTORY_IN: Record<string, Province[]> = {
  [AUGUST_HOLIDAY]: ["AB"],
  "National Day for Truth and Reconciliation": ["AB"],
  "Boxing Day": ["AB", "BC"],
};
export const statutoryProvinces = (name: string): Province[] => (Object.keys(PROVINCES) as Province[]).filter((p) => !NOT_STATUTORY_IN[name]?.includes(p));

/** The twelve paid holidays in Aurora's time away policy for a year, on the day they fall. */
export function standardHolidays(year: number): { date: string; name: string; statutoryIn: Province[] }[] {
  const iso = (m: number, d: number) => toISODate(new Date(Date.UTC(year, m - 1, d)));
  const nthMonday = (m: number, n: number) => {
    const dow = new Date(Date.UTC(year, m - 1, 1)).getUTCDay();
    return iso(m, 1 + ((8 - dow) % 7) + (n - 1) * 7);
  };
  const may24 = new Date(Date.UTC(year, 4, 24)).getUTCDay();
  const days = [
    { date: iso(1, 1), name: "New Year's Day" },
    { date: nthMonday(2, 3), name: "Family Day" },
    { date: addDays(easterSunday(year), -2), name: "Good Friday" },
    { date: iso(5, 24 - ((may24 + 6) % 7)), name: "Victoria Day" },
    { date: iso(7, 1), name: "Canada Day" },
    { date: nthMonday(8, 1), name: AUGUST_HOLIDAY },
    { date: nthMonday(9, 1), name: "Labour Day" },
    { date: iso(9, 30), name: "National Day for Truth and Reconciliation" },
    { date: nthMonday(10, 2), name: "Thanksgiving" },
    { date: iso(11, 11), name: "Remembrance Day" },
    { date: iso(12, 25), name: "Christmas Day" },
    { date: iso(12, 26), name: "Boxing Day" },
  ];
  return days.map((d) => ({ ...d, statutoryIn: statutoryProvinces(d.name) }));
}

/** Gregorian calendar, anonymous algorithm. */
function easterSunday(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return toISODate(new Date(Date.UTC(y, Math.floor(n / 31) - 1, (n % 31) + 1)));
}
