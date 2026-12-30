import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/authz";
import { disbursementRate, underClient } from "@/lib/data/clients";
import { getInvoice } from "@/lib/data/invoices";
import { toISODate } from "@/lib/time";
import { PageHeader } from "@/components/ui";
import { InvoiceEditor } from "./editor";

export const metadata = { title: "Edit invoice" };

export default async function EditInvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  await requireRole("ADMIN");
  const { id } = await params;
  const inv = await getInvoice(id);
  if (!inv) notFound();
  if (inv.status !== "DRAFT") redirect(`/invoices/${id}`);
  const isNew = (await searchParams).new === "1";
  const [projects, last] = await Promise.all([
    db.project.findMany({ where: { OR: [{ client: underClient(inv.clientId) }, { id: { in: inv.lineItems.flatMap((l) => l.projectId ?? []) } }] }, orderBy: [{ isActive: "desc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.invoice.findFirst({ where: { id: { not: id }, createdAt: { lte: inv.createdAt } }, orderBy: [{ issueDate: "desc" }, { number: "desc" }], select: { number: true } }),
  ]);
  const rate = disbursementRate(await db.client.findUniqueOrThrow({ where: { id: inv.clientId }, include: { parent: true, departments: { where: { isActive: true } } } }));
  const n = (d: unknown) => (d === null || d === undefined ? null : Number(d));
  return (
    <div className="max-w-5xl">
      <PageHeader title={isNew ? `New invoice for ${inv.client.name}` : `Edit invoice ${inv.number}`} back={isNew ? undefined : { href: `/invoices/${id}`, label: "Back to invoice" }} />
      <InvoiceEditor
        id={inv.id} isNew={isNew} projects={projects} lastNumber={last?.number ?? null}
        clientName={inv.client.name} disbursements={rate}
        invoice={{
          number: inv.number, poNumber: inv.poNumber ?? "", currency: inv.currency, showTotalHours: inv.showTotalHours, subject: inv.subject ?? "", notes: inv.notes ?? "",
          issueDate: toISODate(inv.issueDate), dueDate: toISODate(inv.dueDate),
          periodStart: inv.periodStart ? toISODate(inv.periodStart) : "", periodEnd: inv.periodEnd ? toISODate(inv.periodEnd) : "",
          taxName: inv.taxName ?? "", taxPercent: n(inv.taxPercent), tax2Name: inv.tax2Name ?? "", tax2Percent: n(inv.tax2Percent),
          discountPercent: n(inv.discountPercent),
        }}
        lines={inv.lineItems.map((l) => ({
          id: l.id, kind: l.kind, ofLabour: l.ofLabour === null ? null : String(Number(l.ofLabour)), description: l.description, quantity: String(Number(l.quantity)), unitPrice: String(Number(l.unitPrice)),
          taxed: l.taxed, taxed2: l.taxed2, linked: l._count.timeEntries + l._count.expenses, hours: l._count.timeEntries > 0, projectId: l.projectId ?? "", fixed: Boolean(l.stageId) || l._count.timeEntries + l._count.expenses > 0,
        }))}
      />
    </div>
  );
}
