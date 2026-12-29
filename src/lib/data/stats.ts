import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/data/settings";

/** Hours rounded the company's way, in SQL. Gives the same answer as roundHours. */
export function roundedHours(s: { roundMinutes: number; roundUp: boolean }, hours: Prisma.Sql): Prisma.Sql {
  if (!s.roundMinutes) return hours;
  const steps = Prisma.sql`${hours} * 60 / ${s.roundMinutes}::numeric`;
  return Prisma.sql`ROUND((${s.roundUp ? Prisma.sql`CEIL(${steps} - 0.02)` : Prisma.sql`ROUND(${steps})`}) * ${s.roundMinutes}::numeric / 60, 2)`;
}

export type Totals = { hours: number; billableHours: number; billableAmount: number; cost: number; uninvoicedAmount: number };
const zero = (): Totals => ({ hours: 0, billableHours: 0, billableAmount: 0, cost: 0, uninvoicedAmount: 0 });

type Row = { key: string; hours: number; billable_hours: number; billable_amount: number; cost: number; uninvoiced: number };

/**
 * Time totals grouped by one column. Running timers count only their saved hours.
 * Amounts use the rate snapshot stored on each entry. Fixed-fee time is never "uninvoiced"; see feeStatus.
 */
export async function timeTotals(opts: {
  groupBy: "projectId" | "taskId" | "userId";
  projectIds?: string[] | null;
  from?: Date | null;
  to?: Date | null;
}): Promise<Map<string, Totals>> {
  const where: Prisma.Sql[] = [Prisma.sql`"draftFrom" IS NULL`]; // unchecked drafts don't count yet
  if (opts.projectIds) {
    if (opts.projectIds.length === 0) return new Map();
    where.push(Prisma.sql`"projectId" IN (${Prisma.join(opts.projectIds)})`);
  }
  if (opts.from) where.push(Prisma.sql`"spentDate" >= ${opts.from}`);
  if (opts.to) where.push(Prisma.sql`"spentDate" <= ${opts.to}`);
  const col = Prisma.raw(`"${opts.groupBy}"`); // groupBy is a fixed union, not user input

  const hours = roundedHours(await getSettings(), Prisma.sql`hours`);
  const rows = await db.$queryRaw<Row[]>`
    SELECT ${col} AS key,
      COALESCE(SUM(${hours}), 0)::float AS hours,
      COALESCE(SUM(${hours}) FILTER (WHERE "isBillable"), 0)::float AS billable_hours,
      COALESCE(SUM(${hours} * COALESCE("billableRate", 0)) FILTER (WHERE "isBillable"), 0)::float AS billable_amount,
      COALESCE(SUM(${hours} * COALESCE("costRate", 0)), 0)::float AS cost,
      COALESCE(SUM(${hours} * COALESCE("billableRate", 0)) FILTER (WHERE "isBillable" AND "invoiceId" IS NULL AND "projectId" NOT IN (SELECT id FROM "Project" WHERE "isFixedFee")), 0)::float AS uninvoiced
    FROM "TimeEntry"
    WHERE ${Prisma.join(where, " AND ")}
    GROUP BY ${col}`;

  return new Map(rows.map((r) => [r.key, {
    hours: r.hours, billableHours: r.billable_hours, billableAmount: r.billable_amount, cost: r.cost, uninvoicedAmount: r.uninvoiced,
  }]));
}

export function totalsFor(map: Map<string, Totals>, key: string): Totals {
  return map.get(key) ?? zero();
}

/** First day of the current month, for projects whose budget resets monthly. */
export function monthStart(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

type BudgetProject = {
  budgetBy: string; budget: unknown; isFixedFee: boolean; fee: unknown;
  tasks?: { budget: unknown; isActive: boolean }[]; users?: { budget: unknown; isActive: boolean }[];
};

/** Returns the budget figure and what has been used against it, in hours or money. */
export function budgetStatus(p: BudgetProject, t: Totals, billableOnly = false): { kind: "hours" | "money" | null; budget: number; used: number } {
  const sum = (xs?: { budget: unknown; isActive: boolean }[]) => (xs ?? []).filter((x) => x.isActive).reduce((s, x) => s + Number(x.budget ?? 0), 0);
  switch (p.budgetBy) {
    case "PROJECT_HOURS": return { kind: "hours", budget: Number(p.budget ?? 0), used: billableOnly ? t.billableHours : t.hours };
    case "TASK_HOURS": return { kind: "hours", budget: sum(p.tasks), used: billableOnly ? t.billableHours : t.hours };
    case "PERSON_HOURS": return { kind: "hours", budget: sum(p.users), used: billableOnly ? t.billableHours : t.hours };
    case "PROJECT_FEES": return { kind: "money", budget: Number(p.budget ?? (p.isFixedFee ? p.fee : 0) ?? 0), used: t.billableAmount };
    case "TASK_FEES": return { kind: "money", budget: sum(p.tasks), used: t.billableAmount };
    default: return { kind: null, budget: 0, used: 0 };
  }
}
