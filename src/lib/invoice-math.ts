// Pure invoice calculations, kept free of database code so they can be unit tested.
// Money is worked in whole cents to avoid floating-point drift.

import { formatDate } from "@/lib/time";

export const cents = (n: number) => Math.round(n * 100);
export const fromCents = (c: number) => c / 100;
export const round2 = (n: number) => fromCents(cents(n));

export type TimeItem = {
  id: string; projectId: string; project: string; task: string; person: string;
  date: string; hours: number; rate: number; notes: string | null;
};
export type ExpenseItem = {
  id: string; projectId: string; project: string; category: string; person: string;
  date: string; amount: number; notes: string | null;
};

export const TIME_MODES = ["project", "task", "person", "detailed", "none"] as const;
export const EXPENSE_MODES = ["project", "category", "detailed", "none"] as const;
export type TimeMode = (typeof TIME_MODES)[number];
export type ExpenseMode = (typeof EXPENSE_MODES)[number];

export type DraftLine = {
  kind: "SERVICE" | "PRODUCT" | "EXPENSE";
  projectId: string | null;
  /** Set on a disbursements line: its percent of the invoice's labour. */
  ofLabour?: number;
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  timeIds: string[];
  expenseIds: string[];
};

const shortDate = formatDate;

function dateSpan(dates: string[]) {
  const sorted = [...dates].sort();
  const a = sorted[0], b = sorted[sorted.length - 1];
  return a === b ? shortDate(a) : `${shortDate(a)} – ${shortDate(b)}`;
}

/**
 * Turns uninvoiced time and expenses into invoice lines.
 * Time with different rates never shares a line, so quantity × rate always holds.
 */
export function buildLines(time: TimeItem[], expenses: ExpenseItem[], timeMode: TimeMode, expenseMode: ExpenseMode): DraftLine[] {
  const lines: DraftLine[] = [];

  if (timeMode !== "none") {
    const groups = new Map<string, TimeItem[]>();
    const sorted = [...time].sort((a, b) => a.project.localeCompare(b.project) || a.date.localeCompare(b.date) || a.task.localeCompare(b.task));
    for (const t of sorted) {
      const sub = timeMode === "project" ? "" : timeMode === "task" ? t.task : timeMode === "person" ? t.person : t.id;
      const key = `${t.projectId}|${sub}|${t.rate}`;
      groups.set(key, [...(groups.get(key) ?? []), t]);
    }
    for (const items of groups.values()) {
      const f = items[0];
      const hoursCents = items.reduce((s, i) => s + cents(i.hours), 0);
      const quantity = fromCents(hoursCents);
      let description: string;
      if (timeMode === "project") description = `${f.project} (${dateSpan(items.map((i) => i.date))})`;
      else if (timeMode === "task") description = `${f.project}: ${f.task} (${dateSpan(items.map((i) => i.date))})`;
      else if (timeMode === "person") description = `${f.project}: ${f.person} (${dateSpan(items.map((i) => i.date))})`;
      else description = `${f.project}: ${f.task} – ${f.person}, ${shortDate(f.date)}${f.notes ? `\n${f.notes}` : ""}`;
      lines.push({
        kind: "SERVICE", projectId: f.projectId, description, quantity, unitPrice: f.rate,
        amount: round2(quantity * f.rate), timeIds: items.map((i) => i.id), expenseIds: [],
      });
    }
  }

  if (expenseMode !== "none") {
    const groups = new Map<string, ExpenseItem[]>();
    const sorted = [...expenses].sort((a, b) => a.project.localeCompare(b.project) || a.date.localeCompare(b.date) || a.category.localeCompare(b.category));
    for (const x of sorted) {
      const sub = expenseMode === "project" ? "" : expenseMode === "category" ? x.category : x.id;
      const key = `${x.projectId}|${sub}`;
      groups.set(key, [...(groups.get(key) ?? []), x]);
    }
    for (const items of groups.values()) {
      const f = items[0];
      const total = fromCents(items.reduce((s, i) => s + cents(i.amount), 0));
      let description: string;
      if (expenseMode === "project") description = `${f.project}: Expenses (${dateSpan(items.map((i) => i.date))})`;
      else if (expenseMode === "category") description = `${f.project}: ${f.category} (${dateSpan(items.map((i) => i.date))})`;
      else description = `${f.project}: ${f.category} – ${f.person}, ${shortDate(f.date)}${f.notes ? `\n${f.notes}` : ""}`;
      lines.push({
        kind: "EXPENSE", projectId: f.projectId, description, quantity: 1, unitPrice: total,
        amount: total, timeIds: [], expenseIds: items.map((i) => i.id),
      });
    }
  }
  return lines;
}

