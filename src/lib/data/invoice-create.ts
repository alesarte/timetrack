import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { disbursementRate, underClient } from "@/lib/data/clients";
import { feeStatus } from "@/lib/data/fees";
import { allocateNumber, recalcInvoice, uninvoicedItems, unlinkItems } from "@/lib/data/invoices";
import { getSettings } from "@/lib/data/settings";
import { progressLine } from "@/lib/fees";
import { addDisbursements, buildLines, disbursementsText, formatInvoiceNumber, type ExpenseMode, type TimeMode } from "@/lib/invoice-math";
import { addDays, parseISODate, toISODate } from "@/lib/time";

export type Span = { from: string | null; to: string | null };
export type NewInvoice = {
  /** A department, or a client. A client's invoice can cover its departments' projects too. */
  clientId: string; issueDate: string;
  /** What to bill. Null makes a blank invoice. */
  work: { projectIds: string[]; time: Span; expenses: Span; timeMode: TimeMode; expenseMode: ExpenseMode; approvedOnly: boolean; stages: Record<string, number>; /** Percent of labour. Left out, the client's own setting is used. */ disbursements?: number | null } | null;
};

/** Drafts an invoice, either blank or from a client's uninvoiced time, expenses and fixed fees. */
export async function makeInvoice(userId: string, input: NewInvoice) {
  const s = await getSettings(), client = await db.client.findUnique({ where: { id: input.clientId }, include: { parent: true, departments: { where: { isActive: true } } } }), w = input.work;
  if (!client) throw new Error("Choose a client.");
  let lines: (ReturnType<typeof buildLines>[number] & { stageId?: string; percent?: number })[] = [], span: Span = { from: null, to: null };
  if (w) {
    if (!w.projectIds.length) throw new Error("Choose at least one project.");
    const other = await db.project.findFirst({ where: { id: { in: w.projectIds }, client: { ...underClient(client.id), currency: { not: client.currency } } }, include: { client: true } });
    if (other) throw new Error(`${other.name} is billed in ${other.client.currency}, so it can't go on an invoice in ${client.currency}.`);
    // Fixed fees: each stage is billed up to the percent complete typed in.
    const status = await feeStatus(w.projectIds);
    const names = new Map((await db.project.findMany({ where: { id: { in: [...status.keys()] }, client: underClient(client.id) }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    for (const [id, st] of status) for (const stage of st.stages) {
      const name = names.get(id), percent = w.stages[stage.id];
      const line = name && percent !== undefined ? progressLine({ id, name }, stage, percent) : null;
      if (line) lines.push(line);
    }
    if (w.timeMode === "none" && w.expenseMode === "none" && !lines.length) throw new Error("Include hours, expenses or both.");
    const base = { clientId: client.id, projectIds: w.projectIds, approvedOnly: w.approvedOnly };
    const [t, x] = await Promise.all([uninvoicedItems({ ...base, ...w.time }), uninvoicedItems({ ...base, ...w.expenses })]);
    lines = [...lines, ...buildLines(t.time, x.expenses, w.timeMode, w.expenseMode)];
    if (!lines.length) throw new Error(status.size ? "Nothing to bill. Raise a stage's percent complete, or choose other work." : "Nothing uninvoiced matches these choices.");
    if (lines.length > 500) throw new Error("That would make more than 500 lines. Summarize the hours instead of listing each entry, or use a shorter period.");
    const rate = w.disbursements === undefined ? disbursementRate(client) : w.disbursements;
    if (rate && lines.some((l) => l.kind === "SERVICE")) {
      lines = addDisbursements(lines, (p) => ({ kind: "PRODUCT", projectId: null, ofLabour: p, description: disbursementsText(p), quantity: 1, unitPrice: 0, amount: 0, timeIds: [], expenseIds: [] }), rate);
      lines = lines.map((l) => (l.ofLabour ? { ...l, amount: l.unitPrice } : l));
    }
    if (w.timeMode !== "none") span = w.time;
  }
  const created = await db.$transaction(async (tx) => {
    const inv = await tx.invoice.create({
      data: {
        clientId: client.id, number: await allocateNumber(tx, formatInvoiceNumber), currency: client.currency,
        issueDate: parseISODate(input.issueDate), dueDate: parseISODate(addDays(input.issueDate, s.defaultPaymentTermDays)),
        periodStart: span.from && span.to ? parseISODate(span.from) : null, periodEnd: span.from && span.to ? parseISODate(span.to) : null,
        subject: s.invoiceSubject, notes: s.invoiceFooter, showTotalHours: s.showTotalHours, createdById: userId,
        taxName: s.defaultTaxName, taxPercent: s.defaultTaxPercent, tax2Name: s.defaultTax2Name, tax2Percent: s.defaultTax2Name ? s.defaultTax2Percent : null,
      },
    });
    for (const [i, l] of lines.entries()) {
      const line = await tx.invoiceLineItem.create({ data: {
        invoiceId: inv.id, projectId: l.projectId, stageId: l.stageId, kind: l.kind, ofLabour: l.ofLabour ?? null, description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, amount: l.amount,
        taxed: true, taxed2: Boolean(s.defaultTax2Name), sortOrder: i,
      } });
      if (l.stageId) await tx.projectStage.update({ where: { id: l.stageId }, data: { percentComplete: l.percent } });
      // Claim only items that are still uninvoiced; if someone else got there first, stop.
      const data = { invoiceId: inv.id, invoiceLineId: line.id };
      const t = await tx.timeEntry.updateMany({ where: { id: { in: l.timeIds }, invoiceId: null, draftFrom: null, timerStartedAt: null }, data });
      const x = await tx.expense.updateMany({ where: { id: { in: l.expenseIds }, invoiceId: null }, data });
      if (t.count !== l.timeIds.length || x.count !== l.expenseIds.length) throw new Error("Some of this time or these expenses changed while the invoice was being made. Please try again.");
    }
    return recalcInvoice(tx, inv.id);
  }, { timeout: 30_000 });
  await audit(userId, "create", "Invoice", created.id, null, { ...created, work: w, lines: lines.length });
  return created;
}

/** Deletes a draft, returning its time and expenses to "uninvoiced" and, if it was the newest, its number too. */
export async function discardInvoice(userId: string, id: string) {
  const inv = await db.invoice.findUnique({ where: { id }, include: { lineItems: true } });
  if (!inv) throw new Error("Invoice not found.");
  if (inv.status !== "DRAFT") throw new Error("Only drafts can be deleted. Write it off instead.");
  if (inv.quickbooksId) throw new Error("This invoice is in QuickBooks, so it can't be deleted here. Send it again, or write it off.");
  await db.$transaction(async (tx) => {
    await unlinkItems(tx, id);
    await tx.invoice.delete({ where: { id } });
    const s = await tx.companySettings.findUniqueOrThrow({ where: { id: 1 } });
    if (inv.number === formatInvoiceNumber(s.invoicePrefix, s.nextInvoiceNumber - 1)) await tx.companySettings.updateMany({ where: { id: 1, nextInvoiceNumber: s.nextInvoiceNumber }, data: { nextInvoiceNumber: { decrement: 1 } } });
  });
  await audit(userId, "delete", "Invoice", id, { ...inv, issueDate: toISODate(inv.issueDate) }, null);
}
