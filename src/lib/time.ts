import { clock, display } from "./display";
import { localParts } from "./zone";

// Date helpers work on ISO "YYYY-MM-DD" strings to avoid timezone drift.
// Postgres DATE columns come back from Prisma as UTC midnight.

export function toISODate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function parseISODate(s: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error(`Invalid date: ${s}`);
  const d = new Date(`${s}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid date: ${s}`);
  return d;
}

export function addDays(iso: string, n: number): string {
  const d = parseISODate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return toISODate(d);
}

/** The same day in another month, or that month's last day when it is shorter. */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return toISODate(new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))));
}

export function formatMonth(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { month: "long", year: "numeric", timeZone: "UTC" }).format(parseISODate(iso));
}

/** First day of the week containing `iso`. weekStartsOn: 0 = Sunday, 1 = Monday. */
export function startOfWeek(iso: string, weekStartsOn = 1): string {
  const d = parseISODate(iso);
  const diff = (d.getUTCDay() - weekStartsOn + 7) % 7;
  return addDays(iso, -diff);
}

export function weekDays(weekStartIso: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStartIso, i));
}

/** Today's date in a given IANA timezone. */
export function todayIn(timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
}

/** Format decimal hours as "1:30" (default) or "1.50". */
export function formatHours(hours: number, format: "hhmm" | "decimal" = "hhmm"): string {
  if (format === "decimal") return hours.toFixed(2);
  const totalMinutes = Math.round(hours * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}:${m.toString().padStart(2, "0")}`;
}

/**
 * Accepts the inputs people actually type: "1:30", "1.5", "1,5", ".75", "90m", "2h", "1h 15m".
 * Returns hours rounded to 2 decimals, or null if it cannot be parsed.
 */
export function parseHours(input: string): number | null {
  const s = input.trim().toLowerCase().replace(",", ".");
  if (s === "") return 0;
  let hours: number | null = null;
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{1,2}):([0-5]?\d)$/))) hours = Number(m[1]) + Number(m[2]) / 60;
  else if ((m = s.match(/^(\d*\.?\d+)\s*h?$/))) hours = Number(m[1]);
  else if ((m = s.match(/^(\d+)\s*m(in)?$/))) hours = Number(m[1]) / 60;
  else if ((m = s.match(/^(\d+)\s*h\s*(\d+)\s*m(in)?$/))) hours = Number(m[1]) + Number(m[2]) / 60;
  if (hours === null || !Number.isFinite(hours) || hours < 0 || hours > 24) return null;
  return Math.round(hours * 100) / 100;
}

/** Hours including the currently running timer segment. */
export function liveHours(entry: { hours: number; timerStartedAt: Date | string | null }, now = Date.now()): number {
  if (!entry.timerStartedAt) return entry.hours;
  const started = new Date(entry.timerStartedAt).getTime();
  return entry.hours + Math.max(0, now - started) / 3_600_000;
}

const words = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-CA", { ...o, timeZone: "UTC" }).format(parseISODate(iso));

/** A date with its year, in the company's chosen style. */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  switch (display().date) {
    case "mdy": return `${m}/${d}/${y}`;
    case "dmy": return `${d}/${m}/${y}`;
    case "ymd": return iso;
    default: return words(iso, { day: "numeric", month: "short", year: "numeric" });
  }
}

export function formatDateLong(iso: string): string {
  return display().date === "words" ? words(iso, { weekday: "long", day: "numeric", month: "long" }) : `${words(iso, { weekday: "long" })}, ${formatDate(iso)}`;
}

/** A moment, with its time of day. */
export function formatMoment(d: Date, zone: string): string {
  const { date, hour } = localParts(d, zone);
  return `${formatDate(date)}, ${clock(Math.floor(hour), Math.round((hour % 1) * 60))}`;
}

/** The calendar date of a moment, in the company's style. */
export const formatDay = (d: Date, zone: string) => formatDate(localParts(d, zone).date);

/** A date without its year, where the year is plain from its surroundings. */
export function formatDateShort(iso: string): string {
  const [, m, d] = iso.split("-");
  switch (display().date) {
    case "mdy": return `${m}/${d}`;
    case "dmy": return `${d}/${m}`;
    case "ymd": return `${m}-${d}`;
    default: return words(iso, { day: "numeric", month: "short" });
  }
}

export function weekdayShort(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { weekday: "short", timeZone: "UTC" }).format(parseISODate(iso));
}

/** Monday-to-Friday days between two dates, inclusive. */
export function countWeekdays(startIso: string, endIso: string): number {
  if (endIso < startIso) return 0;
  let n = 0;
  for (let d = startIso; d <= endIso; d = addDays(d, 1)) {
    const day = parseISODate(d).getUTCDay();
    if (day !== 0 && day !== 6) n++;
  }
  return n;
}
