import { requireOwner } from "@/lib/authz";
import { bonusYear, loadPlans } from "@/lib/data/costs";
import { getSettings, hoursFormat } from "@/lib/data/settings";
import { formatHours, todayIn } from "@/lib/time";
import { Badge, money, Stepper } from "@/components/ui";
import { NoPlan, num, pct, type CostSearch } from "../range";

export const metadata = { title: "Bonus" };
const LEVELS = [80, 85, 88, 90, 92, 95, 98, 100];

export default async function BonusPage({ searchParams }: { searchParams: Promise<CostSearch> }) {
  const user = await requireOwner(), sp = await searchParams, today = todayIn(user.timezone), now = Number(today.slice(0, 4));
  const year = /^20\d{2}$/.test(sp.year ?? "") && Number(sp.year) <= now ? Number(sp.year) : now;
  const [{ plans, unreadable }, settings] = await Promise.all([loadPlans(), getSettings()]);
  if (!plans.length) return <NoPlan unreadable={unreadable} />;
  const rows = await bonusYear(year, today), eligible = rows.filter((r) => r.year.bonus);
  const h = (n: number) => formatHours(n, hoursFormat(settings)), $ = (n: number) => money(n, settings.currency), sum = (f: (r: (typeof rows)[number]) => number) => eligible.reduce((s, r) => s + f(r), 0);
  const th = (x: string) => <th key={x} className="px-3 py-2 text-right">{x}</th>;
  return (
    <div>
      <div className="mb-5"><Stepper back={[`/costs/bonus?year=${year - 1}`, "Year before"]} next={[`/costs/bonus?year=${Math.min(now, year + 1)}`, "Year after"]}><span className="stepper-label px-4 font-semibold">{year}</span></Stepper></div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="table-head text-slate-500"><tr><th className="px-3 py-2 text-left">Person</th>{["Threshold hours", "Billable target", "Billable so far", "Utilization so far", year < now ? "Billable for the year" : "Year-end at this pace", "Bonus rate", "Bonus", "Cap", "Cap reached at"].map(th)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {eligible.map((r) => (
              <tr key={r.key}>
                <td className="px-3 py-2 font-medium">{r.name}</td><td className={num}>{h(r.threshold)}</td><td className={num}>{h(r.result.target)}</td><td className={num}>{h(r.billable)}</td><td className={num}>{pct(r.used)}</td><td className={num}>{h(r.expected)}</td>
                <td className={num}>{$(r.year.bonusRate)}</td><td className={`${num} font-semibold`}>{$(r.result.payable)}{r.result.capped && <span className="ml-1.5"><Badge tone="amber">at cap</Badge></span>}</td><td className={num}>{$(r.year.bonusLimit)}</td><td className={num}>{pct(r.result.capAt)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-slate-200 font-bold"><tr><td className="px-3 py-2" colSpan={7}>Total, plus {$(sum((r) => r.result.wcb))} WCB</td><td className={num}>{$(sum((r) => r.result.payable))}</td><td className={num}>{$(sum((r) => r.year.bonusLimit))}</td><td /></tr></tfoot>
        </table>
      </div>
      <h2 className="mb-3 mt-8 text-lg font-bold">Bonus at different utilization</h2>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="table-head text-slate-500"><tr><th className="px-3 py-2 text-left">Utilization</th>{eligible.map((r) => th(r.name))}{th("Total")}</tr></thead>
          <tbody className="divide-y divide-slate-100">{LEVELS.map((l) => <tr key={l}><td className="px-3 py-2 font-medium">{l}%</td>{eligible.map((r) => <td key={r.key} className={num}>{$(r.at(l))}</td>)}<td className={`${num} font-semibold`}>{$(sum((r) => r.at(l)))}</td></tr>)}</tbody>
        </table>
      </div>
      <p className="mt-4 max-w-3xl text-sm text-slate-600">Threshold hours are the year&apos;s scheduled hours less vacation and statutory entitlement and the sick time actually taken. The bonus is billable hours above target at the bonus rate, up to the cap. The pace compares billable hours with the schedule so far, for hourly people too. A pace worked out early in the year moves around a lot.</p>
    </div>
  );
}
