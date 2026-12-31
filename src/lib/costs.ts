// What the team costs, what it earns, and the bonus plan. No database access, so the numbers can be tested on
// their own and the setup page can show results while they are typed. Percentages are kept as typed: 5.95 is 5.95%.
import { z } from "zod";

const amount = z.number().min(0).max(100_000_000), percent = z.number().min(0).max(100), date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();

export const Assumptions = z.object({
  weeks: z.number().min(1).max(53),
  cppRate: percent, cppExemption: amount, ympe: amount, cpp2Rate: percent, yampe: amount,
  eiRate: percent, eiMultiplier: z.number().min(0).max(10), eiMax: amount,
  wcb: z.object({ AB: z.object({ rate: percent, max: amount }), BC: z.object({ rate: percent, max: amount }) }),
  shared: amount, targetMargin: z.number().min(0).max(95),
});
export const PersonCost = z.object({
  key: z.string().min(1).max(60), userId: z.string().max(60).nullable(), name: z.string().trim().min(1).max(100),
  pay: z.enum(["SALARY", "HOURLY"]), amount, weeklyHours: z.number().min(0).max(80),
  start: date, end: date,
  vacationDays: z.number().min(0).max(100), statDays: z.number().min(0).max(30), sickDays: z.number().min(0).max(100),
  target: percent, billRate: amount, billOut: percent,
  health: amount, software: amount, wcb: z.enum(["AB", "BC"]),
  bonus: z.boolean(), bonusRound: z.number().min(0).max(1000), bonusCap: percent,
});
export const Plan = z.object({ assumptions: Assumptions, people: z.array(PersonCost).max(200) });
export type Plan = z.infer<typeof Plan>;
export type PersonCost = z.infer<typeof PersonCost>;
export const PlanFile = z.object({ timetrackCosts: z.literal(1), plans: z.array(z.object({ effectiveFrom: z.string().regex(/^20\d{2}-\d{2}-\d{2}$/), plan: Plan })).min(1).max(100) });

const ratio = (a: number, b: number) => (b ? a / b : 0);
const total = <T>(xs: readonly T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);

/** A year at plan: each person's loaded cost, hours, revenue and margin, and the same for the firm. */
export function planYear({ assumptions: a, people }: Plan) {
  const hours = people.map((p) => {
    const scheduled = p.weeklyHours * a.weeks, day = p.weeklyHours / 5;
    const threshold = Math.max(0, scheduled - (p.vacationDays + p.statDays + p.sickDays) * day);
    return { scheduled, day, threshold, targetHours: (threshold * p.target) / 100 };
  });
  const firmTarget = total(hours, (h) => h.targetHours);
  const rows = people.map((p, i) => {
    const h = hours[i], base = p.pay === "HOURLY" ? p.amount * h.scheduled : p.amount;
    const cpp = (Math.max(0, Math.min(base, a.ympe) - a.cppExemption) * a.cppRate) / 100;
    const cpp2 = (Math.max(0, Math.min(base, a.yampe) - a.ympe) * a.cpp2Rate) / 100;
    const ei = (Math.min(base, a.eiMax) * a.eiRate * a.eiMultiplier) / 100;
    const wcb = (Math.min(base, a.wcb[p.wcb].max) * a.wcb[p.wcb].rate) / 100;
    const share = ratio(h.targetHours, firmTarget), shared = a.shared * share, software = p.software * 12;
    const payroll = cpp + cpp2 + ei + wcb, fixed = p.health + software + shared, loaded = base + payroll + fixed;
    const invoiced = (h.targetHours * p.billOut) / 100, revenue = invoiced * p.billRate;
    const hourly = ratio(base, h.scheduled);
    return {
      ...p, ...h, base, hourly, cpp, cpp2, ei, wcbCost: wcb, share, shared, softwareCost: software, payroll, fixed, loaded, loading: ratio(loaded - base, base),
      nonBillable: h.threshold - h.targetHours, breakeven: ratio(loaded, h.targetHours),
      invoiced, revenue, profit: revenue - loaded, margin: ratio(revenue - loaded, revenue), multiplier: ratio(revenue, loaded), rateMultiplier: ratio(p.billRate, hourly),
      bonusRate: p.bonusRound > 0 ? Math.ceil(hourly / p.bonusRound - 1e-9) * p.bonusRound : hourly,
      bonusLimit: p.bonus ? (base * p.bonusCap) / 100 : 0,
    };
  });
  const loaded = total(rows, (r) => r.loaded), revenue = total(rows, (r) => r.revenue), invoiced = total(rows, (r) => r.invoiced);
  const threshold = total(rows, (r) => r.threshold), needed = ratio(loaded, firmTarget * (1 - a.targetMargin / 100));
  return {
    people: rows,
    firm: {
      base: total(rows, (r) => r.base), loaded, revenue, invoiced, threshold, targetHours: firmTarget, target: ratio(firmTarget, threshold),
      profit: revenue - loaded, margin: ratio(revenue - loaded, revenue), blendedRate: ratio(revenue, invoiced), breakeven: ratio(loaded, firmTarget), neededRate: needed, neededRevenue: needed * invoiced,
    },
  };
}
export type PersonYear = ReturnType<typeof planYear>["people"][number];

