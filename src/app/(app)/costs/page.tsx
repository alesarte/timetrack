import Link from "next/link";
import { requireOwner } from "@/lib/authz";
import { actuals, loadPlans } from "@/lib/data/costs";
import { getSettings, hoursFormat } from "@/lib/data/settings";
import { planParts, planYear, teamOnly } from "@/lib/costs";
import { addDays, formatHours } from "@/lib/time";
import { money } from "@/components/ui";
import { PersonPicker } from "./person-picker";
import { costRange, NoPlan, num, pct, RangeForm, rangeQuery, tone, type CostSearch } from "./range";

export const metadata = { title: "Costs" };

export default async function CostsPage({ searchParams }: { searchParams: Promise<CostSearch> }) {
  await requireOwner();
  const range = await costRange(await searchParams), [{ plans, unreadable }, settings] = await Promise.all([loadPlans(), getSettings()]);
  if (!plans.length) return <NoPlan unreadable={unreadable} />;
  const { people } = await actuals(range.from, range.to, "actual");
  const { firm } = planYear(teamOnly(planParts(plans, range.from, range.to, (d) => addDays(d, -1)).at(-1)!.plan.plan));
  const h = (n: number) => formatHours(n, hoursFormat(settings)), $ = (n: number) => money(n, settings.currency);
  const query = rangeQuery(range), t = people.reduce((a, p) => ({ cost: a.cost + p.cost, avail: a.avail + p.available, bill: a.bill + p.billable, rev: a.rev + p.revenue }), { cost: 0, avail: 0, bill: 0, rev: 0 });
  const of = (a: number, b: number) => (b > 0 ? a / b : null);
  const cell = (n: number | null, f: (n: number) => string) => (n === null ? "–" : f(n));
  const used = of(t.bill, t.avail), perHour = of(t.cost, t.bill), margin = of(t.rev - t.cost, t.rev);
  const stat = (label: string, value: string, note: string) => <div className="card p-4"><div className="text-sm text-slate-600">{label}</div><div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div><div className="mt-1 text-[13px] text-slate-500">{note}</div></div>;
  return (
    <div>
      <PersonPicker people={people.map((p) => ({ id: p.userId, name: p.name }))} value="" query={query} />
      <RangeForm range={range} />
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {stat("Utilization", cell(used, (n) => pct(n)), `Target ${pct(firm.target)}`)}
        {stat("Cost per billable hour", cell(perHour, $), `${$(firm.breakeven)} at plan`)}
        {stat("Margin", cell(margin, (n) => pct(n)), `${pct(firm.margin)} at plan`)}
        {stat("Earned per billable hour", cell(of(t.rev, t.bill), $), `${$(firm.neededRate)} needed for your target margin`)}
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="table-head text-slate-500"><tr><th className="px-3 py-2 text-left">Person</th>{["Available", "Billable", "Utilization", "Target", "Cost", "Cost per billable hour", "At plan", "Earned", "Margin"].map((x) => <th key={x} className="px-3 py-2 text-right">{x}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {people.map((p) => {
              const u = of(p.billable, p.available), m = of(p.revenue - p.cost, p.revenue);
              return (
                <tr key={p.key}>
                  <td className="px-3 py-2 font-medium"><Link href={`/costs/people/${p.userId}${query}`} className="text-brand-700 hover:underline">{p.name}</Link></td>
                  <td className={num}>{h(Math.max(0, p.available))}</td><td className={num}>{h(p.billable)}</td>
                  <td className={`${num} font-semibold`}>{cell(u, (n) => pct(n))}</td><td className={num}>{Math.round(p.year.target)}%</td>
                  <td className={num}>{$(p.cost)}</td><td className={num}>{cell(of(p.cost, p.billable), $)}</td><td className={num}>{$(p.year.breakeven)}</td>
                  <td className={num}>{$(p.revenue)}</td><td className={`${num} ${tone(m ?? 0)}`}>{cell(m, (n) => pct(n))}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="border-t-2 border-slate-200 font-bold"><tr><td className="px-3 py-2">Team</td><td className={num}>{h(t.avail)}</td><td className={num}>{h(t.bill)}</td><td className={num}>{cell(used, (n) => pct(n))}</td><td className={num}>{pct(firm.target)}</td><td className={num}>{$(t.cost)}</td><td className={num}>{cell(perHour, $)}</td><td className={num}>{$(firm.breakeven)}</td><td className={num}>{$(t.rev)}</td><td className={`${num} ${tone(margin ?? 0)}`}>{cell(margin, (n) => pct(n))}</td></tr></tfoot>
        </table>
      </div>
      <div className="mt-4 max-w-3xl space-y-1.5 text-sm text-slate-600">
        <p>Choose a name to see what makes up their cost. Available is scheduled hours less holidays and the time off taken. For someone paid by the hour it is the hours they worked. Utilization is billable hours out of available hours.</p>
        <p>Cost is each person&apos;s yearly cost for the days in this period, from their first tracked day unless setup gives a start date. Hourly pay follows the hours they tracked.</p>
        <p>Earned is billable hours at their rates. On fixed fee projects it is the fee earned to date, shared across the billable hours. Disbursements and billable expenses are left out.</p>
      </div>
    </div>
  );
}
