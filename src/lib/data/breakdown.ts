import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { buildBreakdown, spread, type Breakdown, type CostShares } from "@/lib/breakdown";
import { cents } from "@/lib/invoice-math";
import { roundHours } from "@/lib/rounding";
import { formatDate, toISODate } from "@/lib/time";
import { column, xlsx, type Cell } from "@/lib/xlsx";
import { getSettings } from "@/lib/data/settings";
import type { FullInvoice } from "@/lib/data/invoice-send";

const Saved = z.object({ general: z.array(z.string()), shares: z.record(z.string(), z.number()) });

/** How a client's general work is shared today. Kept with an invoice once it's sent. */
export async function costShares(clientId: string): Promise<CostShares> {
  const rows = await db.project.findMany({ where: { clientId, OR: [{ isGeneral: true }, { isActive: true, costShare: { gt: 0 } }] }, select: { id: true, isGeneral: true, costShare: true } });
  return { general: rows.filter((p) => p.isGeneral).map((p) => p.id), shares: Object.fromEntries(rows.filter((p) => !p.isGeneral).map((p) => [p.id, Number(p.costShare)])) };
}

/** What each project cost on an invoice. Null when there is only one project, so nothing to break down. */
export async function invoiceBreakdown(inv: FullInvoice): Promise<Breakdown | null> {
  const saved = Saved.safeParse(inv.costShares);
  const [settings, shares, entries, spent] = await Promise.all([
    getSettings(), inv.status !== "DRAFT" && saved.success ? saved.data : costShares(inv.clientId),
    db.timeEntry.findMany({ where: { invoiceId: inv.id }, select: { projectId: true, invoiceLineId: true, hours: true, billableRate: true, user: { select: { firstName: true, lastName: true } } } }),
    db.expense.findMany({ where: { invoiceId: inv.id }, select: { projectId: true, invoiceLineId: true, totalCost: true } }),
  ]);
  const hours = entries.map((e) => ({ ...e, person: `${e.user.firstName} ${e.user.lastName}`.trim(), hours: roundHours(Number(e.hours), settings.roundMinutes, settings.roundUp) }));
  const labour = new Map<string, number>(), expenses = new Map<string, number>();
  let other = -cents(Number(inv.discountAmount));
  const add = (m: Map<string, number>, id: string, n: number) => m.set(id, (m.get(id) ?? 0) + n);
  for (const l of inv.lineItems) {
    const amount = cents(Number(l.amount)), to = l.kind === "SERVICE" ? labour : expenses;
    // Follow the work itself, which may have moved to another project since.
    const work = [
      ...hours.filter((e) => e.invoiceLineId === l.id).map((e) => ({ id: e.projectId, n: e.hours * Number(e.billableRate ?? 0) || e.hours })),
      ...spent.filter((x) => x.invoiceLineId === l.id).map((x) => ({ id: x.projectId, n: Number(x.totalCost) })),
    ];
    const by = new Map<string, number>();
    for (const w of work) add(by, w.id, Math.max(0, w.n));
    if ([...by.values()].some((n) => n > 0)) spread(amount, [...by.values()]).forEach((n, i) => add(to, [...by.keys()][i], n));
    else if (l.projectId) add(to, l.projectId, amount);
    else other += amount;
  }
  const used = new Set([...labour.keys(), ...expenses.keys(), ...hours.map((e) => e.projectId)]);
  if (used.size < 2 && ![...used].some((id) => shares.general.includes(id))) return null;
  const projects = await db.project.findMany({ where: { id: { in: [...new Set([...used, ...Object.keys(shares.shares)])] } }, select: { id: true, code: true, name: true } });
  const b = buildBreakdown({ projects, shares, hours, labour, expenses, other });
  return b.rows.length ? b : null;
}

/** The breakdown as an Excel file, to send with the invoice. */
export async function breakdownFile(inv: FullInvoice, b: Breakdown): Promise<{ name: string; data: Uint8Array }> {
  const s = await getSettings(), n = b.people.length, first = 8, last = first + b.rows.length - 1, C = column;
  const hasExpenses = b.totals.expenses !== 0, hasOther = b.totals.other !== 0;
  const labour = n + 3, extra = [hasExpenses && "expenses", hasOther && "other"].filter(Boolean) as ("expenses" | "other")[], total = labour + extra.length + 1;
  const rows: Cell[][] = [
    [{ v: s.companyName, s: "bold" }], [{ v: `Cost breakdown for invoice ${inv.number}`, s: "bold" }], [{ v: inv.client.name }],
    [{ v: inv.periodStart && inv.periodEnd ? `${formatDate(toISODate(inv.periodStart))} to ${formatDate(toISODate(inv.periodEnd))}` : `Issued ${formatDate(toISODate(inv.issueDate))}` }],
    [{ v: b.sharedBy ? `General work is shared across projects by ${b.sharedBy === "value" ? "consulting value" : "their hours"}. Amounts are before tax, in ${inv.currency}.` : `Amounts are before tax, in ${inv.currency}.` }],
    [],
    ["Code", "Project", ...b.people, "Total hours", "Labour", ...extra.map((x) => (x === "expenses" ? "Expenses" : "Other charges")), "Total"].map((v) => ({ v, s: "head" })),
    ...b.rows.map((r, i): Cell[] => [
      { v: r.code ?? "" }, { v: r.name }, ...r.hours.map((v): Cell => ({ v, s: "hours" })), { v: r.totalHours, s: "hours", ...(n ? { f: `SUM(C${first + i}:${C(n + 1)}${first + i})` } : {}) },
      { v: r.labour, s: "money" }, ...extra.map((x): Cell => ({ v: r[x], s: "money" })), { v: r.total, s: "money", f: `SUM(${C(labour)}${first + i}:${C(total - 1)}${first + i})` },
    ]),
    [null, { v: "Total", s: "bold" }, ...[...b.totals.hours, b.totals.totalHours, b.totals.labour, ...extra.map((x) => b.totals[x]), b.totals.total].map((v, i): Cell => ({ v, s: i <= n ? "boldHours" : "boldMoney", f: `SUM(${C(i + 2)}${first}:${C(i + 2)}${last})` }))],
  ];
  return {
    name: `Invoice ${inv.number.replace(/[^\w .-]/g, "").replace(/_/g, " ")} breakdown.xlsx`,
    data: xlsx({ name: "Breakdown", rows, freeze: 7, widths: [20, 44, ...b.people.map(() => 13), 12, 14, ...extra.map(() => 14), 15] }),
  };
}
