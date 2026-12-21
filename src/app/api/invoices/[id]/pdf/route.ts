import { requireRole } from "@/lib/authz";
import { getInvoice } from "@/lib/data/invoices";
import { getSettings } from "@/lib/data/settings";
import { renderInvoicePdf } from "@/lib/invoice-pdf";
import { toISODate } from "@/lib/time";

/** Invoice PDF (admins only). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  await requireRole("ADMIN");
  const { id } = await ctx.params;
  const inv = await getInvoice(id);
  if (!inv) return new Response("Not found", { status: 404 });
  const s = await getSettings();
  const n = (d: unknown) => (d === null || d === undefined ? null : Number(d));
  const pdf = await renderInvoicePdf({
    company: { name: s.companyName, address: s.companyAddress, taxNumber: s.taxRegistrationNumber },
    client: { name: inv.client.name, address: inv.client.address },
    number: inv.number, status: inv.status, currency: inv.currency, subject: inv.subject, notes: inv.notes,
    issueDate: toISODate(inv.issueDate), dueDate: toISODate(inv.dueDate),
    periodStart: inv.periodStart ? toISODate(inv.periodStart) : null, periodEnd: inv.periodEnd ? toISODate(inv.periodEnd) : null,
    lines: inv.lineItems.map((l) => ({ description: l.description, quantity: Number(l.quantity), unitPrice: Number(l.unitPrice), amount: Number(l.amount), kind: l.kind })),
    subtotal: Number(inv.subtotal), discountPercent: n(inv.discountPercent), discountAmount: Number(inv.discountAmount),
    taxName: inv.taxName, taxPercent: n(inv.taxPercent), taxAmount: Number(inv.taxAmount),
    tax2Name: inv.tax2Name, tax2Percent: n(inv.tax2Percent), tax2Amount: Number(inv.tax2Amount),
    total: Number(inv.total), paid: inv.paid, balance: inv.balance,
  });
  // File name uses spaces, not underscores, and only safe characters.
  const safe = `Invoice ${inv.number.replace(/[^\w .-]/g, "")}${inv.status === "DRAFT" ? " (draft)" : ""}.pdf`;
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${safe}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
