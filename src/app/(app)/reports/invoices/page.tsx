import Link from "next/link";
import { requireReader } from "@/lib/authz";
import { reportContext, type SP } from "@/lib/data/report-context";
import { invoiceReport } from "@/lib/data/reports";
import { formatDate, todayIn } from "@/lib/time";
import { Badge, Empty, money } from "@/components/ui";
import { ReportShell, SummaryBar } from "../shell";

export const metadata = { title: "Invoice report" };

export default async function InvoiceReport({ searchParams }: { searchParams: Promise<SP> }) {
  await requireReader(true);
  const sp = await searchParams, ctx = await reportContext(sp), rows = await invoiceReport(ctx.filters), today = todayIn(ctx.user.timezone);
  const home = rows.filter((r) => r.currency === ctx.currency), sum = (k: "net" | "tax" | "total" | "paid" | "owing") => money(home.reduce((s, r) => s + Math.round(r[k] * 100), 0) / 100, ctx.currency);
  const num = "whitespace-nowrap px-3 py-2 text-right tabular-nums";
  return (
    <ReportShell active="/reports/invoices" sp={sp} isAdmin range={ctx.range} labels={ctx.labels} exportKind="invoices" showBillableFilter={false} showApprovedFilter={false}>
      <SummaryBar items={[["Before tax", sum("net"), `${rows.length} invoice${rows.length === 1 ? "" : "s"}`], ["Tax", sum("tax")], ["Total", sum("total")], ["Paid", sum("paid")], ["Still owing", sum("owing")]]} />
      {home.length < rows.length && <p className="mb-3 text-sm text-slate-600">Totals cover {ctx.currency} invoices only.</p>}
      {rows.length === 0 ? <Empty>No invoices were issued in this range.</Empty> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="table-head text-left text-slate-500"><tr><th className="px-3 py-2">Invoice</th><th className="px-3 py-2">Client</th><th className="px-3 py-2">Issued</th><th className="px-3 py-2">Due</th><th className="px-3 py-2">Status</th>{["Before tax", "Tax", "Total", "Paid", "Still owing"].map((h) => <th key={h} className="px-3 py-2 text-right">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const late = r.status === "open" && r.due < today;
                return (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap px-3 py-2 font-medium">{ctx.user.accountant ? r.number : <Link href={`/invoices/${r.id}`} className="text-brand-700 hover:underline">{r.number}</Link>}</td>
                    <td className="px-3 py-2">{r.client}</td><td className="whitespace-nowrap px-3 py-2">{formatDate(r.issued)}</td><td className="whitespace-nowrap px-3 py-2">{formatDate(r.due)}</td>
                    <td className="whitespace-nowrap px-3 py-2"><Badge tone={r.status === "paid" ? "green" : late ? "red" : r.status === "open" ? "brand" : "slate"}>{late ? "overdue" : r.status}</Badge></td>
                    <td className={num}>{money(r.net, r.currency)}</td><td className={num}>{money(r.tax, r.currency)}</td><td className={`${num} font-semibold`}>{money(r.total, r.currency)}</td><td className={num}>{money(r.paid, r.currency)}</td><td className={num}>{money(r.owing, r.currency)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">Sent invoices by issue date. Drafts are left out.</p>
    </ReportShell>
  );
}
