import { notFound } from "next/navigation";
import Link from "next/link";
import { reportContext, qs, type SP } from "@/lib/data/report-context";
import { uninvoiced } from "@/lib/data/reports";
import { money, Empty } from "@/components/ui";
import { ReportShell, SummaryBar } from "../shell";

export const metadata = { title: "Uninvoiced report" };

export default async function UninvoicedReport({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await reportContext({ range: "all", ...sp });
  if (ctx.user.role !== "ADMIN") notFound();
  const rows = await uninvoiced(ctx.filters);
  const byClient = new Map<string, typeof rows>();
  for (const r of rows) byClient.set(r.clientId, [...(byClient.get(r.clientId) ?? []), r]);
  const tot = rows.reduce((a, r) => ({ h: a.h + r.hours, a: a.a + r.amount, x: a.x + r.expenses, f: a.f + r.fee }), { h: 0, a: 0, x: 0, f: 0 });
  const cur = (n: number, c = ctx.currency) => money(n, c);

  return (
    <ReportShell active="/reports/uninvoiced" sp={sp} isAdmin range={ctx.range} labels={ctx.labels} exportKind="uninvoiced" showBillableFilter={false}>
      <SummaryBar items={[
        ["Uninvoiced hours", ctx.fmtH(tot.h)],
        ["Uninvoiced time", cur(tot.a)],
        ["Uninvoiced expenses", cur(tot.x)],
        ["Fixed fees left to bill", cur(tot.f)],
        ["Total to invoice", cur(tot.a + tot.x + tot.f), `${byClient.size} client${byClient.size === 1 ? "" : "s"}`],
      ]} />
      {rows.length === 0 ? <Empty>Everything billable in this range has been invoiced.</Empty> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="table-head text-left text-slate-500">
              <tr><th className="px-4 py-2.5">Client / Project</th><th className="px-4 py-2.5 text-right">Hours</th><th className="px-4 py-2.5 text-right">Time amount</th><th className="px-4 py-2.5 text-right">Expenses</th><th className="px-4 py-2.5 text-right">Fixed fee left</th><th className="px-4 py-2.5 text-right">Total</th><th className="px-4 py-2.5" /></tr>
            </thead>
            {[...byClient.values()].map((ps) => {
              const c = ps.reduce((a, r) => ({ h: a.h + r.hours, a: a.a + r.amount, x: a.x + r.expenses, f: a.f + r.fee }), { h: 0, a: 0, x: 0, f: 0 });
              return (
                <tbody key={ps[0].clientId} className="divide-y divide-slate-100 border-t border-slate-200">
                  <tr className="bg-slate-50/60 font-semibold">
                    <td className="px-4 py-2.5"><Link className="text-brand-700 hover:underline" href={"/reports/uninvoiced" + qs(sp, { client: ps[0].clientId })}>{ps[0].client}</Link></td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{ctx.fmtH(c.h)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{cur(c.a, ps[0].currency)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{cur(c.x, ps[0].currency)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{cur(c.f, ps[0].currency)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{cur(c.a + c.x + c.f, ps[0].currency)}</td>
                    <td className="px-4 py-2.5 text-right">{!ctx.user.accountant && <Link href={`/invoices/new?client=${ps[0].clientId}`} className="font-medium text-brand-700 hover:underline">Create invoice</Link>}</td>
                  </tr>
                  {ps.map((r) => (
                    <tr key={r.projectId}>
                      <td className="py-2 pl-8 pr-4">{ctx.user.accountant ? r.project : <Link className="hover:underline" href={`/projects/${r.projectId}`}>{r.project}</Link>}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{r.fixed ? "–" : ctx.fmtH(r.hours)}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{r.fixed ? "–" : cur(r.amount, r.currency)}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{cur(r.expenses, r.currency)}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{r.fixed ? cur(r.fee, r.currency) : "–"}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{cur(r.amount + r.expenses + r.fee, r.currency)}</td>
                      <td />
                    </tr>
                  ))}
                </tbody>
              );
            })}
          </table>
        </div>
      )}
    </ReportShell>
  );
}
