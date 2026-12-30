import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { requireOwner } from "@/lib/authz";
import { bonus, costOver, Plan, planParts, planYear, type PersonYear } from "@/lib/costs";
import { feeStatus } from "@/lib/data/fees";
import { getSettings } from "@/lib/data/settings";
import { roundedHours } from "@/lib/data/stats";
import { toTerm } from "@/lib/data/timeoff";
import { db } from "@/lib/db";
import { leaveWithin } from "@/lib/payroll";
import { seal, unseal } from "@/lib/secret-box";
import { addDays, countWeekdays, parseISODate, toISODate } from "@/lib/time";

// Everything here is the owner's alone. Each function checks that itself, so a page or action that forgot to would still show nothing.
const PURPOSE = "costs";
export type SavedPlan = { effectiveFrom: string; plan: Plan };

export async function loadPlans(): Promise<{ plans: SavedPlan[]; unreadable: number }> {
  await requireOwner();
  const rows = await db.costPlan.findMany({ orderBy: { effectiveFrom: "asc" } });
  const plans: SavedPlan[] = [];
  for (const r of rows) {
    // The sign-in secret changed since this was saved. The owner's downloaded copy brings it back.
    try { plans.push({ effectiveFrom: toISODate(r.effectiveFrom), plan: Plan.parse(JSON.parse(unseal(r.sealed, PURPOSE))) }); } catch { console.error("Costs: a saved plan couldn't be opened."); }
  }
  return { plans, unreadable: rows.length - plans.length };
}

export async function savePlans(plans: SavedPlan[]) {
  await requireOwner();
  await db.$transaction(plans.map((p) => {
    const effectiveFrom = parseISODate(p.effectiveFrom), sealed = seal(JSON.stringify(p.plan), PURPOSE);
    return db.costPlan.upsert({ where: { effectiveFrom }, update: { sealed }, create: { effectiveFrom, sealed } });
  }));
}

type Worked = { userId: string; projectId: string; billable: number; amount: number; hours: number };
async function worked(from: string | null, to: string | null): Promise<Worked[]> {
  const hours = roundedHours(await getSettings(), Prisma.sql`hours`);
  const where = [Prisma.sql`"draftFrom" IS NULL`, Prisma.sql`"holidayId" IS NULL`];
  if (from) where.push(Prisma.sql`"spentDate" >= ${parseISODate(from)}`);
  if (to) where.push(Prisma.sql`"spentDate" <= ${parseISODate(to)}`);
  return db.$queryRaw<Worked[]>`
    SELECT "userId", "projectId", COALESCE(SUM(${hours}) FILTER (WHERE "isBillable"), 0)::float AS billable, COALESCE(SUM(${hours}), 0)::float AS hours,
      COALESCE(SUM(${hours} * COALESCE("billableRate", 0)) FILTER (WHERE "isBillable"), 0)::float AS amount
    FROM "TimeEntry" WHERE ${Prisma.join(where, " AND ")} GROUP BY 1, 2`;
}

const yearDays = (d: string) => (Number(d.slice(0, 4)) % 4 === 0 ? 366 : 365);
const daysIn = (a: string, b: string) => Math.max(0, Math.round((parseISODate(b).getTime() - parseISODate(a).getTime()) / 86_400_000) + 1);
const later = (...d: (string | null | undefined)[]) => d.filter(Boolean).sort().at(-1)!;
const earlier = (...d: (string | null | undefined)[]) => d.filter(Boolean).sort()[0]!;

export type PersonActual = { key: string; userId: string | null; name: string; year: PersonYear; cost: number; scheduled: number; available: number; leave: number; sick: number; billable: number; hours: number; revenue: number };
export type ProjectActual = { id: string; name: string; client: string; clientId: string; fixed: boolean; billable: number; other: number; revenue: number; labour: number; expenses: number; missing: boolean };

