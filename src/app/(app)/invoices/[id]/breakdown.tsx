import { money } from "@/components/ui";
import type { Breakdown } from "@/lib/breakdown";

/** What each project cost on this invoice. It isn't printed on the invoice itself. */
export function BreakdownTable({ id, b, currency }: { id: string; b: Breakdown; currency: string }) {
  const n = "px-3 py-2 text-right tabular-nums", cur = (x: number) => money(x, currency), extra = (["expenses", "other"] as const).filter((x) => b.totals[x] !== 0);
  return (
    <section className="card mt-5 overflow-x-auto">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3">
        <h2 className="font-bold">Cost breakdown by project</h2>
        <a href={`/api/invoices/${id}/breakdown`} className="btn-secondary ml-auto">Download Excel</a>
        <p className="w-full text-sm text-slate-600">Before tax. {b.sharedBy ? `General work is shared across projects by ${b.sharedBy === "value" ? "consulting value" : "their hours"}.` : "This isn't printed on the invoice."}</p>
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-slate-500"><tr><th className="px-5 py-2">Code</th><th className="px-3 py-2">Project</th><th className={n}>Hours</th><th className={n}>Labour</th>{extra.map((x) => <th key={x} className={n}>{x === "expenses" ? "Expenses" : "Other charges"}</th>)}<th className={`${n} pr-5`}>Total</th></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {b.rows.map((r) => <tr key={r.id}><td className="whitespace-nowrap px-5 py-2 text-slate-600">{r.code}</td><td className="px-3 py-2">{r.name}</td><td className={n}>{r.totalHours.toFixed(2)}</td><td className={n}>{cur(r.labour)}</td>{extra.map((x) => <td key={x} className={n}>{cur(r[x])}</td>)}<td className={`${n} pr-5`}>{cur(r.total)}</td></tr>)}
        </tbody>
        <tfoot className="border-t border-slate-200 font-semibold"><tr><td className="px-5 py-2" /><td className="px-3 py-2">Total</td><td className={n}>{b.totals.totalHours.toFixed(2)}</td><td className={n}>{cur(b.totals.labour)}</td>{extra.map((x) => <td key={x} className={n}>{cur(b.totals[x])}</td>)}<td className={`${n} pr-5`}>{cur(b.totals.total)}</td></tr></tfoot>
      </table>
    </section>
  );
}
