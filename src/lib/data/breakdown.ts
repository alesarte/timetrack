import "server-only";
import { db } from "@/lib/db";
import { buildBreakdown, spread, type Breakdown, type Work } from "@/lib/breakdown";
import { cents } from "@/lib/invoice-math";
import { roundHours } from "@/lib/rounding";
import { formatDate, toISODate } from "@/lib/time";
import { column, xlsx, type Cell } from "@/lib/xlsx";
import { getSettings } from "@/lib/data/settings";
import type { FullInvoice } from "@/lib/data/invoice-send";

/** What each project and task cost on an invoice. Null when there is only one, so nothing to break down. */
export async function invoiceBreakdown(inv: FullInvoice): Promise<Breakdown | null> {
  const project = { select: { name: true, code: true } };
  const [settings, entries, spent] = await Promise.all([
    getSettings(),
    db.timeEntry.findMany({ where: { invoiceId: inv.id }, select: { invoiceLineId: true, hours: true, billableRate: true, project, task: { select: { name: true } }, user: { select: { firstName: true, lastName: true } } } }),
    db.expense.findMany({ where: { invoiceId: inv.id }, select: { invoiceLineId: true, totalCost: true, project } }),
  ]);
  const work: Work[] = [];
  let other = -cents(Number(inv.discountAmount));
  for (const l of inv.lineItems) {
    const amount = cents(Number(l.amount));
    const time = entries.filter((e) => e.invoiceLineId === l.id).map((e) => ({ ...e, hours: roundHours(Number(e.hours), settings.roundMinutes, settings.roundUp) }));
    const costs = spent.filter((x) => x.invoiceLineId === l.id);
    // The line's amount is shared by what each entry is worth, so an edited line still adds up.
    const share = (worth: number[]) => spread(amount, worth.some((n) => n > 0) ? worth.map((n) => Math.max(0, n)) : worth.map(() => 1));
    if (time.length) share(time.map((e) => e.hours * Number(e.billableRate ?? 0))).forEach((labour, i) => { const e = time[i]; work.push({ project: e.project.name, code: e.project.code, task: e.task.name, person: `${e.user.firstName} ${e.user.lastName}`.trim(), hours: e.hours, labour, expenses: 0 }); });
    else if (costs.length) share(costs.map((x) => Number(x.totalCost))).forEach((expenses, i) => work.push({ project: costs[i].project.name, code: costs[i].project.code, task: null, person: null, hours: 0, labour: 0, expenses }));
    else if (l.project) work.push({ project: l.project.name, code: l.project.code, task: null, person: null, hours: 0, labour: l.kind === "SERVICE" ? amount : 0, expenses: l.kind === "SERVICE" ? 0 : amount });
    else other += amount;
  }
  const b = buildBreakdown(work, other);
  return b.rows.length > 1 ? b : null;
}

/** The breakdown as an Excel file, to send with the invoice. */
export async function breakdownFile(inv: FullInvoice, b: Breakdown): Promise<{ name: string; data: Uint8Array }> {
  const s = await getSettings(), n = b.people.length, first = 8, C = column, hasExpenses = b.totals.expenses !== 0;
  // Columns: project, code, task, one for each person, hours, labour, expenses if any, total.
  const hours = n + 3, labour = n + 4, total = labour + (hasExpenses ? 2 : 1), last = first + b.rows.length + (b.other ? 0 : -1);
  const money = (x: { labour: number; expenses: number }): Cell[] => [{ v: x.labour, s: "money" }, ...(hasExpenses ? [{ v: x.expenses, s: "money" } as Cell] : [])];
  const rows: Cell[][] = [
    [{ v: s.companyName, s: "bold" }], [{ v: `Cost breakdown for invoice ${inv.number}`, s: "bold" }], [{ v: inv.client.name }],
    [{ v: inv.periodStart && inv.periodEnd ? `${formatDate(toISODate(inv.periodStart))} to ${formatDate(toISODate(inv.periodEnd))}` : `Issued ${formatDate(toISODate(inv.issueDate))}` }],
    [{ v: `Amounts are before tax, in ${inv.currency}.` }],
    [],
    ["Project", "Project code", "Task", ...b.people, "Total hours", "Labour", ...(hasExpenses ? ["Expenses"] : []), "Total"].map((v) => ({ v, s: "head" })),
    ...b.rows.map((r, i): Cell[] => [
      { v: r.project }, { v: r.code ?? "" }, { v: r.task ?? "" }, ...r.hours.map((v): Cell => ({ v, s: "hours" })),
      { v: r.totalHours, s: "hours", ...(n ? { f: `SUM(${C(3)}${first + i}:${C(hours - 1)}${first + i})` } : {}) }, ...money(r),
      { v: r.total, s: "money", f: `SUM(${C(labour)}${first + i}:${C(total - 1)}${first + i})` },
    ]),
    ...(b.other ? [[{ v: "Other charges and discounts" }, null, null, ...b.people.map(() => null), null, null, ...(hasExpenses ? [null] : []), { v: b.other, s: "money" }] as Cell[]] : []),
    [{ v: "Total", s: "bold" }, null, null, ...[...b.totals.hours, b.totals.totalHours, b.totals.labour, ...(hasExpenses ? [b.totals.expenses] : []), b.totals.total].map((v, i): Cell => ({ v, s: i <= n ? "boldHours" : "boldMoney", f: `SUM(${C(i + 3)}${first}:${C(i + 3)}${last})` }))],
  ];
  return {
    name: `Invoice ${inv.number.replace(/[^\w .-]/g, "").replace(/_/g, " ")} breakdown.xlsx`,
    data: xlsx({ name: "Breakdown", rows, freeze: 7, widths: [36, 18, 48, ...b.people.map(() => 13), 12, 14, ...(hasExpenses ? [14] : []), 15] }),
  };
}