type Priced = { kind: string; quantity: number; unitPrice: number; ofLabour?: number | null };

/** Prices disbursements lines: a percent of the hours and fees on the invoice, never of its expenses. */
export function priceDisbursements<T extends Priced>(lines: T[]): T[] {
  const labour = lines.reduce((s, l) => s + (l.kind === "SERVICE" && l.ofLabour == null ? cents(l.quantity * l.unitPrice) : 0), 0);
  return lines.map((l) => (l.ofLabour == null ? l : { ...l, quantity: 1, unitPrice: fromCents(Math.round((labour * l.ofLabour) / 100)) }));
}

export const disbursementsText = (percent: number) => `Disbursements @${percent}%`;

/** Adds a disbursements line after the labour and before the expenses. */
export function addDisbursements<T extends Priced>(lines: T[], make: (percent: number) => T, percent: number): T[] {
  const at = lines.findLastIndex((l) => l.kind === "SERVICE") + 1;
  return priceDisbursements([...lines.slice(0, at), make(percent), ...lines.slice(at)]);
}

export type TotalsInput = {
  lines: { quantity: number; unitPrice: number; taxed: boolean; taxed2: boolean }[];
  taxPercent: number | null;
  tax2Percent: number | null;
  discountPercent: number | null;
};
export type Totals = { subtotal: number; discountAmount: number; taxAmount: number; tax2Amount: number; total: number; lineAmounts: number[] };

/**
 * Subtotal, then the discount, then tax on the discounted value of the taxed lines.
 * Each tax is rounded once, on its total, the way Canadian sales tax is usually shown.
 */
export function computeTotals(input: TotalsInput): Totals {
  const lineCents = input.lines.map((l) => cents(l.quantity * l.unitPrice));
  const sub = lineCents.reduce((a, b) => a + b, 0);
  const d = (input.discountPercent ?? 0) / 100;
  const discount = Math.round(sub * d);
  const base1 = input.lines.reduce((s, l, i) => s + (l.taxed ? lineCents[i] : 0), 0) * (1 - d);
  const base2 = input.lines.reduce((s, l, i) => s + (l.taxed2 ? lineCents[i] : 0), 0) * (1 - d);
  const tax1 = input.taxPercent ? Math.round((base1 * input.taxPercent) / 100) : 0;
  const tax2 = input.tax2Percent ? Math.round((base2 * input.tax2Percent) / 100) : 0;
  return {
    subtotal: fromCents(sub),
    discountAmount: fromCents(discount),
    taxAmount: fromCents(tax1),
    tax2Amount: fromCents(tax2),
    total: fromCents(sub - discount + tax1 + tax2),
    lineAmounts: lineCents.map(fromCents),
  };
}

/** Status shown to people: drafts, open, partly paid, overdue, paid or written off. */
export function displayStatus(inv: { status: string; dueDate: string; total: number; paid: number }, today: string) {
  if (inv.status === "DRAFT") return { label: "Draft", tone: "slate" as const };
  if (inv.status === "PAID") return { label: "Paid", tone: "green" as const };
  if (inv.status === "CLOSED") return { label: "Written off", tone: "slate" as const };
  if (inv.dueDate < today) return { label: "Overdue", tone: "red" as const };
  if (inv.paid > 0) return { label: "Partly paid", tone: "amber" as const };
  return { label: "Open", tone: "brand" as const };
}

export function formatInvoiceNumber(prefix: string, n: number) {
  return `${prefix}${String(n).padStart(4, "0")}`;
}