/** Only people linked to a team member. Planned roles stay in setup and aren't counted, so they take no share of the shared costs. */
export const teamOnly = (plan: Plan): Plan => ({ ...plan, people: plan.people.filter((p) => p.userId) });

export const COST_PARTS = [["pay", "Pay"], ["cpp", "Employer CPP"], ["ei", "Employer EI"], ["wcb", "WCB"], ["health", "Health spending account"], ["software", "Software and hardware"], ["shared", "Share of insurance and other shared costs"]] as const;
export type CostParts = Record<(typeof COST_PARTS)[number][0], number>;
export const noCost = (): CostParts => ({ pay: 0, cpp: 0, ei: 0, wcb: 0, health: 0, software: 0, shared: 0 });
export const addCosts = (a: CostParts, b: CostParts): CostParts => Object.fromEntries(COST_PARTS.map(([k]) => [k, a[k] + b[k]])) as CostParts;
export const sumCosts = (c: CostParts) => total(COST_PARTS, ([k]) => c[k]);

/** What someone costs over part of a year. Salaries follow the calendar; hourly pay follows the hours worked. */
export function costOver(p: PersonYear, days: number, yearDays: number, worked: number): CostParts {
  const part = yearDays ? days / yearDays : 0, pay = p.pay === "SALARY" ? p.base * part : worked * p.amount, on = p.pay === "SALARY" ? part : ratio(pay, p.base);
  return { pay, cpp: (p.cpp + p.cpp2) * on, ei: p.ei * on, wcb: p.wcbCost * on, health: p.health * part, software: p.softwareCost * part, shared: p.shared * part };
}

/** Billable hours above target, paid at the bonus rate, up to the cap. */
export function bonus(p: PersonYear, billable: number, threshold: number, wcbRate: number) {
  const target = (threshold * p.target) / 100, over = Math.max(0, billable - target), before = p.bonus ? over * p.bonusRate : 0;
  const payable = Math.min(before, p.bonusLimit);
  return { target, over, before, payable, capped: p.bonus && before > p.bonusLimit, wcb: (payable * wcbRate) / 100, capAt: p.bonus && p.bonusRate ? ratio(target + p.bonusLimit / p.bonusRate, threshold) : 0 };
}

/** 2027 figures for payroll contributions. WCB differs by employer, so its rate starts empty. */
export const NEW_PLAN: Plan = {
  assumptions: {
    weeks: 52, cppRate: 5.75, cppExemption: 3500, ympe: 76_700, cpp2Rate: 4, yampe: 87_400, eiRate: 1.64, eiMultiplier: 1.4, eiMax: 70_800,
    wcb: { AB: { rate: 0, max: 114_500 }, BC: { rate: 0, max: 0 } }, shared: 0, targetMargin: 25,
  },
  people: [],
};
export const newPerson = ({ province, ...p }: { key: string; userId: string | null; name: string; weeklyHours: number; billRate: number; province: string }): PersonCost => ({
  ...p, pay: "SALARY", amount: 0, start: null, end: null, vacationDays: 0, statDays: 12, sickDays: 0, target: 80, billOut: 100, health: 0, software: 0, wcb: province === "BC" ? "BC" : "AB", bonus: false, bonusRound: 5, bonusCap: 15,
});

/** The plan in force on each part of a range. Anything before the first plan uses the first one. */
export function planParts<T extends { effectiveFrom: string }>(plans: T[], from: string, to: string, dayBefore: (d: string) => string): { plan: T; from: string; to: string }[] {
  const sorted = [...plans].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom)), out: { plan: T; from: string; to: string }[] = [];
  sorted.forEach((plan, i) => {
    const start = i === 0 || plan.effectiveFrom < from ? from : plan.effectiveFrom, next = sorted[i + 1]?.effectiveFrom, end = next && next <= to ? dayBefore(next) : to;
    if (start <= end) out.push({ plan, from: start, to: end });
  });
  return out;
}
