import "server-only";
import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { toISODate, parseISODate } from "@/lib/time";
import { getSettings } from "@/lib/data/settings";
import { roundHours } from "@/lib/rounding";
import { underClient } from "@/lib/data/clients";
import { computeTotals, priceDisbursements, type TimeItem, type ExpenseItem } from "@/lib/invoice-math";

type Tx = Prisma.TransactionClient;

export type ItemFilter = { clientId: string; projectIds: string[]; from: string | null; to: string | null; approvedOnly: boolean };

/** Billable, uninvoiced, stopped time (except on fixed fees, which are billed by stage) and expenses for a client's chosen projects, its departments included. */
export async function uninvoicedItems(f: ItemFilter, tx: Tx | typeof db = db): Promise<{ time: TimeItem[]; expenses: ExpenseItem[] }> {
  const dates = {
    ...(f.from ? { gte: parseISODate(f.from) } : {}),
    ...(f.to ? { lte: parseISODate(f.to) } : {}),
  };
  const common = {
    isBillable: true,
    invoiceId: null,
    projectId: { in: f.projectIds },
    project: { client: underClient(f.clientId) },
    ...(f.from || f.to ? { spentDate: dates } : {}),
    ...(f.approvedOnly ? { status: "APPROVED" as const } : {}),
  };
  const s = await getSettings();
  const [time, expenses] = await Promise.all([
    tx.timeEntry.findMany({
      where: { ...common, project: { client: underClient(f.clientId), isFixedFee: false }, draftFrom: null, timerStartedAt: null, hours: { gt: 0 } },
      include: { project: { include: { client: true } }, task: true, user: true },
      orderBy: [{ spentDate: "asc" }, { createdAt: "asc" }],
    }),
    tx.expense.findMany({
      where: common,
      include: { project: { include: { client: true } }, category: true, user: true },
      orderBy: [{ spentDate: "asc" }, { createdAt: "asc" }],
    }),
  ]);
  // On an invoice for the whole client, work is listed under its department.
  const proj = (p: { name: string; code: string | null; clientId: string; client: { department: string | null } }) => `${p.clientId !== f.clientId && p.client.department ? `${p.client.department} – ` : ""}${p.code ? `[${p.code}] ` : ""}${p.name}`;
  return {
    time: time.map((e) => ({
      id: e.id, projectId: e.projectId, project: proj(e.project), task: e.task.name,
      person: `${e.user.firstName} ${e.user.lastName}`.trim(), date: toISODate(e.spentDate),
      hours: roundHours(Number(e.hours), s.roundMinutes, s.roundUp), rate: Number(e.billableRate ?? 0), notes: e.notes,
    })),
    expenses: expenses.map((x) => ({
      id: x.id, projectId: x.projectId, project: proj(x.project), category: x.category.name,
      person: `${x.user.firstName} ${x.user.lastName}`.trim(), date: toISODate(x.spentDate),
      amount: Number(x.totalCost), notes: x.notes,
    })),
  };
}

/** Recalculates and stores line amounts and invoice totals from the lines in the database. */
export async function recalcInvoice(tx: Tx, invoiceId: string) {
  const inv = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { lineItems: { orderBy: { sortOrder: "asc" } } } });
  const lines = priceDisbursements(inv.lineItems.map((l) => ({ kind: l.kind, quantity: Number(l.quantity), unitPrice: Number(l.unitPrice), taxed: l.taxed, taxed2: l.taxed2, ofLabour: l.ofLabour === null ? null : Number(l.ofLabour) })));
  const t = computeTotals({
    lines,
    taxPercent: inv.taxPercent === null ? null : Number(inv.taxPercent),
    tax2Percent: inv.tax2Percent === null ? null : Number(inv.tax2Percent),
    discountPercent: inv.discountPercent === null ? null : Number(inv.discountPercent),
  });
  if (t.total < 0 || t.subtotal < 0) throw new Error("The invoice total can't be below zero.");
  for (const [i, l] of inv.lineItems.entries()) {
    if (Number(l.amount) !== t.lineAmounts[i] || Number(l.unitPrice) !== lines[i].unitPrice) await tx.invoiceLineItem.update({ where: { id: l.id }, data: { amount: t.lineAmounts[i], quantity: lines[i].quantity, unitPrice: lines[i].unitPrice } });
  }
  return tx.invoice.update({
    where: { id: invoiceId },
    data: { subtotal: t.subtotal, discountAmount: t.discountAmount, taxAmount: t.taxAmount, tax2Amount: t.tax2Amount, total: t.total },
  });
}

