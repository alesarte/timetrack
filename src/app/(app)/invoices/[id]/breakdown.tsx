import { money } from "@/components/ui";
import type { Breakdown } from "@/lib/breakdown";

/** What each project and task cost on this invoice. It isn't printed on the invoice itself. */
export function BreakdownTable({ id, b, currency }: { id: string; b: Breakdown; currency: string }) {
  const n = "px-3 py-2 text-right tabular-nums", cur = (x: number) => money(x, currency), spent = b.totals.expenses !== 0;
  return (
    <section className="card mt-5 overflow-x-auto">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3">
        <h2 className="font-bold">Breakdown by project and task</h2>
        <a href={`/api/invoices/${id}/breakdown`} className="btn-secondary ml-auto">Download Excel</a>
        <p className="w-full text-sm text-slate-600">Before tax. This isn&apos;t printed on the invoice.</p>
      </div>
      <table className="w-full text-sm">
        <thead className="table-head text-left text-slate-500"><tr><th className="px-5 py-2">Project</th><th className="px-3 py-2">Task</th><th className={n}>Hours</th><th className={n}>Labour</th>{spent && <th className={n}>Expenses</th>}<th className={`${n} pr-5`}>Total</th></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {b.rows.map((r, i) => <tr key={i}><td className="px-5 py-2">{(i === 0 || b.rows[i - 1].project !== r.project || b.rows[i - 1].code !== r.code) && <>{r.project}{r.code && <span className="ml-2 text-xs text-slate-500">{r.code}</span>}</>}</td><td className="px-3 py-2">{r.task ?? (r.expenses ? "Expenses" : "No task")}</td><td className={n}>{r.totalHours.toFixed(2)}</td><td className={n}>{cur(r.labour)}</td>{spent && <td className={n}>{cur(r.expenses)}</td>}<td className={`${n} pr-5`}>{cur(r.total)}</td></tr>)}
          {b.other !== 0 && <tr><td className="px-5 py-2" colSpan={spent ? 5 : 4}>Other charges and discounts</td><td className={`${n} pr-5`}>{cur(b.other)}</td></tr>}
        </tbody>
        <tfoot className="border-t border-slate-200 font-semibold"><tr><td className="px-5 py-2" colSpan={2}>Total</td><td className={n}>{b.totals.totalHours.toFixed(2)}</td><td className={n}>{cur(b.totals.labour)}</td>{spent && <td className={n}>{cur(b.totals.expenses)}</td>}<td className={`${n} pr-5`}>{cur(b.totals.total)}</td></tr></tfoot>
      </table>
    </section>
  );
}
