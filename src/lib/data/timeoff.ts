import "server-only";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/data/settings";
import { holidayName, hoursPerLeaveDay, ledger, leaveYearEnd, leaveYearLabel, leaveYearStart, termOn, type LeaveInput, type Ledger, type Term } from "@/lib/leave";
import { parseISODate, toISODate } from "@/lib/time";

export type Request = { id: string; userId: string; typeId: string; start: string; end: string; hours: number; pending: boolean };
export type LeaveData = {
  today: string;
  year: { start: string; end: string; label: string };
  accruing: { id: string; name: string } | null;
  inputFor: (userId: string) => LeaveInput;
  requestsFor: (userId: string, typeId: string) => Request[];
};

/** Everything the balance calculation needs, for one person or for everyone. */
export async function leaveData(today: string, userId?: string): Promise<LeaveData> {
  const who = userId ? { userId } : {};
  const [settings, types, terms, adjustments, requests] = await Promise.all([
    getSettings(),
    db.timeOffType.findMany({ where: { accrues: true, isActive: true } }),
    db.workTerm.findMany({ where: who, orderBy: { effectiveFrom: "asc" } }),
    db.timeOffAdjustment.findMany({ where: who }),
    // A change that is waiting isn't counted: the time off it would replace still is.
    db.timeOffRequest.findMany({ where: { ...who, OR: [{ status: "APPROVED" }, { status: "PENDING", replacesId: null }] } }),
  ]);
  const type = types[0];
  const m = settings.leaveYearStartMonth;
  return {
    today,
    year: { start: leaveYearStart(today, m), end: leaveYearEnd(today, m), label: leaveYearLabel(today, m) },
    accruing: type ? { id: type.id, name: type.name } : null,
    inputFor: (id) => ({
      terms: terms.filter((t) => t.userId === id).map(toTerm),
      adjustments: adjustments.filter((a) => a.userId === id).map((a) => ({ date: toISODate(a.date), hours: Number(a.hours) })),
      startMonth: m,
      payday: settings.firstPayday ? toISODate(settings.firstPayday) : null,
      carryoverDays: type?.carryoverDays == null ? null : Number(type.carryoverDays),
    }),
    requestsFor: (id, typeId) => requests.filter((r) => r.userId === id && r.typeId === typeId).map((r) => ({
      id: r.id, userId: r.userId, typeId: r.typeId, start: toISODate(r.startDate), end: toISODate(r.endDate), hours: Number(r.totalHours), pending: r.status === "PENDING",
    })),
  };
}

export function toTerm(t: { effectiveFrom: Date; payType: "SALARIED" | "HOURLY"; weeklyHours: unknown; vacationHours: unknown }): Term {
  return { from: toISODate(t.effectiveFrom), payType: t.payType, weeklyHours: Number(t.weeklyHours), vacationHours: Number(t.vacationHours) };
}

export type Earned = {
  term: Term | null; // how they work today
  now: Ledger | null; // approved leave up to today
  booked: number; // approved, not started
  pending: number;
  yearEnd: number; // balance on the last day of the leave year if everything booked and pending goes ahead
  dayHours: number;
};

export function earnedLeave(d: LeaveData, userId: string): Earned {
  const input = d.inputFor(userId);
  const used = d.accruing ? d.requestsFor(userId, d.accruing.id) : [];
  const term = termOn(input.terms, d.today);
  const inYear = used.filter((r) => r.start <= d.year.end);
  const sum = (rows: Request[]) => rows.reduce((s, r) => s + r.hours, 0);
  return {
    term,
    now: ledger(input, used.filter((r) => !r.pending), d.today),
    booked: sum(inYear.filter((r) => !r.pending && r.start > d.today)),
    pending: sum(inYear.filter((r) => r.pending)),
    yearEnd: ledger(input, used, d.year.end)?.balance ?? 0,
    dayHours: term ? hoursPerLeaveDay(term) : 0,
  };
}

/**
 * What would be left on the last day of a request, counting it and everything
 * else approved or pending by then. Null when there is no limit to compare with.
 */
export function leftAfter(d: LeaveData, r: { ids?: string[]; userId: string; typeId: string; start: string; end: string; hours: number }, yearlyLimit: number): number | null {
  const others = d.requestsFor(r.userId, r.typeId).filter((x) => !r.ids?.includes(x.id));
  if (r.typeId === d.accruing?.id) return ledger(d.inputFor(r.userId), [...others, r], r.end)?.balance ?? null;
  if (yearlyLimit === 0) return null;
  const m = d.inputFor(r.userId).startMonth;
  const start = leaveYearStart(r.start, m), end = leaveYearEnd(r.start, m);
  const used = others.filter((x) => x.start >= start && x.start <= end).reduce((s, x) => s + x.hours, 0);
  return Math.round((yearlyLimit - used - r.hours) * 100) / 100;
}

