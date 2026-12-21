import { notFound, redirect } from "next/navigation";
import { requireRole } from "@/lib/authz";
import { getInvoice } from "@/lib/data/invoices";
import { toISODate } from "@/lib/time";
import { PageHeader } from "@/components/ui";
import { InvoiceEditor } from "./editor";

export const metadata = { title: "Edit invoice" };

export default async function EditInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("ADMIN");
  const { id } = await params;
  const inv = await getInvoice(id);
  if (!inv) notFound();
  if (inv.status !== "DRAFT") redirect(`/invoices/${id}`);
  const n = (d: unknown) => (d === null || d === undefined ? null : Number(d));
  return (
    <div className="max-w-5xl">
      <PageHeader title={`Edit invoice ${inv.number}`} back={{ href: `/invoices/${id}`, label: "Back to invoice" }} />
      <InvoiceEditor
        id={inv.id}
        clientName={inv.client.name}
        currency={inv.currency}
        invoice={{
          number: inv.number, subject: inv.subject ?? "", notes: inv.notes ?? "",
          issueDate: toISODate(inv.issueDate), dueDate: toISODate(inv.dueDate),
          periodStart: inv.periodStart ? toISODate(inv.periodStart) : "", periodEnd: inv.periodEnd ? toISODate(inv.periodEnd) : "",
          taxName: inv.taxName ?? "", taxPercent: n(inv.taxPercent), tax2Name: inv.tax2Name ?? "", tax2Percent: n(inv.tax2Percent),
          discountPercent: n(inv.discountPercent),
        }}
        lines={inv.lineItems.map((l) => ({
          id: l.id, kind: l.kind, description: l.description, quantity: String(Number(l.quantity)), unitPrice: String(Number(l.unitPrice)),
          taxed: l.taxed, taxed2: l.taxed2, linked: l._count.timeEntries + l._count.expenses,
        }))}
      />
    </div>
  );
}
