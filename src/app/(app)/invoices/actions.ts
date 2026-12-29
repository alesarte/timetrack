"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { sameClient } from "@/lib/data/clients";
import { breakdownFile, costShares, invoiceBreakdown } from "@/lib/data/breakdown";
import type { CostShares } from "@/lib/breakdown";
import { requireRole } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { money } from "@/lib/display";
import { discardInvoice, makeInvoice } from "@/lib/data/invoice-create";
import { invoicePdf } from "@/lib/data/invoice-send";
import { syncQuickBooks } from "@/lib/data/quickbooks";
import { MESSAGE_KINDS, type MessageKind } from "@/lib/invoice-text";
import { isEmail, sendMail } from "@/lib/mail";
import { getSettings } from "@/lib/data/settings";
import { getInvoice, recalcInvoice, unlinkItems } from "@/lib/data/invoices";
import { round2, TIME_MODES, EXPENSE_MODES } from "@/lib/invoice-math";
import { type FormState, str, optStr, num, bool, oneOf, optDate, safeError } from "@/lib/form";
import { todayIn, toISODate } from "@/lib/time";

const CURRENCIES = ["CAD", "USD", "EUR", "GBP"] as const;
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

const range = z.enum(["all", "range", "none"]);
const iso = (d: Date | null) => (d ? toISODate(d) : null);

