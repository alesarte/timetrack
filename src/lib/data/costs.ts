import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { requireOwner } from "@/lib/authz";
import { addCosts, bonus, costOver, type CostParts, noCost, Plan, planParts, planYear, sumCosts, teamOnly, type PersonYear } from "@/lib/costs";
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

type Worked = { userId: string; projectId: string; taskId: string; date: string; billable: number; amount: number; hours: number };
/** Tracked time by day. Drafts and the entries filled in from the holiday list aren't work. */
async function worked(from: string, to: string): Promise<Worked[]> {
  const hours = roundedHours(await getSettings(), Prisma.sql`hours`);
  return db.$queryRaw<Worked[]>`
    SELECT "userId", "projectId", "taskId", to_char("spentDate", 'YYYY-MM-DD') AS date, COALESCE(SUM(${hours}) FILTER (WHERE "isBillable"), 0)::float AS billable, COALESCE(SUM(${hours}), 0)::float AS hours,
      COALESCE(SUM(${hours} * COALESCE("billableRate", 0)) FILTER (WHERE "isBillable"), 0)::float AS amount
    FROM "TimeEntry" WHERE "draftFrom" IS NULL AND "holidayId" IS NULL AND "spentDate" BETWEEN ${parseISODate(from)} AND ${parseISODate(to)} GROUP BY 1, 2, 3, 4`;
}
async function billableEver(): Promise<Map<string, number>> {
  const hours = roundedHours(await getSettings(), Prisma.sql`hours`);
  const rows = await db.$queryRaw<{ projectId: string; hours: number }[]>`SELECT "projectId", SUM(${hours})::float AS hours FROM "TimeEntry" WHERE "draftFrom" IS NULL AND "holidayId" IS NULL AND "isBillable" GROUP BY 1`;
  return new Map(rows.map((r) => [r.projectId, r.hours]));
}

const yearDays = (d: string) => (Number(d.slice(0, 4)) % 4 === 0 ? 366 : 365);
const daysIn = (a: string, b: string) => Math.max(0, Math.round((parseISODate(b).getTime() - parseISODate(a).getTime()) / 86_400_000) + 1);
const later = (...d: (string | null | undefined)[]) => d.filter(Boolean).sort().at(-1)!;
const earlier = (...d: (string | null | undefined)[]) => d.filter(Boolean).sort()[0]!;

export type PersonActual = {
  key: string; userId: string; name: string; year: PersonYear; cost: number; parts: CostParts;
  /** Hours on the schedule, holidays and time off in them, and what was left to bill. Someone paid by the hour is available for the hours they worked. */
  scheduled: number; holiday: number; leave: number; sick: number; available: number;
  /** Scheduled hours less holidays and time off for everyone, which is what a year's pace is worked out from. */
  paced: number; billable: number; hours: number; revenue: number;
};
export type ProjectActual = { id: string; name: string; client: string; clientId: string; fixed: boolean; billable: number; other: number; revenue: number; labour: number; expenses: number; missing: boolean };

/** Everything the figures between two dates need, read once so they can be worked out for any part of them. */
async function load(from: string, to: string) {
  await requireOwner();
  const [{ plans }, rows, ever, firsts, leave, terms, holidays, fees] = await Promise.all([
    loadPlans(), worked(from, to), billableEver(),
    db.timeEntry.groupBy({ by: ["userId"], where: { holidayId: null, draftFrom: null }, _min: { spentDate: true } }),
    db.timeOffRequest.findMany({ where: { status: "APPROVED", startDate: { lte: parseISODate(to) }, endDate: { gte: parseISODate(from) } }, include: { type: { select: { name: true } } } }),
    db.workTerm.findMany({ orderBy: { effectiveFrom: "asc" } }),
    db.holiday.findMany({ select: { date: true } }),
    feeStatus(),
  ]);
  // Fixed fees: what each billable hour has been worth so far, from progress on the stages, or from what was invoiced until progress is set.
  const feeRate = new Map<string, number>();
  for (const [id, f] of fees) feeRate.set(id, ever.get(id) ? (f.earned || f.invoiced) / ever.get(id)! : 0);
  return {
    plans: plans.map((p) => ({ ...p, plan: teamOnly(p.plan) })), rows, leave, terms, off: holidays.map((h) => toISODate(h.date)),
    first: new Map(firsts.map((f) => [f.userId, f._min.spentDate ? toISODate(f._min.spentDate) : null])),
    worth: (w: Worked) => (feeRate.has(w.projectId) ? w.billable * feeRate.get(w.projectId)! : w.amount),
  };
}
type Loaded = Awaited<ReturnType<typeof load>>;
const partsOf = (l: Loaded, from: string, to: string) => planParts(l.plans, from, to, (d) => addDays(d, -1)).map((p) => ({ ...p, rows: l.rows.filter((r) => r.date >= p.from && r.date <= p.to), people: planYear(p.plan.plan).people }));

