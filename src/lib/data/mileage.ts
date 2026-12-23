import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { CRA_URL, costOf, parseCraRate, rateOn, type DatedRate } from "@/lib/mileage";
import { parseISODate, toISODate } from "@/lib/time";

const DAY = 24 * 60 * 60 * 1000;

/**
 * Adds this year's CRA mileage rate once the CRA publishes it. Looks at most once a day,
 * and only while this year's rate is missing. Expenses not yet approved or invoiced are re-priced.
 */
export async function refreshMileageRate(opts: { force?: boolean; html?: string } = {}): Promise<"current" | "added" | "not published" | "unreachable" | "skipped"> {
  const year = new Date().getUTCFullYear();
  const start = parseISODate(`${year}-01-01`);
  const missing = await db.expenseCategory.findMany({ where: { followsCra: true, isActive: true, rates: { none: { startsOn: { gte: start } } } } });
  if (missing.length === 0) return "current";
  // One check at a time: whoever updates the timestamp does the looking.
  const claimed = await db.companySettings.updateMany({
    where: { id: 1, ...(opts.force ? {} : { OR: [{ mileageCheckedAt: null }, { mileageCheckedAt: { lt: new Date(Date.now() - DAY) } }] }) },
    data: { mileageCheckedAt: new Date() },
  });
  if (claimed.count === 0) return "skipped";

  let html = opts.html;
  if (html === undefined) {
    try {
      const r = await fetch(CRA_URL, { signal: AbortSignal.timeout(15_000), headers: { "User-Agent": "Mozilla/5.0 (compatible; rate check)" }, cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      html = await r.text();
    } catch (e) {
      console.error("CRA mileage rate check failed:", e instanceof Error ? e.message : e);
      return "unreachable";
    }
  }
  const rate = parseCraRate(html, year);
  if (rate === null) return "not published";
  for (const c of missing) {
    await db.expenseRate.upsert({
      where: { categoryId_startsOn: { categoryId: c.id, startsOn: start } }, update: {},
      create: { categoryId: c.id, startsOn: start, unitPrice: rate.first, tierUnits: 5000, priceAfter: rate.after, source: "CRA" },
    });
    await repriceExpenses(c.id);
    await audit(null, "rate_update", "ExpenseCategory", c.id, null, { year, ...rate, source: "CRA" });
  }
  return "added";
}

type Row = { startsOn: Date; unitPrice: unknown; tierUnits: unknown; priceAfter: unknown };
export const toRate = (r: Row): DatedRate => ({
  startsOn: toISODate(r.startsOn), unitPrice: Number(r.unitPrice),
  tierUnits: r.tierUnits === null ? null : Number(r.tierUnits), priceAfter: r.priceAfter === null ? null : Number(r.priceAfter),
});

/**
 * Applies the dated rates to expenses that can still change, in date order so the yearly tier falls in the right
 * place. Approved, invoiced and imported ones keep their amount, and their units still count toward the tier.
 */
export async function repriceExpenses(categoryId: string, only?: { userId: string; year: number }) {
  const c = await db.expenseCategory.findUniqueOrThrow({ where: { id: categoryId }, include: { rates: true } });
  const rates = c.rates.map(toRate);
  if (rates.length === 0) return;
  const rows = await db.expense.findMany({
    where: { categoryId, units: { not: null }, ...(only ? { userId: only.userId, spentDate: { gte: parseISODate(`${only.year}-01-01`), lte: parseISODate(`${only.year}-12-31`) } } : {}) },
    orderBy: [{ spentDate: "asc" }, { createdAt: "asc" }],
  });
  const soFar = new Map<string, number>();
  for (const e of rows) {
    const date = toISODate(e.spentDate), key = `${e.userId} ${date.slice(0, 4)}`, before = soFar.get(key) ?? 0, units = Number(e.units);
    soFar.set(key, before + units);
    if (e.invoiceId || e.harvestId || e.status === "APPROVED") continue;
    const rate = rateOn(date, rates, c.unitPrice === null ? null : Number(c.unitPrice));
    if (!rate) continue;
    const totalCost = costOf(units, before, rate);
    if (totalCost !== Number(e.totalCost)) await db.expense.update({ where: { id: e.id }, data: { totalCost } });
  }
}

/** Units each person's year already holds, for showing the right price while they type. */
export async function unitsThisYear(userId: string, categoryIds: string[], year: number) {
  const rows = await db.expense.groupBy({
    by: ["categoryId"], where: { userId, categoryId: { in: categoryIds }, spentDate: { gte: parseISODate(`${year}-01-01`), lte: parseISODate(`${year}-12-31`) } }, _sum: { units: true },
  });
  return new Map(rows.map((r) => [r.categoryId, Number(r._sum.units ?? 0)]));
}