/** Drafts an invoice, then opens it for checking. */
export async function createInvoice(_prev: FormState, fd: FormData): Promise<FormState> {
  let id: string;
  try {
    const user = await requireRole("ADMIN");
    const span = (name: string) => {
      const which = range.parse(str(fd, name, 10) || "all"), from = optDate(fd, `${name}From`), to = optDate(fd, `${name}To`);
      if (which !== "range") return { from: null, to: null };
      if (!from || !to) throw new Error("Enter both dates, or choose “All uninvoiced”.");
      if (to < from) throw new Error("The end date is before the start date.");
      return { from: iso(from), to: iso(to) };
    };
    const stages: Record<string, number> = {};
    for (const key of fd.keys()) if (key.startsWith("stage.")) { const n = num(fd, key, { min: 0, max: 100 }); if (n !== null) stages[key.slice(6)] = n; }
    const inv = await makeInvoice(user.id, {
      clientId: str(fd, "clientId", 40), issueDate: todayIn(user.timezone),
      work: str(fd, "source", 10) === "blank" ? null : {
        projectIds: fd.getAll("projectIds").map(String).filter((p) => /^[a-z0-9]{10,40}$/i.test(p)),
        time: span("hours"), expenses: span("expenses"), approvedOnly: bool(fd, "approvedOnly"), stages,
        timeMode: str(fd, "hours", 10) === "none" ? "none" : oneOf(fd, "timeMode", TIME_MODES, "task"),
        expenseMode: str(fd, "expenses", 10) === "none" ? "none" : oneOf(fd, "expenseMode", EXPENSE_MODES, "category"),
      },
    });
    id = inv.id;
  } catch (e) {
    return safeError(e);
  }
  refresh();
  redirect(`/invoices/${id}/edit?new=1`);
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
      number, issueDate, dueDate, poNumber: optStr(fd, "poNumber", 60), showTotalHours: bool(fd, "showTotalHours"),
      currency: oneOf(fd, "currency", CURRENCIES, before.currency as (typeof CURRENCIES)[number]),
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
    const owned = new Map(before.lineItems.map((l) => [l.id, l]));
    const projects = new Set((await db.project.findMany({ where: { ...sameClient(await db.client.findUniqueOrThrow({ where: { id: before.clientId } })), id: { in: parsed.flatMap((l) => (l.projectId ? [l.projectId] : [])) } }, select: { id: true } })).map((p) => p.id));
    // A line made from tracked work, or from a stage of a fixed fee, stays with its project.
    const tied = new Set([
      ...(await db.timeEntry.findMany({ where: { invoiceId: id, invoiceLineId: { not: null } }, distinct: ["invoiceLineId"], select: { invoiceLineId: true } })),
      ...(await db.expense.findMany({ where: { invoiceId: id, invoiceLineId: { not: null } }, distinct: ["invoiceLineId"], select: { invoiceLineId: true } })),
    ].map((x) => x.invoiceLineId));
    const projectFor = (l: (typeof parsed)[number]) => {
      const was = l.id ? owned.get(l.id) : undefined;
      if (was && (was.stageId || tied.has(was.id) || l.projectId === undefined)) return was.projectId;
      return l.projectId && projects.has(l.projectId) ? l.projectId : null;
    };
    const keepItems = (await getSettings()).keepInvoicedOnDelete;
    const keep = new Set(parsed.map((l) => l.id).filter(Boolean));
    const removed = before.lineItems.filter((l) => !keep.has(l.id)).map((l) => l.id);

    const after = await db.$transaction(async (tx) => {
      // Lines that were removed release their time and expenses back to "uninvoiced".
      if (removed.length) {
        // Unless the company has chosen to keep them marked as invoiced.
        if (!keepItems) await unlinkItems(tx, id, removed);
        await tx.invoiceLineItem.deleteMany({ where: { id: { in: removed }, invoiceId: id } });
      }
      for (const [i, l] of parsed.entries()) {
        const values = {
          kind: l.kind, description: l.description, quantity: round2(l.quantity), unitPrice: round2(l.unitPrice),
          amount: round2(round2(l.quantity) * round2(l.unitPrice)), taxed: l.taxed, taxed2: l.taxed2, sortOrder: i, projectId: projectFor(l),
        };
        if (l.id) await tx.invoiceLineItem.update({ where: { id: l.id }, data: values });
        else await tx.invoiceLineItem.create({ data: { ...values, invoiceId: id } });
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

async function setStatus(id: string, from: string[], data: { status: "DRAFT" | "OPEN" | "PAID" | "CLOSED"; sentAt?: Date | null; paidAt?: Date | null; quickbooksAt?: null; quickbooksProblem?: string; costShares?: CostShares }, action: string): Promise<Result> {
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
  const inv = await loadInvoice(id);
  const r = await setStatus(id, ["DRAFT"], { status: "OPEN", sentAt: new Date(), quickbooksAt: null, costShares: await costShares(inv.clientId) }, "send");
  if (r.ok) after(syncQuickBooks);
  return r;
}

export type Letter = { kind: MessageKind; to: string[]; cc: string[]; bcc: string[]; subject: string; body: string; attach: boolean; breakdown: boolean };

/** Emails the client about an invoice. Sending a draft also marks it as sent. */
export async function emailInvoice(id: string, m: Letter): Promise<Result> {
  try {
    const user = await requireRole("ADMIN"), s = await getSettings(), inv = await getInvoice(id);
    if (!inv) return { ok: false, error: "Invoice not found." };
    if (!Object.hasOwn(MESSAGE_KINDS, m.kind)) return { ok: false, error: "Unknown message." };
    if (m.kind === "reminder" && inv.status !== "OPEN") return { ok: false, error: "Reminders are for sent, unpaid invoices." };
    if (m.kind === "thanks" && !inv.payments.length) return { ok: false, error: "No payment has been recorded yet." };
    if (!inv.lineItems.length) return { ok: false, error: "Add at least one line first." };
    if (!s.mailFrom) return { ok: false, error: "Add the mailbox to send from in Settings, under Connections." };
    const seen = new Set<string>();
    const list = (xs: string[]) => xs.map((x) => String(x).trim().toLowerCase()).filter((x) => x && !seen.has(x) && seen.add(x));
    const to = list(m.to), cc = list(m.cc), bcc = list(m.bcc), subject = String(m.subject).replace(/\s+/g, " ").trim().slice(0, 300), body = String(m.body).trim().slice(0, 20_000);
    if (!to.length) return { ok: false, error: "Choose who to send it to." };
    const bad = [...to, ...cc, ...bcc].find((x) => !isEmail(x));
    if (bad) return { ok: false, error: `${bad} isn't an email address.` };
    if (seen.size > 50) return { ok: false, error: "Send to 50 people or fewer." };
    if (!subject || !body) return { ok: false, error: "Enter a subject and a message." };
    // The client's copy never carries the draft stamp.
    const pdf = m.attach ? await invoicePdf(inv, inv.status === "DRAFT" ? "OPEN" : inv.status) : null;
    const parts = m.breakdown ? await invoiceBreakdown(inv) : null, sheet = parts && (await breakdownFile(inv, parts));
    await sendMail({ from: s.mailFrom, to, cc, bcc, subject, text: body, attachments: [...(pdf ? [{ name: pdf.name, type: "application/pdf", data: pdf.data }] : []), ...(sheet ? [{ name: sheet.name, type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data: sheet.data }] : [])] });
    await db.invoiceMessage.create({ data: { invoiceId: id, kind: m.kind, to, cc, bcc, subject, body, sentById: user.id } });
    if (inv.status === "DRAFT") await db.invoice.updateMany({ where: { id, status: "DRAFT" }, data: { status: "OPEN", sentAt: new Date(), quickbooksAt: null, costShares: await costShares(inv.clientId) } });
    await audit(user.id, `email_${m.kind}`, "Invoice", id, null, { recipients: seen.size });
  } catch (e) {
    return fail(e);
  }
  refresh(id);
  after(syncQuickBooks);
  return { ok: true };
}

export async function returnToDraft(id: string): Promise<Result> {
  await requireRole("ADMIN");
  const payments = await db.invoicePayment.count({ where: { invoiceId: id } });
  if (payments) return { ok: false, error: "Delete the payments on this invoice first." };
  return setStatus(id, ["OPEN"], { status: "DRAFT", sentAt: null }, "unsend");
}

/** Writes off what is left to pay. */
export async function closeInvoice(id: string): Promise<Result> {
  await requireRole("ADMIN");
  const inv = await db.invoice.findUnique({ where: { id }, select: { quickbooksId: true } });
  return setStatus(id, ["OPEN"], { status: "CLOSED", ...(inv?.quickbooksId ? { quickbooksProblem: "Written off here. Write it off in QuickBooks too." } : {}) }, "close");
}

export async function reopenInvoice(id: string): Promise<Result> {
  return setStatus(id, ["CLOSED"], { status: "OPEN" }, "reopen");
}

/** Deletes a draft and returns its time and expenses to "uninvoiced". */
export async function deleteInvoice(id: string): Promise<Result> {
  try {
    await discardInvoice((await requireRole("ADMIN")).id, id);
  } catch (e) {
    return fail(e);
  }
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

/** Records one payment, across as many of a client's invoices as it covers. */
export async function recordPayment(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    const paidDate = optDate(fd, "paidDate"), notes = optStr(fd, "notes", 500);
    if (!paidDate) return { error: "Enter the date it was paid." };
    const parts = [...fd.keys()].filter((k) => k.startsWith("amount.")).flatMap((k) => { const n = num(fd, k, { min: 0, max: 100_000_000 }); return n ? [{ id: k.slice(7), c: Math.round(n * 100) }] : []; }).sort((a, b) => a.id.localeCompare(b.id));
    if (!parts.length) return { error: "Enter the amount received." };
    const groupId = parts.length > 1 ? randomUUID() : null;
    const payments = await db.$transaction(async (tx) => {
      const out = [], clients = new Set<string>();
      for (const p of parts) {
        // Lock the invoice row so two people recording payments can't both pass the balance check.
        await tx.$executeRaw`SELECT 1 FROM "Invoice" WHERE id = ${p.id} FOR UPDATE`;
        const inv = await tx.invoice.findUnique({ where: { id: p.id }, include: { payments: true } });
        if (!inv) throw new Error("Invoice not found.");
        clients.add(`${inv.clientId} ${inv.currency}`);
        if (clients.size > 1) throw new Error("One payment can only cover invoices for the same client, in the same currency.");
        if (inv.status !== "OPEN") throw new Error("Payments can only be recorded on sent, unpaid invoices.");
        const balance = Math.round(Number(inv.total) * 100) - inv.payments.reduce((s, x) => s + Math.round(Number(x.amount) * 100), 0);
        if (p.c > balance) throw new Error(`That is more than the ${money(balance / 100, inv.currency)} still owing on invoice ${inv.number}.`);
        out.push(await tx.invoicePayment.create({ data: { invoiceId: p.id, amount: p.c / 100, paidDate, notes, groupId } }));
        if (p.c === balance) await tx.invoice.update({ where: { id: p.id }, data: { status: "PAID", paidAt: paidDate } });
      }
      return out;
    });
    for (const p of payments) await audit(user.id, "create", "InvoicePayment", p.id, null, p);
    for (const p of parts) refresh(p.id);
  } catch (e) {
    return safeError(e);
  }
  after(syncQuickBooks);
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
      if (p.quickbooksId) await tx.invoice.update({ where: { id: p.invoiceId }, data: { quickbooksProblem: "A payment was deleted here but is still in QuickBooks. Delete or correct it there too." } });
      if (p.invoice.status === "PAID") await tx.invoice.update({ where: { id: p.invoiceId }, data: { status: "OPEN", paidAt: null } });
    });
    await audit(user.id, "delete", "InvoicePayment", paymentId, p, null);
  } catch (e) {
    return fail(e);
  }
  refresh(invoiceId);
  return { ok: true };
}

/** Sends an invoice to QuickBooks again after a problem has been fixed. */
export async function retryQuickBooks(id: string): Promise<Result> {
  try {
    const user = await requireRole("ADMIN"), inv = await loadInvoice(id);
    await db.invoice.update({ where: { id }, data: { quickbooksProblem: null, ...(["OPEN", "PAID"].includes(inv.status) ? { quickbooksAt: null } : {}) } });
    await audit(user.id, "retry_quickbooks", "Invoice", id);
    await syncQuickBooks();
  } catch (e) {
    return fail(e);
  }
  refresh(id);
  return { ok: true };
}