/** What each person cost and earned between two dates. */
function tally(l: Loaded, from: string, to: string) {
  const people = new Map<string, PersonActual>();
  for (const part of partsOf(l, from, to)) {
    for (const y of part.people) {
      const userId = y.userId!, mine = part.rows.filter((r) => r.userId === userId), hourly = y.pay === "HOURLY";
      const a = people.get(userId) ?? { key: y.key, userId, name: y.name, year: y, cost: 0, parts: noCost(), scheduled: 0, holiday: 0, leave: 0, sick: 0, available: 0, paced: 0, billable: 0, hours: 0, revenue: 0 };
      a.year = y; a.name = y.name; // the newest plan in the range is the one compared with
      const begin = later(part.from, y.start ?? l.first.get(userId)), end = earlier(part.to, y.end);
      const tracked = mine.reduce((s, r) => s + r.hours, 0);
      a.hours += tracked; a.billable += mine.reduce((s, r) => s + r.billable, 0); a.revenue += mine.reduce((s, r) => s + l.worth(r), 0);
      let left = 0;
      if (l.first.has(userId) && begin <= end) {
        const scheduled = countWeekdays(begin, end) * y.day, holiday = hourly ? 0 : l.off.filter((d) => d >= begin && d <= end && countWeekdays(d, d)).length * y.day;
        const who = { terms: l.terms.filter((t) => t.userId === userId).map(toTerm), fallbackWeekly: y.weeklyHours, holidays: l.off };
        left = scheduled - holiday;
        for (const r of l.leave.filter((x) => x.userId === userId)) {
          const h = leaveWithin({ start: toISODate(r.startDate), end: toISODate(r.endDate), hours: Number(r.totalHours) }, begin, end, who);
          a.leave += h; left -= h;
          if (/sick/i.test(r.type.name)) a.sick += h;
        }
        a.scheduled += scheduled; a.holiday += holiday;
        for (let s = begin; s <= end; s = `${Number(s.slice(0, 4)) + 1}-01-01`) a.parts = addCosts(a.parts, costOver(y, daysIn(s, earlier(end, `${s.slice(0, 4)}-12-31`)), yearDays(s), 0));
      }
      a.paced += left; a.available += hourly ? tracked : left;
      if (hourly) a.parts = addCosts(a.parts, costOver(y, 0, 1, tracked));
      a.cost = sumCosts(a.parts);
      people.set(userId, a);
    }
  }
  return people;
}

/** What the team cost and earned between two dates, from the time actually tracked, and what each project made. */
export async function actuals(from: string, to: string, basis: "planned" | "actual") {
  await requireOwner();
  const [l, users, projects, spent] = await Promise.all([
    load(from, to),
    db.user.findMany({ select: { id: true, firstName: true, lastName: true } }),
    db.project.findMany({ select: { id: true, name: true, isFixedFee: true, client: { select: { id: true, name: true } } } }),
    db.expense.groupBy({ by: ["projectId"], where: { isBillable: false, spentDate: { gte: parseISODate(from), lte: parseISODate(to) } }, _sum: { totalCost: true } }),
  ]);
  const people = tally(l, from, to), worth = l.worth;

  const made = new Map<string, ProjectActual>(), missing = new Set<string>();
  const project = (id: string) => {
    let m = made.get(id);
    if (!m) { const p = projects.find((x) => x.id === id)!; m = { id, name: p.name, client: p.client.name, clientId: p.client.id, fixed: p.isFixedFee, billable: 0, other: 0, revenue: 0, labour: 0, expenses: 0, missing: false }; made.set(id, m); }
    return m;
  };
  for (const part of partsOf(l, from, to)) {
    const planned = new Map(part.people.map((p) => [p.userId!, p.breakeven]));
    for (const w of part.rows) {
      const m = project(w.projectId), a = people.get(w.userId);
      const rate = basis === "planned" ? planned.get(w.userId) : a?.billable ? a.cost / a.billable : undefined;
      m.billable += w.billable; m.other += w.hours - w.billable; m.revenue += worth(w); m.labour += w.billable * (rate ?? 0);
      if (rate === undefined && w.billable > 0) { m.missing = true; missing.add(w.userId); }
    }
  }
  for (const x of spent) if (made.has(x.projectId)) made.get(x.projectId)!.expenses += Number(x._sum.totalCost ?? 0);
  return {
    people: [...people.values()],
    // Work nobody is billed for isn't a project line: its hours are already spread across every billable hour's cost.
    projects: [...made.values()].filter((p) => p.billable > 0),
    missing: users.filter((u) => missing.has(u.id)).map((u) => `${u.firstName} ${u.lastName}`),
  };
}

