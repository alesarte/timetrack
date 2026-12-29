import { Fragment } from "react";
import { notFound } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import logo from "@/assets/brand/aurora on light.png";
import { requireRole } from "@/lib/authz";
import { getInvoice } from "@/lib/data/invoices";
import { getSettings } from "@/lib/data/settings";
import { displayStatus } from "@/lib/invoice-math";
import { todayIn, toISODate, formatDate, formatMoment } from "@/lib/time";
import { PageHeader, Badge, money } from "@/components/ui";
import { db } from "@/lib/db";
import { invoiceMessages, knownAddresses } from "@/lib/data/invoice-send";
import { labelsFrom } from "@/lib/invoice-text";
import { invoiceBreakdown } from "@/lib/data/breakdown";
import { BreakdownTable } from "./breakdown";
import { InvoiceActions, Payments, RetryQuickBooks } from "./client";

export const metadata = { title: "Invoice" };

const EVENTS: Record<string, string> = { create: "Created the invoice", update: "Edited the invoice", send: "Marked the invoice as sent", unsend: "Returned the invoice to draft", close: "Wrote off the balance", reopen: "Reopened the invoice" };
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
  const L = labelsFrom(s.invoiceLabels), date = (d: Date) => formatDate(toISODate(d));
  const projects = [...new Map(inv.lineItems.flatMap((l) => (l.project ? [[l.project.id, l.project.name] as const] : []))).entries()];
  const log = await db.auditLog.findMany({ where: { entityType: "Invoice", entityId: id, action: { in: Object.keys(EVENTS) } }, orderBy: { id: "desc" }, take: 60, include: { actor: { select: { firstName: true, lastName: true } } } });
  const who = (u: { firstName: string; lastName: string } | null) => (u ? `${u.firstName} ${u.lastName}` : "Timetrack");
  const history = [
    ...log.map((e) => ({ at: e.createdAt, who: who(e.actor), what: EVENTS[e.action] })),
    ...inv.messages.map((m) => ({ at: m.createdAt, who: who(m.sentBy), what: `${m.kind === "invoice" ? "Emailed the invoice" : m.kind === "reminder" ? "Emailed a reminder" : "Emailed a thank-you"} to ${[...m.to, ...m.cc, ...m.bcc].join(", ")}` })),
    ...(log.some((e) => e.action === "create") ? [] : [{ at: inv.createdAt, who: who(inv.createdBy), what: inv.harvestId ? "Imported from Harvest" : "Created the invoice" }]),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  const parts = await invoiceBreakdown(inv);
  const linked = inv._count.timeEntries + inv._count.expenses;

  const events = [...history, ...(inv.quickbooksId && inv.quickbooksAt ? [{ at: inv.quickbooksAt, who: null, what: "Copied to QuickBooks" }] : [])].sort((a, b) => b.at.getTime() - a.at.getTime());

  return (
    <div className="max-w-4xl">
      <PageHeader
        title={`Invoice ${inv.number}`}
        back={{ href: "/invoices", label: "Invoices" }}
        actions={<Badge tone={st.tone}>{st.label}</Badge>}
      />
      {inv.quickbooksProblem && <p role="alert" className="mb-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">QuickBooks: {inv.quickbooksProblem} <RetryQuickBooks id={inv.id} /></p>}
      {inv.payments.map((p) => p.quickbooksProblem && <p key={p.id} role="alert" className="mb-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">QuickBooks, payment of {cur(p.amount)}: {p.quickbooksProblem}</p>)}
      <InvoiceActions id={inv.id} status={inv.status} paid={inv.payments.length > 0} balance={inv.balance} currency={inv.currency} today={today} linked={linked}
        messages={await invoiceMessages(inv)} people={await knownAddresses(inv.clientId)} from={s.mailFrom} breakdown={Boolean(parts)} />
      {projects.length > 0 && <p className="mb-4 text-sm text-slate-600">Linked to {projects.map(([id, name], i) => <Fragment key={id}>{i > 0 && ", "}<Link href={`/projects/${id}`} className="font-medium text-brand-700 hover:underline">{name}</Link></Fragment>)}</p>}

      <article className="paper card overflow-x-auto p-4 text-slate-800 sm:p-8">
        <div className="flex flex-wrap justify-between gap-6">
          <div>
            <Image src={logo} alt="Aurora" unoptimized className="mb-3 h-14 w-auto" />
            <div className="font-semibold">{s.companyName}</div>
            {s.companyAddress && <div className="whitespace-pre-line text-sm text-slate-500">{s.companyAddress}</div>}
            {s.taxRegistrationNumber && <div className="text-sm text-slate-500">{L.taxNumber}: {s.taxRegistrationNumber}</div>}
          </div>
          <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-1 text-sm">
            <dt className="text-right text-slate-500">{L.number}</dt><dd className="font-semibold">{inv.number}</dd>
            {inv.poNumber && <><dt className="text-right text-slate-500">{L.po}</dt><dd className="font-semibold">{inv.poNumber}</dd></>}
            <dt className="text-right text-slate-500">{L.issued}</dt><dd className="font-semibold">{date(inv.issueDate)}</dd>
            <dt className="text-right text-slate-500">{L.due}</dt><dd className="font-semibold">{date(inv.dueDate)}</dd>
            {inv.periodStart && inv.periodEnd && (<><dt className="text-right text-slate-500">{L.period}</dt><dd className="font-semibold">{date(inv.periodStart)} – {date(inv.periodEnd)}</dd></>)}
          </dl>
        </div>

        <div className="mt-6">
          <div className="text-sm font-medium text-slate-500">{L.to}</div>
          <div className="font-semibold">{inv.client.name}</div>
          {inv.client.address && <div className="whitespace-pre-line text-sm text-slate-500">{inv.client.address}</div>}
        </div>
        {inv.subject && <h2 className="mt-5 font-bold">{inv.subject}</h2>}

        <table className="mt-5 w-full text-sm">
          <thead className="bg-slate-50 text-left text-sm text-slate-500">
            <tr><th className="px-3 py-2">{L.description}</th><th className="px-3 py-2 text-right">{L.quantity}</th><th className="px-3 py-2 text-right">{L.price}</th><th className="px-3 py-2 text-right">{L.amount}</th></tr>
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
          {inv.hours !== null && <><dt className="text-slate-500">{L.hours}</dt><dd className="text-right tabular-nums">{inv.hours.toFixed(2)}</dd></>}
          <dt className="text-slate-500">{L.subtotal}</dt><dd className="text-right tabular-nums">{cur(inv.subtotal)}</dd>
          {Number(inv.discountAmount) > 0 && <><dt className="text-slate-500">{L.discount} ({pct(inv.discountPercent)})</dt><dd className="text-right tabular-nums">-{cur(inv.discountAmount)}</dd></>}
          {inv.taxName && Number(inv.taxPercent) > 0 && <><dt className="text-slate-500">{inv.taxName} ({pct(inv.taxPercent)})</dt><dd className="text-right tabular-nums">{cur(inv.taxAmount)}</dd></>}
          {inv.tax2Name && Number(inv.tax2Percent) > 0 && <><dt className="text-slate-500">{inv.tax2Name} ({pct(inv.tax2Percent)})</dt><dd className="text-right tabular-nums">{cur(inv.tax2Amount)}</dd></>}
          <dt className="border-t border-slate-200 pt-1 font-bold">{L.total} ({inv.currency})</dt><dd className="border-t border-slate-200 pt-1 text-right font-bold tabular-nums">{cur(inv.total)}</dd>
          {inv.paid > 0 && <><dt className="text-slate-500">{L.payments}</dt><dd className="text-right tabular-nums">-{cur(inv.paid)}</dd></>}
          <dt className="font-bold">{L.owing}</dt><dd className="text-right font-bold tabular-nums">{cur(inv.status === "CLOSED" ? 0 : inv.balance)}</dd>
        </dl>

        {inv.notes && <div className="mt-6 whitespace-pre-line border-t border-slate-100 pt-4 text-sm text-slate-600">{inv.notes}</div>}
      </article>

      {parts && <BreakdownTable id={inv.id} b={parts} currency={inv.currency} />}

      <Payments
        invoiceId={inv.id}
        status={inv.status}
        currency={inv.currency}
        payments={inv.payments.map((p) => ({ id: p.id, amount: Number(p.amount), date: toISODate(p.paidDate), notes: p.notes }))}
      />

      <section className="card mt-5">
        <h2 className="border-b border-slate-100 px-5 py-3 font-bold">Invoice history</h2>
        <ul className="divide-y divide-slate-100 text-sm">
          {events.map((h, i) => <li key={i} className="flex flex-wrap gap-x-4 px-5 py-2.5"><span className="w-48 text-slate-500">{formatMoment(h.at, user.timezone)}</span><span>{h.who && <><span className="font-medium">{h.who}</span>: </>}{h.what}</span></li>)}
        </ul>
      </section>
    </div>
  );
}
