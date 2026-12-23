"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { feeStatus } from "@/lib/data/fees";
import { progressLine } from "@/lib/fees";
import { getSettings } from "@/lib/data/settings";
import { uninvoicedItems, recalcInvoice, allocateNumber, unlinkItems } from "@/lib/data/invoices";
import { buildLines, formatInvoiceNumber, round2, TIME_MODES, EXPENSE_MODES } from "@/lib/invoice-math";
import { type FormState, str, optStr, num, bool, oneOf, optDate, safeError } from "@/lib/form";
import { addDays, todayIn, parseISODate } from "@/lib/time";

type Result = { ok: boolean; error?: string };
const fail = (e: unknown): Result => ({ ok: false, error: safeError(e)?.error ?? "Failed." });

function refresh(id?: string) {
  revalidatePath("/invoices");
  if (id) revalidatePath(`/invoices/${id}`);
}

async function loadInvoice(id: string) {
  const inv = await db.invoice.findUnique({ where: { id }, include: { payments: true } });
  if (!inv) throw new Error("Invoice not found.");
  return inv;
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

/** Creates an invoice, either blank or from the client's uninvoiced time and expenses. */
export async function createInvoice(_prev: FormState, fd: FormData): Promise<FormState> {
  let id: string;
  try {
    const user = await requireRole("ADMIN");
    const settings = await getSettings();
    const clientId = str(fd, "clientId", 40);
    const client = await db.client.findUnique({ where: { id: clientId } });
    if (!client) return { error: "Choose a client." };

    const source = oneOf(fd, "source", ["tracked", "blank"] as const, "tracked");
    const issue = optDate(fd, "issueDate") ?? parseISODate(todayIn(user.timezone));
    const terms = num(fd, "terms", { min: 0, max: 365 }) ?? settings.defaultPaymentTermDays;
    const issueIso = issue.toISOString().slice(0, 10);
    const due = parseISODate(addDays(issueIso, terms));

    let lines: (ReturnType<typeof buildLines>[number] & { stageId?: string; percent?: number })[] = [];
    let period: { start: Date | null; end: Date | null } = { start: null, end: null };
    let filter: Parameters<typeof uninvoicedItems>[0] | null = null;
    if (source === "tracked") {
      const projectIds = fd.getAll("projectIds").map(String).filter((p) => /^[a-z0-9]{10,40}$/i.test(p));
      if (projectIds.length === 0) return { error: "Choose at least one project." };
      const usePeriod = oneOf(fd, "period", ["all", "range"] as const, "all") === "range";
      const from = usePeriod ? optDate(fd, "from") : null;
      const to = usePeriod ? optDate(fd, "to") : null;
      if (usePeriod && (!from || !to)) return { error: "Enter both dates, or choose “All uninvoiced”." };
      if (from && to && to < from) return { error: "The end date is before the start date." };
      filter = {
        clientId, projectIds,
        from: from ? from.toISOString().slice(0, 10) : null,
        to: to ? to.toISOString().slice(0, 10) : null,
        approvedOnly: bool(fd, "approvedOnly"),
      };
      const timeMode = oneOf(fd, "timeMode", TIME_MODES, "project");
      const expenseMode = oneOf(fd, "expenseMode", EXPENSE_MODES, "project");
      // Fixed fees: each stage is billed up to the percent complete typed in.
      const fees: typeof lines = [];
      const status = await feeStatus(projectIds);
      const names = new Map((await db.project.findMany({ where: { id: { in: [...status.keys()] }, clientId }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
      for (const [projectId, st] of status) {
        const name = names.get(projectId);
        if (!name) continue;
        for (const stage of st.stages) {
          const percent = num(fd, `stage.${stage.id}`, { min: 0, max: 100 });
          const line = percent === null ? null : progressLine({ id: projectId, name }, stage, percent);
          if (line) fees.push(line);
        }
      }
      if (timeMode === "none" && expenseMode === "none" && fees.length === 0) return { error: "Include time, expenses or both." };
      const items = await uninvoicedItems(filter);
      lines = [...fees, ...buildLines(items.time, items.expenses, timeMode, expenseMode)];
      if (lines.length === 0) return { error: status.size ? "Nothing to bill. Raise a stage's percent complete, or choose other work." : "Nothing uninvoiced matches these choices." };
      if (lines.length > 500) return { error: "That would make more than 500 lines. Summarize the time instead of listing each entry, or use a shorter period." };
      period = { start: from, end: to };
    }

    const created = await db.$transaction(async (tx) => {
      const number = await allocateNumber(tx, formatInvoiceNumber);
      const inv = await tx.invoice.create({
        data: {
          clientId, number, currency: client.currency, issueDate: issue, dueDate: due,
          periodStart: period.start, periodEnd: period.end,
          subject: optStr(fd, "subject", 300),
          taxName: settings.defaultTaxName, taxPercent: settings.defaultTaxPercent,
          tax2Name: settings.defaultTax2Name, tax2Percent: settings.defaultTax2Name ? settings.defaultTax2Percent : null,
          notes: settings.invoiceFooter, createdById: user.id,
        },
      });
      for (const [i, l] of lines.entries()) {
        const line = await tx.invoiceLineItem.create({
          data: {
            invoiceId: inv.id, projectId: l.projectId, stageId: l.stageId, kind: l.kind, description: l.description,
            quantity: l.quantity, unitPrice: l.unitPrice, amount: l.amount,
            taxed: true, taxed2: Boolean(settings.defaultTax2Name), sortOrder: i,
          },
        });
        if (l.stageId) await tx.projectStage.update({ where: { id: l.stageId }, data: { percentComplete: l.percent } });
        // Claim only items that are still uninvoiced; if someone else got there first, stop.
        const t = l.timeIds.length
          ? await tx.timeEntry.updateMany({ where: { id: { in: l.timeIds }, invoiceId: null, timerStartedAt: null }, data: { invoiceId: inv.id, invoiceLineId: line.id } })
          : { count: 0 };
        const x = l.expenseIds.length
          ? await tx.expense.updateMany({ where: { id: { in: l.expenseIds }, invoiceId: null }, data: { invoiceId: inv.id, invoiceLineId: line.id } })
          : { count: 0 };
        if (t.count !== l.timeIds.length || x.count !== l.expenseIds.length) {
          throw new Error("Some of this time or these expenses changed while the invoice was being made. Please try again.");
        }
      }
      return recalcInvoice(tx, inv.id);
    });
    id = created.id;
    await audit(user.id, "create", "Invoice", created.id, null, { ...created, source, filter, lines: lines.length });
  } catch (e) {
    return safeError(e);
  }
  refresh();
  redirect(`/invoices/${id}`);
}

// ---------------------------------------------------------------------------
// Edit a draft
// ---------------------------------------------------------------------------

const LineSchema = z.object({
  id: z.string().max(40).optional(),
  kind: z.enum(["SERVICE", "PRODUCT", "EXPENSE"]),
  description: z.string().trim().min(1, "Every line needs a description.").max(5000),
  quantity: z.number().finite().min(-100000).max(100000),
  unitPrice: z.number().finite().min(-10000000).max(10000000),
  taxed: z.boolean(),
  taxed2: z.boolean(),
  projectId: z.string().max(40).nullable().optional(),
});
const LinesSchema = z.array(LineSchema).max(500, "An invoice can have at most 500 lines.");

export async function saveInvoice(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    const before = await db.invoice.findUnique({ where: { id }, include: { lineItems: true } });
    if (!before) return { error: "Invoice not found." };
    if (before.status !== "DRAFT") return { error: "Only draft invoices can be edited. Return it to draft first." };

    let parsed: z.infer<typeof LinesSchema>;
    try {
      parsed = LinesSchema.parse(JSON.parse(str(fd, "lines", 2_000_000) || "[]"));
    } catch (e) {
      if (e instanceof z.ZodError) return { error: e.issues[0]?.message ?? "Check the lines." };
      return { error: "Check the lines." };
    }
    const number = str(fd, "number", 40);
    if (!number) return { error: "Enter an invoice number." };
    const issueDate = optDate(fd, "issueDate");
    const dueDate = optDate(fd, "dueDate");
    if (!issueDate || !dueDate) return { error: "Enter the issue and due dates." };
    if (dueDate < issueDate) return { error: "The due date can't be before the issue date." };
    const taxName = optStr(fd, "taxName", 30);
    const tax2Name = optStr(fd, "tax2Name", 30);
    const data = {
      number, issueDate, dueDate,
      subject: optStr(fd, "subject", 300),
      notes: optStr(fd, "notes", 5000),
      taxName, taxPercent: taxName ? num(fd, "taxPercent", { min: 0, max: 100 }) : null,
      tax2Name, tax2Percent: tax2Name ? num(fd, "tax2Percent", { min: 0, max: 100 }) : null,
      discountPercent: num(fd, "discountPercent", { min: 0, max: 100 }) || null,
      periodStart: optDate(fd, "periodStart"),
      periodEnd: optDate(fd, "periodEnd"),
    };
    const existingIds = new Set(before.lineItems.map((l) => l.id));
    for (const l of parsed) if (l.id && !existingIds.has(l.id)) return { error: "A line on this invoice no longer exists. Reload the page." };
    const keep = new Set(parsed.map((l) => l.id).filter(Boolean));
    const removed = before.lineItems.filter((l) => !keep.has(l.id)).map((l) => l.id);

    const after = await db.$transaction(async (tx) => {
      // Lines that were removed release their time and expenses back to "uninvoiced".
      if (removed.length) {
        await unlinkItems(tx, id, removed);
        await tx.invoiceLineItem.deleteMany({ where: { id: { in: removed }, invoiceId: id } });
      }
      for (const [i, l] of parsed.entries()) {
        const values = {
          kind: l.kind, description: l.description, quantity: round2(l.quantity), unitPrice: round2(l.unitPrice),
          amount: round2(round2(l.quantity) * round2(l.unitPrice)), taxed: l.taxed, taxed2: l.taxed2, sortOrder: i,
        };
        if (l.id) await tx.invoiceLineItem.update({ where: { id: l.id }, data: values });
        else await tx.invoiceLineItem.create({ data: { ...values, invoiceId: id, projectId: null } });
      }
      await tx.invoice.update({ where: { id }, data });
      return recalcInvoice(tx, id);
    });
    await audit(user.id, "update", "Invoice", id, before, { ...after, lines: parsed });
  } catch (e) {
    if (e && typeof e === "object" && "code" in e && (e as { code: string }).code === "P2002") return { error: "That invoice number is already used." };
    return safeError(e);
  }
  refresh(id);
  redirect(`/invoices/${id}`);
}

// ---------------------------------------------------------------------------
// Status changes
// ---------------------------------------------------------------------------

async function setStatus(id: string, from: string[], data: { status: "DRAFT" | "OPEN" | "PAID" | "CLOSED"; sentAt?: Date | null; paidAt?: Date | null }, action: string): Promise<Result> {
  try {
    const user = await requireRole("ADMIN");
    const inv = await loadInvoice(id);
    if (!from.includes(inv.status)) return { ok: false, error: "This invoice has changed. Reload the page." };
    const after = await db.invoice.update({ where: { id }, data });
    await audit(user.id, action, "Invoice", id, inv, after);
  } catch (e) {
    return fail(e);
  }
  refresh(id);
  return { ok: true };
}

/** Marks a draft as sent. Its time and expenses are then locked. */
export async function markSent(id: string): Promise<Result> {
  await requireRole("ADMIN");
  const count = await db.invoiceLineItem.count({ where: { invoiceId: id } });
  if (count === 0) return { ok: false, error: "Add at least one line first." };
  return setStatus(id, ["DRAFT"], { status: "OPEN", sentAt: new Date() }, "send");
}

export async function returnToDraft(id: string): Promise<Result> {
  await requireRole("ADMIN");
  const payments = await db.invoicePayment.count({ where: { invoiceId: id } });
  if (payments) return { ok: false, error: "Delete the payments on this invoice first." };
  return setStatus(id, ["OPEN"], { status: "DRAFT", sentAt: null }, "unsend");
}

/** Writes off what is left to pay. */
export async function closeInvoice(id: string): Promise<Result> {
  return setStatus(id, ["OPEN"], { status: "CLOSED" }, "close");
}

export async function reopenInvoice(id: string): Promise<Result> {
  return setStatus(id, ["CLOSED"], { status: "OPEN" }, "reopen");
}

/** Deletes a draft and returns its time and expenses to "uninvoiced". */
export async function deleteInvoice(id: string): Promise<Result> {
  try {
    const user = await requireRole("ADMIN");
    const inv = await db.invoice.findUnique({ where: { id }, include: { lineItems: true } });
    if (!inv) return { ok: false, error: "Invoice not found." };
    if (inv.status !== "DRAFT") return { ok: false, error: "Only drafts can be deleted. Write it off instead." };
    await db.$transaction(async (tx) => {
      await unlinkItems(tx, id);
      await tx.invoice.delete({ where: { id } });
    });
    await audit(user.id, "delete", "Invoice", id, inv, null);
  } catch (e) {
    return fail(e);
  }
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

export async function recordPayment(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    const amount = num(fd, "amount", { min: 0.01, max: 100_000_000 });
    const paidDate = optDate(fd, "paidDate");
    if (!amount) return { error: "Enter the amount received." };
    if (!paidDate) return { error: "Enter the date it was paid." };
    const result = await db.$transaction(async (tx) => {
      // Lock the invoice row so two people recording payments can't both pass the balance check.
      await tx.$executeRaw`SELECT 1 FROM "Invoice" WHERE id = ${id} FOR UPDATE`;
      const inv = await tx.invoice.findUnique({ where: { id }, include: { payments: true } });
      if (!inv) throw new Error("Invoice not found.");
      if (inv.status !== "OPEN") throw new Error("Payments can only be recorded on sent, unpaid invoices.");
      const paidCents = inv.payments.reduce((s, p) => s + Math.round(Number(p.amount) * 100), 0);
      const balance = Math.round(Number(inv.total) * 100) - paidCents;
      const c = Math.round(amount * 100);
      if (c > balance) throw new Error(`That is more than the ${(balance / 100).toFixed(2)} still owing.`);
      const payment = await tx.invoicePayment.create({ data: { invoiceId: id, amount: c / 100, paidDate, notes: optStr(fd, "notes", 500) } });
      if (c === balance) await tx.invoice.update({ where: { id }, data: { status: "PAID", paidAt: paidDate } });
      return payment;
    });
    await audit(user.id, "create", "InvoicePayment", result.id, null, result);
  } catch (e) {
    return safeError(e);
  }
  refresh(id);
  return { ok: true };
}

export async function deletePayment(paymentId: string): Promise<Result> {
  let invoiceId: string;
  try {
    const user = await requireRole("ADMIN");
    const p = await db.invoicePayment.findUnique({ where: { id: paymentId }, include: { invoice: true } });
    if (!p) return { ok: false, error: "Payment not found." };
    if (p.invoice.status === "CLOSED") return { ok: false, error: "Reopen the invoice first." };
    invoiceId = p.invoiceId;
    await db.$transaction(async (tx) => {
      await tx.invoicePayment.delete({ where: { id: paymentId } });
      if (p.invoice.status === "PAID") await tx.invoice.update({ where: { id: p.invoiceId }, data: { status: "OPEN", paidAt: null } });
    });
    await audit(user.id, "delete", "InvoicePayment", paymentId, p, null);
  } catch (e) {
    return fail(e);
  }
  refresh(invoiceId);
  return { ok: true };
}