/** One person: their cost and hours, month by month, by project, and where the time nobody is billed for went. Null when they have no costs. */
export async function personCosts(userId: string, from: string, to: string) {
  await requireOwner();
  const [l, projects, tasks] = await Promise.all([
    load(from, to),
    db.project.findMany({ where: { timeEntries: { some: { userId } } }, select: { id: true, name: true, isFixedFee: true, client: { select: { name: true } } } }),
    db.task.findMany({ where: { timeEntries: { some: { userId } } }, select: { id: true, name: true } }),
  ]);
  const everyone = tally(l, from, to), person = everyone.get(userId);
  if (!person) return null;
  const months: { month: string; person: PersonActual }[] = [];
  for (let m = `${from.slice(0, 7)}-01`; m <= to; m = addDays(m, 32).slice(0, 7) + "-01") {
    const p = tally(l, later(m, from), earlier(addDays(addDays(m, 32).slice(0, 7) + "-01", -1), to)).get(userId);
    if (p && (p.cost || p.hours)) months.push({ month: m, person: p });
  }
  const mine = l.rows.filter((r) => r.userId === userId), rate = person.billable ? person.cost / person.billable : 0;
  const lines = [...Map.groupBy(mine.filter((r) => r.billable > 0), (r) => r.projectId)].map(([id, rs]) => {
    const p = projects.find((x) => x.id === id)!, billable = rs.reduce((s, r) => s + r.billable, 0);
    return { id, name: p.name, client: p.client.name, fixed: p.isFixedFee, billable, revenue: rs.reduce((s, r) => s + l.worth(r), 0), cost: billable * rate };
  }).sort((a, b) => b.billable - a.billable);
  const unbilled = [...Map.groupBy(mine.filter((r) => r.hours - r.billable > 0.001), (r) => `${r.projectId} ${r.taskId}`).values()].map((rs) => ({
    key: `${rs[0].projectId} ${rs[0].taskId}`, project: projects.find((x) => x.id === rs[0].projectId)!.name, task: tasks.find((x) => x.id === rs[0].taskId)!.name, hours: rs.reduce((s, r) => s + r.hours - r.billable, 0),
  })).sort((a, b) => b.hours - a.hours);
  return { person, months, lines, unbilled, team: [...everyone.values()].map((p) => ({ id: p.userId, name: p.name })) };
}

/** The bonus plan for a calendar year: where each person is now and where their utilization so far would take them. */
export async function bonusYear(year: number, today: string) {
  const from = `${year}-01-01`, end = `${year}-12-31`, to = earlier(today, end);
  const [{ people }, { plans }] = await Promise.all([actuals(from, to, "actual"), loadPlans()]);
  const plan = planParts(plans, from, to, (d) => addDays(d, -1)).at(-1)?.plan.plan;
  return people.map((p) => {
    const y = p.year, threshold = Math.max(0, y.scheduled - (y.vacationDays + y.statDays) * y.day - p.sick);
    // The pace is against the schedule for everyone, so someone paid by the hour isn't forecast hours they weren't asked to work.
    const used = p.available > 0 ? p.billable / p.available : 0, expected = to === end ? p.billable : p.paced > 0 ? (p.billable / p.paced) * threshold : 0, wcb = plan?.assumptions.wcb[y.wcb].rate ?? 0;
    const at = (pct: number) => bonus(y, (threshold * pct) / 100, threshold, wcb).payable;
    return { ...p, threshold, used, expected, result: bonus(y, expected, threshold, wcb), at };
  });
}
