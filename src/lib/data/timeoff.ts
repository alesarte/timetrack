import "server-only";
import { db } from "@/lib/db";

export type Balance = { typeId: string; name: string; isPaid: boolean; allowance: number; used: number; pending: number; remaining: number; unlimited: boolean };

/** Time off balances for one person and calendar year. A type with 0 allowance is unlimited (e.g. unpaid leave). */
export async function balances(userId: string, year: number): Promise<Balance[]> {
  const from = new Date(Date.UTC(year, 0, 1));
  const to = new Date(Date.UTC(year, 11, 31));
  const [types, overrides, sums] = await Promise.all([
    db.timeOffType.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.timeOffAllowance.findMany({ where: { userId, year } }),
    db.timeOffRequest.groupBy({
      by: ["typeId", "status"],
      where: { userId, startDate: { gte: from, lte: to }, status: { in: ["APPROVED", "PENDING"] } },
      _sum: { totalHours: true },
    }),
  ]);
  return types.map((t) => {
    const allowance = Number(overrides.find((o) => o.typeId === t.id)?.hours ?? t.defaultAnnualHours);
    const sum = (status: string) => Number(sums.find((s) => s.typeId === t.id && s.status === status)?._sum.totalHours ?? 0);
    const used = sum("APPROVED");
    const pending = sum("PENDING");
    return { typeId: t.id, name: t.name, isPaid: t.isPaid, allowance, used, pending, remaining: allowance - used - pending, unlimited: allowance === 0 };
  });
}
