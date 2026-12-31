import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/authz";
import { COST_PARTS } from "@/lib/costs";
import { loadPlans, personCosts } from "@/lib/data/costs";
import { getSettings, hoursFormat } from "@/lib/data/settings";
import { formatHours } from "@/lib/time";
import { money } from "@/components/ui";
import { PersonPicker } from "../../person-picker";
import { costRange, NoPlan, num, pct, RangeForm, rangeQuery, tone, type CostSearch } from "../../range";

export const metadata = { title: "Costs by person" };

const of = (a: number, b: number) => (b > 0 ? a / b : null);
const monthName = (d: string) => new Intl.DateTimeFormat("en-CA", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

export default async function PersonCostsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<CostSearch> }) {
  await requireOwner();
  const { id } = await params, range = await costRange(await searchParams), [{ plans, unreadable }, settings] = await Promise.all([loadPlans(), getSettings()]);
  if (!plans.length) return <NoPlan unreadable={unreadable} />;
  const found = await personCosts(id, range.from, range.to);
  if (!found) notFound();
  const { person: p, months, lines, unbilled, team } = found, y = p.year, hourly = y.pay === "HOURLY";
  const h = (n: number) => formatHours(n, hoursFormat(settings)), $ = (n: number) => money(n, settings.currency);
  const cell = (n: number | null, f: (n: number) => string) => (n === null ? "–" : f(n)), margin = (r: number, c: number) => of(r - c, r);
  const stat = (label: string, value: string, note: string) => <div className="card p-4"><div className="text-sm text-slate-600">{label}</div><div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div><div className="mt-1 text-[13px] text-slate-500">{note}</div></div>;
  const row = (label: string, value: string, extra = "", bold = false) => <tr key={label} className={bold ? "font-semibold" : ""}><th scope="row" className={`px-4 py-2 text-left ${bold ? "font-semibold" : "font-normal"}`}>{label}</th><td className={num}>{value}</td><td className={`${num} text-slate-500`}>{extra}</td></tr>;
  const heads = (first: string, rest: string[]) => <thead className="table-head text-slate-500"><tr><th className="px-3 py-2 text-left">{first}</th>{rest.map((x) => <th key={x} className="px-3 py-2 text-right">{x}</th>)}</tr></thead>;
  const other = p.hours - p.billable, untracked = p.available - p.hours, m = margin(p.revenue, p.cost);
  return (
    <div>
      <PersonPicker people={team} value={id} query={rangeQuery(range)} />
      <RangeForm range={range} />
      <h2 className="mb-3 text-xl font-bold">{p.name}</h2>
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {stat("Utilization", cell(of(p.billable, p.available), (n) => pct(n)), `Target ${Math.round(y.target)}%`)}
        {stat("Cost per billable hour", cell(of(p.cost, p.billable), $), `${$(y.breakeven)} at plan`)}
        {stat("Earned per billable hour", cell(of(p.revenue, p.billable), $), `${$(y.billRate)} bill rate in setup`)}
        {stat("Margin", cell(m, (n) => pct(n)), `${$(p.revenue - p.cost)} after cost`)}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <section><h3 className="mb-2 font-bold">What makes up the cost</h3><div className="card overflow-x-auto"><table className="w-full text-sm">
          <thead className="table-head text-slate-500"><tr><th className="px-4 py-2 text-left">Cost</th><th className="px-3 py-2 text-right">This period</th><th className="px-3 py-2 text-right">Per billable hour</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{COST_PARTS.map(([k, label]) => row(k === "pay" ? (hourly ? "Hourly pay" : "Salary") : label, $(p.parts[k]), cell(of(p.parts[k], p.billable), $)))}{row("Total", $(p.cost), cell(of(p.cost, p.billable), $), true)}</tbody>
        </table></div></section>
        <section><h3 className="mb-2 font-bold">Where the hours went</h3><div className="card overflow-x-auto"><table className="w-full text-sm">
          <thead className="table-head text-slate-500"><tr><th className="px-4 py-2 text-left">Hours</th><th className="px-3 py-2 text-right">This period</th><th className="px-3 py-2 text-right">Of available</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {!hourly && <>{row("Scheduled", h(p.scheduled))}{row("Less holidays", h(p.holiday))}{row("Less time off", h(p.leave))}</>}
            {row(hourly ? "Available (hours worked)" : "Available", h(Math.max(0, p.available)), "", true)}
            {row("Billable", h(p.billable), cell(of(p.billable, p.available), (n) => pct(n)))}
            {row("Not billable", h(other), cell(of(other, p.available), (n) => pct(n)))}
            {!hourly && Math.abs(untracked) >= 0.01 && row(untracked > 0 ? "Not tracked" : "Tracked beyond available", h(Math.abs(untracked)), cell(of(Math.abs(untracked), p.available), (n) => pct(n)))}
          </tbody>
        </table></div></section>
      </div>
      <h3 className="mb-2 mt-8 font-bold">Month by month</h3>
      <div className="card overflow-x-auto"><table className="w-full text-sm">
        {heads("Month", ["Available", "Billable", "Utilization", "Cost", "Cost per billable hour", "Earned", "Margin"])}
        <tbody className="divide-y divide-slate-100">{months.map(({ month, person: x }) => { const g = margin(x.revenue, x.cost); return (
          <tr key={month}><td className="px-3 py-2 font-medium">{monthName(month)}</td><td className={num}>{h(Math.max(0, x.available))}</td><td className={num}>{h(x.billable)}</td><td className={`${num} font-semibold`}>{cell(of(x.billable, x.available), (n) => pct(n))}</td><td className={num}>{$(x.cost)}</td><td className={num}>{cell(of(x.cost, x.billable), $)}</td><td className={num}>{$(x.revenue)}</td><td className={`${num} ${tone(g ?? 0)}`}>{cell(g, (n) => pct(n))}</td></tr>); })}</tbody>
      </table></div>
      <h3 className="mb-2 mt-8 font-bold">By project</h3>
      <div className="card overflow-x-auto"><table className="w-full text-sm">
        {heads("Project", ["Billable hours", "Earned", "Their cost", "Profit", "Margin"])}
        <tbody className="divide-y divide-slate-100">{lines.map((x) => { const g = margin(x.revenue, x.cost); return (
          <tr key={x.id}><td className="px-3 py-2"><Link href={`/projects/${x.id}`} className="font-medium hover:underline">{x.name}</Link>{x.fixed && <span className="ml-1.5 text-xs text-slate-500">fixed fee</span>}<span className="block text-xs text-slate-500">{x.client}</span></td><td className={num}>{h(x.billable)}</td><td className={num}>{$(x.revenue)}</td><td className={num}>{$(x.cost)}</td><td className={`${num} ${tone(x.revenue - x.cost)}`}>{$(x.revenue - x.cost)}</td><td className={`${num} ${tone(g ?? 0)}`}>{cell(g, (n) => pct(n))}</td></tr>); })}
          {!lines.length && <tr><td className="px-3 py-6 text-center text-slate-500" colSpan={6}>No billable time in this period.</td></tr>}</tbody>
      </table></div>
      {unbilled.length > 0 && <>
        <h3 className="mb-2 mt-8 font-bold">Time nobody is billed for</h3>
        <div className="card overflow-x-auto"><table className="w-full text-sm">
          {heads("Task", ["Hours"])}
          <tbody className="divide-y divide-slate-100">{unbilled.map((x) => <tr key={x.key}><td className="px-3 py-2">{x.task}<span className="block text-xs text-slate-500">{x.project}</span></td><td className={num}>{h(x.hours)}</td></tr>)}</tbody>
        </table></div>
      </>}
      <p className="mt-4 max-w-3xl text-sm text-slate-600">Each project carries this person&apos;s cost per billable hour for the period, so their unbilled time is spread across it. {hourly ? "Pay follows the hours tracked. Benefits, software and shared costs follow the calendar." : "Salary and the other yearly costs follow the calendar."}</p>
    </div>
  );
}