/** What the team cost and earned between two dates, from the time actually tracked, and what each project made. */
export async function actuals(from: string, to: string, basis: "planned" | "actual") {
  const { plans } = await loadPlans();
  const parts = planParts(plans, from, to, (d) => addDays(d, -1));
  const [rows, everything, firsts, leave, terms, holidays, users, projects, spent] = await Promise.all([
    Promise.all(parts.map((p) => worked(p.from, p.to))),
    worked(null, null),
    db.timeEntry.groupBy({ by: ["userId"], where: { holidayId: null, draftFrom: null }, _min: { spentDate: true } }),
    db.timeOffRequest.findMany({ where: { status: "APPROVED", startDate: { lte: parseISODate(to) }, endDate: { gte: parseISODate(from) } }, include: { type: { select: { name: true } } } }),
    db.workTerm.findMany({ orderBy: { effectiveFrom: "asc" } }),
    db.holiday.findMany({ select: { date: true } }),
    db.user.findMany({ select: { id: true, firstName: true, lastName: true, weeklyCapacityHours: true } }),
    db.project.findMany({ select: { id: true, name: true, isFixedFee: true, client: { select: { id: true, name: true } } } }),
    db.expense.groupBy({ by: ["projectId"], where: { isBillable: false, spentDate: { gte: parseISODate(from), lte: parseISODate(to) } }, _sum: { totalCost: true } }),
  ]);
  const off = holidays.map((h) => toISODate(h.date)), first = new Map(firsts.map((f) => [f.userId, f._min.spentDate ? toISODate(f._min.spentDate) : null]));

  // Fixed fees: what each billable hour has been worth so far, from progress on the stages, or from what was invoiced until progress is set.
  const fees = await feeStatus(), feeRate = new Map<string, number>();
  for (const [id, f] of fees) {
    const hours = everything.filter((e) => e.projectId === id).reduce((s, e) => s + e.billable, 0);
    feeRate.set(id, hours ? (f.earned || f.invoiced) / hours : 0);
  }
  const worth = (w: Worked) => (feeRate.has(w.projectId) ? w.billable * feeRate.get(w.projectId)! : w.amount);

  const people = new Map<string, PersonActual>();
  parts.forEach((part, i) => {
    for (const y of planYear(part.plan.plan).people) {
      const mine = y.userId ? rows[i].filter((r) => r.userId === y.userId) : [];
      const a = people.get(y.userId ?? y.key) ?? { key: y.key, userId: y.userId, name: y.name, year: y, cost: 0, scheduled: 0, available: 0, leave: 0, sick: 0, billable: 0, hours: 0, revenue: 0 };
      a.year = y; a.name = y.name; // the newest plan in the range is the one compared with
      const begin = later(part.from, y.start ?? (y.userId ? first.get(y.userId) : null)), end = earlier(part.to, y.end);
      const tracked = mine.reduce((s, r) => s + r.hours, 0);
      a.hours += tracked; a.billable += mine.reduce((s, r) => s + r.billable, 0); a.revenue += mine.reduce((s, r) => s + worth(r), 0);
      if (y.userId && first.has(y.userId) && begin <= end) {
        const scheduled = countWeekdays(begin, end) * y.day;
        const holiday = y.pay === "SALARY" ? off.filter((d) => d >= begin && d <= end && countWeekdays(d, d)).length * y.day : 0;
        const who = { terms: terms.filter((t) => t.userId === y.userId).map(toTerm), fallbackWeekly: y.weeklyHours, holidays: off };
        for (const r of leave.filter((l) => l.userId === y.userId)) {
          const h = leaveWithin({ start: toISODate(r.startDate), end: toISODate(r.endDate), hours: Number(r.totalHours) }, begin, end, who);
          a.leave += h; a.available -= h;
          if (/sick/i.test(r.type.name)) a.sick += h;
        }
        a.scheduled += scheduled; a.available += scheduled - holiday;
        for (let s = begin; s <= end; s = `${Number(s.slice(0, 4)) + 1}-01-01`) {
          const e = earlier(end, `${s.slice(0, 4)}-12-31`);
          a.cost += costOver({ ...y, pay: "SALARY", loaded: y.pay === "SALARY" ? y.loaded : y.fixed }, daysIn(s, e), yearDays(s), 0);
        }
      }
      if (y.pay === "HOURLY") a.cost += costOver({ ...y, fixed: 0 }, 0, 1, tracked);
      people.set(y.userId ?? y.key, a);
    }
  });

  const made = new Map<string, ProjectActual>(), missing = new Set<string>();
  const project = (id: string) => {
    let m = made.get(id);
    if (!m) { const p = projects.find((x) => x.id === id)!; m = { id, name: p.name, client: p.client.name, clientId: p.client.id, fixed: p.isFixedFee, billable: 0, other: 0, revenue: 0, labour: 0, expenses: 0, missing: false }; made.set(id, m); }
    return m;
  };
  parts.forEach((part, i) => {
    const planned = new Map(planYear(part.plan.plan).people.filter((p) => p.userId).map((p) => [p.userId!, p.breakeven]));
    for (const w of rows[i]) {
      const m = project(w.projectId), a = people.get(w.userId);
      const rate = basis === "planned" ? planned.get(w.userId) : a?.billable ? a.cost / a.billable : undefined;
      m.billable += w.billable; m.other += w.hours - w.billable; m.revenue += worth(w); m.labour += w.billable * (rate ?? 0);
      if (rate === undefined && w.billable > 0) { m.missing = true; missing.add(w.userId); }
    }
  });
  for (const x of spent) if (made.has(x.projectId)) made.get(x.projectId)!.expenses += Number(x._sum.totalCost ?? 0);
  return {
    people: [...people.values()],
    // Work nobody is billed for isn't a project line: its hours are already spread across every billable hour's cost.
    projects: [...made.values()].filter((p) => p.billable > 0),
    missing: users.filter((u) => missing.has(u.id)).map((u) => `${u.firstName} ${u.lastName}`),
  };
}

/** The bonus plan for a calendar year: where each person is now and where their utilization so far would take them. */
export async function bonusYear(year: number, today: string) {
  const from = `${year}-01-01`, end = `${year}-12-31`, to = earlier(today, end);
  const [{ people }, { plans }] = await Promise.all([actuals(from, to, "actual"), loadPlans()]);
  const plan = planParts(plans, from, to, (d) => addDays(d, -1)).at(-1)?.plan.plan;
  return people.map((p) => {
    const y = p.year, threshold = Math.max(0, y.scheduled - (y.vacationDays + y.statDays) * y.day - p.sick);
    const used = p.available > 0 ? p.billable / p.available : 0, expected = to === end ? p.billable : used * threshold, wcb = plan?.assumptions.wcb[y.wcb].rate ?? 0;
    const at = (pct: number) => bonus(y, (threshold * pct) / 100, threshold, wcb).payable;
    return { ...p, threshold, used, expected, result: bonus(y, expected, threshold, wcb), at };
  });
}
