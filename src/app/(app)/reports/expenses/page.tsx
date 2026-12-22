import Link from "next/link";
import { reportContext, qs, type SP } from "@/lib/data/report-context";
import { expenseEntries } from "@/lib/data/reports";
import { toISODate } from "@/lib/time";
import { money, Empty } from "@/components/ui";
import { ReportShell, SummaryBar } from "../shell";

export const metadata = { title: "Expense report" };

export default async function ExpenseReport({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await reportContext(sp);
  const rows = await expenseEntries(ctx.user, ctx.filters, 5000);
  const cur = (n: number) => money(n, ctx.currency);
  const sum = (xs: typeof rows) => xs.reduce((s, e) => s + Number(e.totalCost), 0);
  const billable = rows.filter((e) => e.isBillable);
  const reimbursable = rows.filter((e) => e.isReimbursable);
  const owed = new Map<string, number>();
  for (const e of reimbursable) { const n = `${e.user.firstName} ${e.user.lastName}`; owed.set(n, (owed.get(n) ?? 0) + Number(e.totalCost)); }
  const byCat = new Map<string, number>();
  for (const e of rows) byCat.set(e.category.name, (byCat.get(e.category.name) ?? 0) + Number(e.totalCost));
  const link = (k: string, v: string, label: string) => <Link className="hover:underline" href={"/reports/expenses" + qs(sp, { [k]: v })}>{label}</Link>;

  return (
    <ReportShell active="/reports/expenses" sp={sp} isAdmin={ctx.user.role === "ADMIN"} range={ctx.range} labels={ctx.labels} exportKind="expenses">
      <SummaryBar items={[
        ["Total expenses", cur(sum(rows)), `${rows.length} item${rows.length === 1 ? "" : "s"}`],
        ["Billable", cur(sum(billable)), `${cur(sum(billable.filter((e) => !e.invoiceId)))} not yet invoiced`],
        ["Non-billable", cur(sum(rows) - sum(billable))],
        ["To reimburse", cur(sum(reimbursable)), "paid personally by staff"],
        ["Missing receipts", String(rows.filter((e) => !e.receiptBlobPath).length), "items with no receipt attached"],
      ]} />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <Link href={"/reports/expenses" + qs(sp, { reimburse: sp.reimburse === "1" ? null : "1" })} className="btn-secondary">{sp.reimburse === "1" ? "Show all expenses" : "Show only expenses to reimburse"}</Link>
        {[...owed.entries()].sort().map(([n, v]) => <span key={n} className="rounded-lg bg-live px-3 py-2 text-live-ink">To reimburse {n}: <b>{cur(v)}</b></span>)}
      </div>
      {byCat.size > 0 && (
        <div className="mb-4 flex flex-wrap gap-2 text-sm">
          {[...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([c, v]) => <span key={c} className="rounded-md bg-surface px-3 py-1.5 shadow-sm ring-1 ring-slate-200">{c}: <b>{cur(v)}</b></span>)}
        </div>
      )}
      {rows.length === 0 ? <Empty>No expenses in this range.</Empty> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-500">
              <tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Client / Project</th><th className="px-3 py-2">Category</th><th className="px-3 py-2">Notes</th><th className="px-3 py-2">Person</th><th className="px-3 py-2">Receipt</th><th className="px-3 py-2 text-right">Amount</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-500">{toISODate(e.spentDate)}</td>
                  <td className="px-3 py-2">{link("client", e.project.clientId, e.project.client.name)} / {link("project", e.projectId, e.project.name)}</td>
                  <td className="px-3 py-2">{e.category.name}{e.units && ` (${Number(e.units)} ${e.category.unitName ?? ""})`}</td>
                  <td className="max-w-xs px-3 py-2 text-slate-600">{e.notes}</td>
                  <td className="whitespace-nowrap px-3 py-2">{link("person", e.userId, `${e.user.firstName} ${e.user.lastName}`)}</td>
                  <td className="px-3 py-2">{e.receiptBlobPath ? <a className="text-brand-700 hover:underline" href={`/api/receipts/${e.id}`} target="_blank" rel="noopener">View</a> : <span className="text-amber-600">Missing</span>}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{cur(Number(e.totalCost))}{!e.isBillable && <span className="ml-1 text-xs text-slate-400">NB</span>}{e.isReimbursable && <span className="ml-1 text-xs font-medium text-amber-800">Reimburse</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ReportShell>
  );
}
