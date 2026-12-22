import { notFound } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import logo from "@/assets/brand/aurora on light.png";
import { requireRole } from "@/lib/authz";
import { getInvoice } from "@/lib/data/invoices";
import { getSettings } from "@/lib/data/settings";
import { displayStatus } from "@/lib/invoice-math";
import { todayIn, toISODate, formatDateLong } from "@/lib/time";
import { PageHeader, Badge, money } from "@/components/ui";
import { InvoiceActions, Payments } from "./client";

export const metadata = { title: "Invoice" };

const pct = (n: unknown) => `${Number(Number(n).toFixed(3))}%`;

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireRole("ADMIN");
  const { id } = await params;
  const inv = await getInvoice(id);
  if (!inv) notFound();
  const s = await getSettings();
  const today = todayIn(user.timezone);
  const st = displayStatus({ status: inv.status, dueDate: toISODate(inv.dueDate), total: Number(inv.total), paid: inv.paid }, today);
  const cur = (n: unknown) => money(Number(n), inv.currency);
  const linked = inv._count.timeEntries + inv._count.expenses;

  return (
    <div className="max-w-4xl">
      <PageHeader
        title={`Invoice ${inv.number}`}
        back={{ href: "/invoices", label: "Invoices" }}
        actions={<Badge tone={st.tone}>{st.label}</Badge>}
      />
      <InvoiceActions id={inv.id} status={inv.status} hasPayments={inv.payments.length > 0} balance={inv.balance} currency={inv.currency} today={today} />

      {inv.status === "DRAFT" && (
        <p className="mb-4 rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          This is a draft. Download the PDF and send it to the client, then mark it as sent. Sending locks the {linked} time entr{linked === 1 ? "y" : "ies"} and expenses on it.
        </p>
      )}

      <article className="paper card overflow-x-auto p-4 text-slate-800 sm:p-8">
        <div className="flex flex-wrap justify-between gap-6">
          <div>
            <Image src={logo} alt="Aurora" unoptimized className="mb-3 h-14 w-auto" />
            <div className="font-semibold">{s.companyName}</div>
            {s.companyAddress && <div className="whitespace-pre-line text-sm text-slate-500">{s.companyAddress}</div>}
            {s.taxRegistrationNumber && <div className="text-sm text-slate-500">Tax registration: {s.taxRegistrationNumber}</div>}
          </div>
          <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-1 text-sm">
            <dt className="text-right text-slate-500">Invoice number</dt><dd className="font-semibold">{inv.number}</dd>
            <dt className="text-right text-slate-500">Issue date</dt><dd className="font-semibold">{formatDateLong(toISODate(inv.issueDate))}</dd>
            <dt className="text-right text-slate-500">Due date</dt><dd className="font-semibold">{formatDateLong(toISODate(inv.dueDate))}</dd>
            {inv.periodStart && inv.periodEnd && (<><dt className="text-right text-slate-500">Service period</dt><dd className="font-semibold">{formatDateLong(toISODate(inv.periodStart))} – {formatDateLong(toISODate(inv.periodEnd))}</dd></>)}
          </dl>
        </div>

        <div className="mt-6">
          <div className="text-sm font-medium text-slate-500">Bill to</div>
          <div className="font-semibold">{inv.client.name}</div>
          {inv.client.address && <div className="whitespace-pre-line text-sm text-slate-500">{inv.client.address}</div>}
        </div>
        {inv.subject && <h2 className="mt-5 font-bold">{inv.subject}</h2>}

        <table className="mt-5 w-full text-sm">
          <thead className="bg-slate-50 text-left text-sm text-slate-500">
            <tr><th className="px-3 py-2">Description</th><th className="px-3 py-2 text-right">Qty</th><th className="px-3 py-2 text-right">Unit price</th><th className="px-3 py-2 text-right">Amount</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {inv.lineItems.map((l) => (
              <tr key={l.id} className="align-top">
                <td className="whitespace-pre-line px-3 py-2">
                  {l.description}
                  {(l._count.timeEntries > 0 || l._count.expenses > 0) && (
                    <div className="text-xs text-slate-400">
                      {l._count.timeEntries > 0 && `${l._count.timeEntries} time entr${l._count.timeEntries === 1 ? "y" : "ies"}`}
                      {l._count.expenses > 0 && `${l._count.expenses} expense${l._count.expenses === 1 ? "" : "s"}`}
                    </div>
                  )}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{Number(l.quantity)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{cur(l.unitPrice)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{cur(l.amount)}</td>
              </tr>
            ))}
            {inv.lineItems.length === 0 && <tr><td colSpan={4} className="px-3 py-6 text-center text-slate-500">No lines yet. <Link className="text-brand-700 hover:underline" href={`/invoices/${inv.id}/edit`}>Add some</Link></td></tr>}
          </tbody>
        </table>

        <dl className="ml-auto mt-5 grid max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm">
          <dt className="text-slate-500">Subtotal</dt><dd className="text-right tabular-nums">{cur(inv.subtotal)}</dd>
          {Number(inv.discountAmount) > 0 && <><dt className="text-slate-500">Discount ({pct(inv.discountPercent)})</dt><dd className="text-right tabular-nums">-{cur(inv.discountAmount)}</dd></>}
          {inv.taxName && Number(inv.taxPercent) > 0 && <><dt className="text-slate-500">{inv.taxName} ({pct(inv.taxPercent)})</dt><dd className="text-right tabular-nums">{cur(inv.taxAmount)}</dd></>}
          {inv.tax2Name && Number(inv.tax2Percent) > 0 && <><dt className="text-slate-500">{inv.tax2Name} ({pct(inv.tax2Percent)})</dt><dd className="text-right tabular-nums">{cur(inv.tax2Amount)}</dd></>}
          <dt className="border-t border-slate-200 pt-1 font-bold">Total ({inv.currency})</dt><dd className="border-t border-slate-200 pt-1 text-right font-bold tabular-nums">{cur(inv.total)}</dd>
          {inv.paid > 0 && <><dt className="text-slate-500">Payments received</dt><dd className="text-right tabular-nums">-{cur(inv.paid)}</dd></>}
          <dt className="font-bold">Amount due</dt><dd className="text-right font-bold tabular-nums">{cur(inv.status === "CLOSED" ? 0 : inv.balance)}</dd>
        </dl>

        {inv.notes && <div className="mt-6 whitespace-pre-line border-t border-slate-100 pt-4 text-sm text-slate-600">{inv.notes}</div>}
      </article>

      <Payments
        invoiceId={inv.id}
        status={inv.status}
        currency={inv.currency}
        payments={inv.payments.map((p) => ({ id: p.id, amount: Number(p.amount), date: toISODate(p.paidDate), notes: p.notes }))}
      />

      <p className="mt-4 text-xs text-slate-500">
        Created {inv.createdAt.toLocaleDateString("en-CA")}{inv.createdBy && ` by ${inv.createdBy.firstName} ${inv.createdBy.lastName}`}
        {inv.sentAt && ` · marked sent ${inv.sentAt.toLocaleDateString("en-CA")}`}
      </p>
    </div>
  );
}
