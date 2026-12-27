import Link from "next/link";
import { reportContext, qs, type SP } from "@/lib/data/report-context";
import { timeSummary, GROUPS, type GroupBy } from "@/lib/data/reports";
import { money, Empty } from "@/components/ui";
import { ReportShell, SummaryBar } from "./shell";

export const metadata = { title: "Time report" };

// Clicking a row filters by it and shows the next level down.
const DRILL: Record<GroupBy, { param: string; next: GroupBy }> = {
  client: { param: "client", next: "project" },
  project: { param: "project", next: "task" },
  task: { param: "task", next: "person" },
  person: { param: "person", next: "project" },
};

export default async function TimeReport({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await reportContext(sp);
  const group = (GROUPS.map((g) => g[0]).includes(sp.group as GroupBy) ? sp.group : "client") as GroupBy;
  const rows = await timeSummary(ctx.user, group, ctx.filters);
  const isAdmin = ctx.user.role === "ADMIN";
  const cur = (n: number) => money(n, ctx.currency);
  const t = rows.reduce((a, r) => ({ h: a.h + r.hours, bh: a.bh + r.billableHours, ba: a.ba + r.billableAmount, u: a.u + r.uninvoicedAmount, c: a.c + r.cost }), { h: 0, bh: 0, ba: 0, u: 0, c: 0 });

  return (
    <ReportShell active="/reports" sp={sp} isAdmin={isAdmin} range={ctx.range} labels={ctx.labels} exportKind="time" showUpcomingFilter>
      <SummaryBar items={[
        ["Total hours", ctx.fmtH(t.h), `${ctx.fmtH(t.h - t.bh)} non-billable`],
        ["Billable hours", ctx.fmtH(t.bh), t.h ? `${Math.round((t.bh / t.h) * 100)}% of total` : undefined],
        ["Billable amount", cur(t.ba), `${cur(t.u)} uninvoiced`],
        isAdmin ? ["Internal cost", cur(t.c), t.ba ? `${Math.round(((t.ba - t.c) / t.ba) * 100)}% margin after all time costs` : undefined] : ["Rows", String(rows.length)],
      ]} />
      <div className="mb-3 flex gap-1">
        {GROUPS.map(([g, label]) => (
          <Link key={g} href={"/reports" + qs(sp, { group: g })}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${g === group ? "bg-tarn text-white" : "text-slate-600 hover:bg-slate-200"}`}>{label}</Link>
        ))}
      </div>
      {rows.length === 0 ? <Empty>No time in this range.</Empty> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Name</th>
                <th className="px-4 py-2.5 text-right">Hours</th>
                <th className="w-32 px-4 py-2.5"></th>
                <th className="px-4 py-2.5 text-right">Billable hours</th>
                <th className="px-4 py-2.5 text-right">Billable amount</th>
                <th className="px-4 py-2.5 text-right">Uninvoiced</th>
                {isAdmin && <th className="px-4 py-2.5 text-right">Cost</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.key} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5">
                    <Link className="font-semibold text-brand-700 hover:underline" href={"/reports" + qs(sp, { [DRILL[group].param]: r.key, group: DRILL[group].next })}>{r.label}</Link>
                    {r.sub && <span className="ml-2 text-slate-500">{r.sub}</span>}
                  </td>
                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{ctx.fmtH(r.hours)}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex h-2 overflow-hidden rounded-full bg-slate-200" title={`${Math.round((r.billableHours / (r.hours || 1)) * 100)}% billable`}>
                      <div className="bg-bar" style={{ width: `${(r.billableHours / (t.h || 1)) * 100}%` }} />
                      <div className="bg-bar-soft" style={{ width: `${((r.hours - r.billableHours) / (t.h || 1)) * 100}%` }} />
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{ctx.fmtH(r.billableHours)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{cur(r.billableAmount)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{cur(r.uninvoicedAmount)}</td>
                  {isAdmin && <td className="px-4 py-2.5 text-right tabular-nums">{cur(r.cost)}</td>}
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-bold">
              <tr>
                <td className="px-4 py-2.5">Total</td><td className="px-4 py-2.5 text-right tabular-nums">{ctx.fmtH(t.h)}</td><td />
                <td className="px-4 py-2.5 text-right tabular-nums">{ctx.fmtH(t.bh)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{cur(t.ba)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{cur(t.u)}</td>
                {isAdmin && <td className="px-4 py-2.5 text-right tabular-nums">{cur(t.c)}</td>}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">Bars show each row&apos;s share of all hours: the stronger colour is billable, the lighter is non-billable. Click a name to drill in.</p>
    </ReportShell>
  );
}
