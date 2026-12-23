import "server-only";
import { db } from "@/lib/db";
import { cents, fromCents } from "@/lib/invoice-math";
import { earned, type Stage } from "@/lib/fees";

export type FeeStatus = {
  fee: number; earned: number; invoiced: number; remaining: number;
  stages: Stage[];
  /** Invoiced on the project but not matched to a stage, such as invoices imported from Harvest. */
  unmatched: number;
};

/** Where each fixed-fee project stands. Hours never count as uninvoiced on these projects; the unbilled fee does. */
export async function feeStatus(projectIds?: string[]): Promise<Map<string, FeeStatus>> {
  const projects = await db.project.findMany({
    where: { isFixedFee: true, ...(projectIds ? { id: { in: projectIds } } : {}) },
    select: { id: true, fee: true, stages: { orderBy: { sortOrder: "asc" } } },
  });
  if (projects.length === 0) return new Map();
  const lines = await db.invoiceLineItem.groupBy({
    by: ["projectId", "stageId"], where: { projectId: { in: projects.map((p) => p.id) }, kind: "SERVICE" }, _sum: { amount: true },
  });
  return new Map(projects.map((p) => {
    const mine = lines.filter((l) => l.projectId === p.id);
    const sum = (rows: typeof lines) => rows.reduce((s, l) => s + cents(Number(l._sum.amount ?? 0)), 0);
    const known = new Set(p.stages.map((s) => s.id));
    const stages = p.stages.map((s) => ({
      id: s.id, name: s.name, value: Number(s.value), percent: Number(s.percentComplete),
      invoiced: fromCents(sum(mine.filter((l) => l.stageId === s.id))),
    }));
    let unmatched = sum(mine.filter((l) => !l.stageId || !known.has(l.stageId)));
    // With one stage there is only one place it can belong.
    if (stages.length === 1) { stages[0].invoiced = fromCents(cents(stages[0].invoiced) + unmatched); unmatched = 0; }
    const invoiced = sum(mine);
    const fee = cents(Number(p.fee ?? 0));
    return [p.id, {
      fee: fromCents(fee), invoiced: fromCents(invoiced), remaining: fromCents(fee - invoiced), unmatched: fromCents(unmatched), stages,
      earned: fromCents(stages.reduce((s, x) => s + cents(earned(x.value, x.percent)), 0)),
    }];
  }));
}
