import Link from "next/link";
import { requireOwner } from "@/lib/authz";
import { actuals, loadPlans } from "@/lib/data/costs";
import { getSettings, hoursFormat } from "@/lib/data/settings";
import { formatHours } from "@/lib/time";
import { Empty, money, Switch } from "@/components/ui";
import { costRange, NoPlan, num, pct, RangeForm, tone, type CostSearch } from "../range";

export const metadata = { title: "Project costs" };

export default async function ProjectCostsPage({ searchParams }: { searchParams: Promise<CostSearch> }) {
  await requireOwner();
  const sp = await searchParams, range = await costRange(sp), basis = sp.basis === "actual" ? "actual" : "planned";
  const [{ plans, unreadable }, settings] = await Promise.all([loadPlans(), getSettings()]);
  if (!plans.length) return <NoPlan unreadable={unreadable} />;
  const { projects, missing } = await actuals(range.from, range.to, basis);
  const h = (n: number) => formatHours(n, hoursFormat(settings)), $ = (n: number) => money(n, settings.currency);
  const profit = (p: { revenue: number; labour: number; expenses: number }) => p.revenue - p.labour - p.expenses;
  const sum = (xs: typeof projects) => xs.reduce((a, p) => ({ billable: a.billable + p.billable, revenue: a.revenue + p.revenue, labour: a.labour + p.labour, expenses: a.expenses + p.expenses, missing: a.missing || p.missing }), { billable: 0, revenue: 0, labour: 0, expenses: 0, missing: false });
  const clients = [...Map.groupBy(projects, (p) => p.clientId).values()].map((ps) => ({ name: ps[0].client, id: ps[0].clientId, t: sum(ps), ps: ps.sort((a, b) => profit(b) - profit(a)) })).sort((a, b) => profit(b.t) - profit(a.t));
  const link = (b: string) => `/costs/projects?${new URLSearchParams({ ...(sp.range ? { range: sp.range } : {}), ...(sp.from ? { from: sp.from } : {}), ...(sp.to ? { to: sp.to } : {}), basis: b })}`;
  const cells = (t: ReturnType<typeof sum>) => { const g = profit(t); return <><td className={num}>{h(t.billable)}</td><td className={num}>{$(t.revenue)}</td><td className={num}>{$(t.labour)}{t.missing && <span title="Some of this time has no cost set">*</span>}</td><td className={num}>{$(t.expenses)}</td><td className={`${num} ${tone(g)}`}>{$(g)}</td><td className={`${num} font-semibold ${tone(g)}`}>{t.revenue > 0 ? pct(g / t.revenue) : "–"}</td></>; };
  return (
    <div>
      <RangeForm range={range} keep={{ basis: sp.basis }} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Switch label="Cost of time" items={[{ href: link("planned"), label: "Cost at plan", on: basis === "planned" }, { href: link("actual"), label: "Cost at actual utilization", on: basis === "actual" }]} />
        <span className="text-sm text-slate-600">{basis === "planned" ? "Each billable hour costs what it should at the person's target." : "Each billable hour costs what it did in this period, so a quiet stretch makes every project dearer."}</span>
      </div>
      {missing.length > 0 && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">* No cost is set for {missing.join(", ")}, so their time counts as free here. <Link href="/costs/setup" className="font-semibold underline">Add it in setup</Link></p>}
      {clients.length === 0 ? <Empty>No billable time in this period.</Empty> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="table-head text-slate-500"><tr><th className="px-3 py-2 text-left">Client and project</th>{["Billable hours", "Earned", "Cost of time", "Unbilled expenses", "Profit", "Margin"].map((x) => <th key={x} className="px-3 py-2 text-right">{x}</th>)}</tr></thead>
            {clients.map((c) => (
              <tbody key={c.id} className="divide-y divide-slate-100 border-t border-slate-200">
                <tr className="bg-slate-50/60 font-semibold"><td className="px-3 py-2">{c.name}</td>{cells(c.t)}</tr>
                {c.ps.map((p) => <tr key={p.id}><td className="py-2 pl-7 pr-3"><Link href={`/projects/${p.id}`} className="hover:underline">{p.name}</Link>{p.fixed && <span className="ml-1.5 text-xs text-slate-500">fixed fee</span>}</td>{cells(p)}</tr>)}
              </tbody>
            ))}
            <tfoot className="border-t-2 border-slate-200 font-bold"><tr><td className="px-3 py-2">Total</td>{cells(sum(projects))}</tr></tfoot>
          </table>
        </div>
      )}
      <p className="mt-4 max-w-3xl text-sm text-slate-600">An approximation. Unbilled hours aren&apos;t charged to a project, because every billable hour&apos;s cost already carries its share of them. Disbursements are left out.</p>
    </div>
  );
}
