import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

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
  const where: Prisma.Sql[] = [Prisma.sql`TRUE`];
  if (opts.projectIds) {
    if (opts.projectIds.length === 0) return new Map();
    where.push(Prisma.sql`"projectId" IN (${Prisma.join(opts.projectIds)})`);
  }
  if (opts.from) where.push(Prisma.sql`"spentDate" >= ${opts.from}`);
  if (opts.to) where.push(Prisma.sql`"spentDate" <= ${opts.to}`);
  const col = Prisma.raw(`"${opts.groupBy}"`); // groupBy is a fixed union, not user input

  const rows = await db.$queryRaw<Row[]>`
    SELECT ${col} AS key,
      COALESCE(SUM(hours), 0)::float AS hours,
      COALESCE(SUM(hours) FILTER (WHERE "isBillable"), 0)::float AS billable_hours,
      COALESCE(SUM(hours * COALESCE("billableRate", 0)) FILTER (WHERE "isBillable"), 0)::float AS billable_amount,
      COALESCE(SUM(hours * COALESCE("costRate", 0)), 0)::float AS cost,
      COALESCE(SUM(hours * COALESCE("billableRate", 0)) FILTER (WHERE "isBillable" AND "invoiceId" IS NULL AND "projectId" NOT IN (SELECT id FROM "Project" WHERE "isFixedFee")), 0)::float AS uninvoiced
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
export function budgetStatus(p: BudgetProject, t: Totals): { kind: "hours" | "money" | null; budget: number; used: number } {
  const sum = (xs?: { budget: unknown; isActive: boolean }[]) => (xs ?? []).filter((x) => x.isActive).reduce((s, x) => s + Number(x.budget ?? 0), 0);
  switch (p.budgetBy) {
    case "PROJECT_HOURS": return { kind: "hours", budget: Number(p.budget ?? 0), used: t.hours };
    case "TASK_HOURS": return { kind: "hours", budget: sum(p.tasks), used: t.hours };
    case "PERSON_HOURS": return { kind: "hours", budget: sum(p.users), used: t.hours };
    case "PROJECT_FEES": return { kind: "money", budget: Number(p.budget ?? (p.isFixedFee ? p.fee : 0) ?? 0), used: t.billableAmount };
    case "TASK_FEES": return { kind: "money", budget: sum(p.tasks), used: t.billableAmount };
    default: return { kind: null, budget: 0, used: 0 };
  }
}
