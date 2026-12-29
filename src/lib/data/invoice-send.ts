import "server-only";
import { db } from "@/lib/db";
import { getInvoice } from "@/lib/data/invoices";
import { getSettings } from "@/lib/data/settings";
import { renderInvoicePdf } from "@/lib/invoice-pdf";
import { fill, labelsFrom, messagesFrom, type MessageKind, type Values } from "@/lib/invoice-text";
import { money } from "@/lib/display";
import { formatDate, toISODate } from "@/lib/time";

export type FullInvoice = NonNullable<Awaited<ReturnType<typeof getInvoice>>>;

export async function invoicePdf(inv: FullInvoice, status = inv.status) {
  const s = await getSettings(), n = (d: unknown) => (d === null || d === undefined ? null : Number(d));
  const data = await renderInvoicePdf({
    labels: labelsFrom(s.invoiceLabels),
    company: { name: s.companyName, address: s.companyAddress, taxNumber: s.taxRegistrationNumber },
    client: { name: inv.client.name, address: inv.client.address },
    number: inv.number, poNumber: inv.poNumber, status, currency: inv.currency, subject: inv.subject, notes: inv.notes, hours: inv.hours,
    issueDate: toISODate(inv.issueDate), dueDate: toISODate(inv.dueDate),
    periodStart: inv.periodStart ? toISODate(inv.periodStart) : null, periodEnd: inv.periodEnd ? toISODate(inv.periodEnd) : null,
    lines: inv.lineItems.map((l) => ({ description: l.description, quantity: Number(l.quantity), unitPrice: Number(l.unitPrice), amount: Number(l.amount), kind: l.kind })),
    subtotal: Number(inv.subtotal), discountPercent: n(inv.discountPercent), discountAmount: Number(inv.discountAmount),
    taxName: inv.taxName, taxPercent: n(inv.taxPercent), taxAmount: Number(inv.taxAmount),
    tax2Name: inv.tax2Name, tax2Percent: n(inv.tax2Percent), tax2Amount: Number(inv.tax2Amount),
    total: Number(inv.total), paid: inv.paid, balance: inv.balance,
  });
  // File names use spaces, and only safe characters.
  return { data, name: `Invoice ${inv.number.replace(/[^\w .-]/g, "").replace(/_/g, " ")}${status === "DRAFT" ? " (draft)" : ""}.pdf` };
}

/** The saved wording for each message, with this invoice's details filled in. */
export async function invoiceMessages(inv: FullInvoice): Promise<Record<MessageKind, { subject: string; body: string }>> {
  const s = await getSettings(), saved = messagesFrom(s.invoiceMessages);
  const values: Values = {
    invoice_id: inv.number, company_name: s.companyName, invoice_client: inv.client.name, invoice_issue_date: formatDate(toISODate(inv.issueDate)), invoice_due_date: formatDate(toISODate(inv.dueDate)),
    invoice_amount: money(Number(inv.total), inv.currency), invoice_balance: money(inv.balance, inv.currency), invoice_po_number: inv.poNumber ?? "", invoice_subject: inv.subject ?? "",
  };
  const one = (k: MessageKind) => ({ subject: fill(saved[k].subject, values), body: fill(saved[k].body, values) });
  return { invoice: one("invoice"), reminder: one("reminder"), thanks: one("thanks") };
}

/** The client's own contacts, then everyone its invoices have gone to, then contacts of the client a department belongs to. */
export async function knownAddresses(clientId: string): Promise<{ email: string; name: string | null }[]> {
  const { parentId } = await db.client.findUniqueOrThrow({ where: { id: clientId }, select: { parentId: true } });
  const [messages, contacts, wider] = await Promise.all([
    db.invoiceMessage.findMany({ where: { invoice: { clientId } }, orderBy: { createdAt: "desc" }, take: 200, select: { to: true, cc: true, bcc: true } }),
    db.clientContact.findMany({ where: { clientId, email: { not: null } }, orderBy: { firstName: "asc" } }),
    parentId ? db.clientContact.findMany({ where: { clientId: parentId, email: { not: null } }, orderBy: { firstName: "asc" } }) : [],
  ]);
  const names = new Map([...wider, ...contacts].map((c) => [c.email!.trim().toLowerCase(), [c.firstName, c.lastName].filter(Boolean).join(" ")]));
  const seen = new Set([...contacts.map((c) => c.email!), ...messages.flatMap((m) => [...m.to, ...m.cc, ...m.bcc]), ...wider.map((c) => c.email!)].map((e) => e.trim().toLowerCase()));
  return [...seen].map((email) => ({ email, name: names.get(email) ?? null }));
}