/** Takes the next invoice number, skipping any that are already used (for example by imported invoices). */
export async function allocateNumber(tx: Tx, format: (prefix: string, n: number) => string) {
  for (let i = 0; i < 50; i++) {
    const s = await tx.companySettings.update({ where: { id: 1 }, data: { nextInvoiceNumber: { increment: 1 } } });
    const number = format(s.invoicePrefix, s.nextInvoiceNumber - 1);
    if (!(await tx.invoice.findUnique({ where: { number }, select: { id: true } }))) return number;
  }
  throw new Error("Couldn't find a free invoice number. Check the next number in Settings, under Invoices.");
}

/** Removes time and expenses from an invoice, either all of them or only those on the given lines. */
export async function unlinkItems(tx: Tx, invoiceId: string, lineIds?: string[]) {
  const where = lineIds ? { invoiceId, invoiceLineId: { in: lineIds } } : { invoiceId };
  await tx.timeEntry.updateMany({ where, data: { invoiceId: null, invoiceLineId: null } });
  await tx.expense.updateMany({ where, data: { invoiceId: null, invoiceLineId: null } });
}

export async function getInvoice(id: string) {
  const inv = await db.invoice.findUnique({
    where: { id },
    include: {
      client: { include: { contacts: { orderBy: { firstName: "asc" } }, parent: { select: { address: true } } } },
      lineItems: { orderBy: { sortOrder: "asc" }, include: { project: { select: { id: true, name: true, code: true } }, _count: { select: { timeEntries: true, expenses: true } } } },
      payments: { orderBy: { paidDate: "asc" } },
      createdBy: { select: { firstName: true, lastName: true } },
      messages: { orderBy: { createdAt: "desc" }, include: { sentBy: { select: { firstName: true, lastName: true } } } },
      _count: { select: { timeEntries: true, expenses: true } },
    },
  });
  if (!inv) return null;
  const paid = inv.payments.reduce((s, p) => s + Math.round(Number(p.amount) * 100), 0) / 100;
  // Only lines made from tracked time are counted in hours.
  const hours = inv.showTotalHours ? inv.lineItems.filter((l) => l._count.timeEntries > 0).reduce((s, l) => s + Math.round(Number(l.quantity) * 100), 0) / 100 : null;
  // A department without its own address uses its client's.
  return { ...inv, client: { ...inv.client, address: inv.client.address ?? inv.client.parent?.address ?? null }, hours, paid, balance: Math.round((Number(inv.total) - paid) * 100) / 100 };
}

export type InvoiceListRow = {
  id: string; number: string; client: string; clientId: string; subject: string | null; currency: string;
  status: string; issueDate: string; dueDate: string; total: number; paid: number;
};

export async function listInvoices(where: Prisma.InvoiceWhereInput): Promise<InvoiceListRow[]> {
  const rows = await db.invoice.findMany({
    where,
    include: { client: { select: { name: true } }, payments: { select: { amount: true } } },
    orderBy: [{ issueDate: "desc" }, { number: "desc" }],
    take: 1000,
  });
  return rows.map((r) => ({
    id: r.id, number: r.number, client: r.client.name, clientId: r.clientId, subject: r.subject, currency: r.currency,
    status: r.status, issueDate: toISODate(r.issueDate), dueDate: toISODate(r.dueDate), total: Number(r.total),
    paid: r.payments.reduce((s, p) => s + Math.round(Number(p.amount) * 100), 0) / 100,
  }));
}