/** Hours allowed in the leave year containing `date`; 0 = no limit. Allowances are filed under the year the leave year starts in. */
export async function yearlyLimit(userId: string, type: { id: string; defaultAnnualHours: unknown }, date: string): Promise<number> {
  const { leaveYearStartMonth } = await getSettings();
  const year = Number(leaveYearStart(date, leaveYearStartMonth).slice(0, 4));
  const own = await db.timeOffAllowance.findUnique({ where: { userId_typeId_year: { userId, typeId: type.id, year } } });
  return Number(own?.hours ?? type.defaultAnnualHours);
}

export type Balance = { typeId: string; name: string; isPaid: boolean; allowance: number; used: number; pending: number; remaining: number; unlimited: boolean };

/** Types with a fixed yearly allowance or no limit (e.g. sick leave), for the current leave year. */
export async function fixedBalances(d: LeaveData, userId: string): Promise<Balance[]> {
  const [types, overrides] = await Promise.all([
    db.timeOffType.findMany({ where: { isActive: true, accrues: false }, orderBy: { name: "asc" } }),
    db.timeOffAllowance.findMany({ where: { userId, year: Number(d.year.start.slice(0, 4)) } }),
  ]);
  return types.map((t) => {
    const allowance = Number(overrides.find((o) => o.typeId === t.id)?.hours ?? t.defaultAnnualHours);
    const rows = d.requestsFor(userId, t.id).filter((r) => r.start >= d.year.start && r.start <= d.year.end);
    const sum = (pending: boolean) => rows.filter((r) => r.pending === pending).reduce((s, r) => s + r.hours, 0);
    const used = sum(false), pending = sum(true);
    return { typeId: t.id, name: t.name, isPaid: t.isPaid, allowance, used, pending, remaining: allowance - used - pending, unlimited: allowance === 0 };
  });
}

export async function holidaysBetween(from: string, to: string) {
  const rows = await db.holiday.findMany({ where: { date: { gte: parseISODate(from), lte: parseISODate(to) } }, orderBy: { date: "asc" } });
  return rows.map((h) => ({ id: h.id, date: toISODate(h.date), name: h.name, statutoryIn: h.statutoryIn }));
}

/** A holiday as it applies to someone in a province. */
export const holidayFor = (h: { name: string; statutoryIn: string[] }, province: string) => ({ name: holidayName(h.name, province), statutory: h.statutoryIn.includes(province) });

export type HolidayHours = { userId: string; date: string; name: string; statutory: boolean; hours: number };

/** Every holiday in the range for each person, with the hours recorded for it (0 for hourly staff). */
export async function holidayHoursFor(userIds: string[], from: string, to: string): Promise<HolidayHours[]> {
  const [holidays, people, entries] = await Promise.all([
    holidaysBetween(from, to),
    db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, province: true } }),
    db.timeEntry.findMany({ where: { userId: { in: userIds }, holidayId: { not: null }, spentDate: { gte: parseISODate(from), lte: parseISODate(to) } }, select: { userId: true, holidayId: true, hours: true } }),
  ]);
  const hours = new Map(entries.map((e) => [`${e.userId} ${e.holidayId}`, Number(e.hours)]));
  const provinces = new Map(people.map((u) => [u.id, u.province]));
  return userIds.flatMap((userId) => holidays.map((h) => ({ userId, date: h.date, ...holidayFor(h, provinces.get(userId) ?? ""), hours: hours.get(`${userId} ${h.id}`) ?? 0 })));
}

export type CalendarData = {
  people: { id: string; name: string }[];
  requests: { userId: string; start: string; end: string; pending: boolean; label: string }[];
  holidays: { date: string; name: string; statutory: boolean }[];
};

/** Everyone's time off between two dates. Requests still waiting show to administrators and to the person who asked. */
export async function teamCalendar(viewer: { id: string; province: string }, isAdmin: boolean, from: string, to: string): Promise<CalendarData> {
  const [people, requests, holidays] = await Promise.all([
    db.user.findMany({ where: { isActive: true }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true } }),
    db.timeOffRequest.findMany({
      where: {
        startDate: { lte: parseISODate(to) }, endDate: { gte: parseISODate(from) },
        OR: [{ status: "APPROVED" }, { status: "PENDING", ...(isAdmin ? {} : { userId: viewer.id }) }],
      },
      include: { type: true }, orderBy: { startDate: "asc" },
    }),
    holidaysBetween(from, to),
  ]);
  return {
    people: people.map((u) => ({ id: u.id, name: `${u.firstName} ${u.lastName}` })),
    requests: requests.map((r) => ({
      userId: r.userId, start: toISODate(r.startDate), end: toISODate(r.endDate), pending: r.status === "PENDING",
      // The type (e.g. sick leave) is private: only administrators and the person see it.
      label: (isAdmin || r.userId === viewer.id ? r.type.name : "Away") + (r.status === "PENDING" ? ", waiting for approval" : ""),
    })),
    holidays: holidays.map((h) => ({ date: h.date, ...holidayFor(h, viewer.province) })),
  };
}
