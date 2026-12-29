import "server-only";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/data/settings";
import { holidayHoursFor, leaveData } from "@/lib/data/timeoff";
import { holidayKind, termOn } from "@/lib/leave";
import { leaveWithin } from "@/lib/payroll";
import { parseISODate, toISODate } from "@/lib/time";
import { toCsv } from "@/lib/csv";

const r2 = (n: number) => Math.round(n * 100) / 100;

export type PayrollPerson = {
  id: string; name: string; pay: "Salaried" | "Hourly" | "Contractor" | "Not set up";
  worked: number; // on ordinary days
  workedOnHolidays: number;
  holiday: number; // added for the holiday itself
  leave: Map<string, number>; // by time off type
  total: number; // everything except unpaid time off
  waiting: number; // hours in the period not yet approved
};
export type PayrollHoliday = { userId: string; name: string; date: string; holiday: string; statutory: boolean; hours: number; worked: number };
export type Payroll = { from: string; to: string; people: PayrollPerson[]; types: { id: string; name: string; isPaid: boolean }[]; holidays: PayrollHoliday[]; /** Hours nobody has checked yet. Not in any total. */ drafts: { name: string; hours: number }[] };

/** Hours for each person between two dates, with holidays and work on holidays kept apart. */
export async function payroll(from: string, to: string): Promise<Payroll> {
  const range = { gte: parseISODate(from), lte: parseISODate(to) };
  const [users, everything, requests, types, leave] = await Promise.all([
    db.user.findMany({ orderBy: [{ firstName: "asc" }, { lastName: "asc" }] }),
    db.timeEntry.findMany({ where: { spentDate: range }, select: { userId: true, spentDate: true, hours: true, holidayId: true, status: true, draftFrom: true } }),
    db.timeOffRequest.findMany({ where: { status: "APPROVED", startDate: { lte: range.lte }, endDate: { gte: range.gte } } }),
    db.timeOffType.findMany({ orderBy: { name: "asc" } }),
    leaveData(to),
  ]);
  const entries = everything.filter((e) => !e.draftFrom);
  // Everyone here now, and anyone who has left but has hours or time off in the period.
  const staff = users.filter((u) => u.isActive || entries.some((e) => e.userId === u.id) || requests.some((r) => r.userId === u.id));
  // A request can start before the period, so its holidays are needed too.
  const first = requests.reduce((d, r) => (toISODate(r.startDate) < d ? toISODate(r.startDate) : d), from);
  const last = requests.reduce((d, r) => (toISODate(r.endDate) > d ? toISODate(r.endDate) : d), to);
  const allHolidays = [...new Set((await db.holiday.findMany({ where: { date: { gte: parseISODate(first), lte: parseISODate(last) } } })).map((h) => toISODate(h.date)))];
  const listed = await holidayHoursFor(staff.map((u) => u.id), from, to);
  const onHoliday = new Set(listed.map((h) => h.date));

  const holidays: PayrollHoliday[] = listed.map((h) => {
    const u = staff.find((x) => x.id === h.userId)!;
    const worked = entries.filter((e) => e.userId === h.userId && !e.holidayId && toISODate(e.spentDate) === h.date).reduce((s, e) => s + Number(e.hours), 0);
    return { userId: h.userId, name: `${u.firstName} ${u.lastName}`, date: h.date, holiday: h.name, statutory: h.statutory, hours: h.hours, worked: r2(worked) };
  });

  const people = staff.map((u): PayrollPerson => {
    const own = entries.filter((e) => e.userId === u.id), { terms } = leave.inputFor(u.id), term = termOn(terms, to);
    const sum = (f: (e: (typeof own)[number]) => boolean) => r2(own.filter(f).reduce((s, e) => s + Number(e.hours), 0));
    const byType = new Map<string, number>();
    for (const r of requests.filter((x) => x.userId === u.id)) {
      const hours = leaveWithin({ start: toISODate(r.startDate), end: toISODate(r.endDate), hours: Number(r.totalHours) }, from, to, { terms, fallbackWeekly: Number(u.weeklyCapacityHours), holidays: allHolidays });
      if (hours) byType.set(r.typeId, r2((byType.get(r.typeId) ?? 0) + hours));
    }
    const worked = sum((e) => !e.holidayId && !onHoliday.has(toISODate(e.spentDate)));
    const workedOnHolidays = sum((e) => !e.holidayId && onHoliday.has(toISODate(e.spentDate)));
    const holiday = sum((e) => Boolean(e.holidayId));
    const paidLeave = types.filter((t) => t.isPaid).reduce((s, t) => s + (byType.get(t.id) ?? 0), 0);
    return {
      id: u.id, name: `${u.firstName} ${u.lastName}`, pay: term ? (term.payType === "HOURLY" ? "Hourly" : "Salaried") : u.isContractor ? "Contractor" : "Not set up",
      worked, workedOnHolidays, holiday, leave: byType, total: r2(worked + workedOnHolidays + holiday + paidLeave),
      waiting: sum((e) => e.status !== "APPROVED"),
    };
  });
  const drafts = users.map((u) => ({ name: `${u.firstName} ${u.lastName}`, hours: r2(everything.filter((e) => e.draftFrom && e.userId === u.id).reduce((s, e) => s + Number(e.hours), 0)) })).filter((x) => x.hours);
  return { from, to, drafts, people, types: types.filter((t) => people.some((p) => p.leave.get(t.id))), holidays };
}

export function payrollCsv(p: Payroll): { summary: string; holidays: string } {
  return {
    summary: toCsv(
      ["Person", "Pay type", "From", "To", "Hours worked", "Hours worked on holidays", "Holiday hours", ...p.types.map((t) => `${t.name}${t.isPaid ? "" : " (unpaid)"}`), "Total paid hours", "Not yet approved"],
      p.people.map((x) => [x.name, x.pay, p.from, p.to, x.worked, x.workedOnHolidays, x.holiday, ...p.types.map((t) => x.leave.get(t.id) ?? 0), x.total, x.waiting]),
    ),
    holidays: toCsv(["Date", "Holiday", "Person", "Type", "Holiday hours", "Hours worked that day"], p.holidays.map((h) => [h.date, h.holiday, h.name, holidayKind(h.statutory), h.hours, h.worked])),
  };
}

export const firstPayday = async () => { const s = await getSettings(); return s.firstPayday ? toISODate(s.firstPayday) : null; };
