import { Stepper } from "@/components/ui";
import Link from "next/link";
import { requireReader } from "@/lib/authz";
import { firstPayday, payroll } from "@/lib/data/payroll";
import { getSettings, hoursFormat } from "@/lib/data/settings";
import { rangeName } from "@/lib/data/deliveries";
import { holidayKind } from "@/lib/leave";
import { payPeriod } from "@/lib/payroll";
import { formatDateShort, formatHours, todayIn, weekdayShort } from "@/lib/time";
import { ReportTabs } from "../shell";
import { EmailPayroll } from "./email";

export const metadata = { title: "Payroll report" };

export default async function PayrollReport({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireReader(true);
  const sp = await searchParams, [settings, payday] = await Promise.all([getSettings(), firstPayday()]);
  const today = todayIn(user.timezone);
  const date = sp.date && /^20\d{2}-\d{2}-\d{2}$/.test(sp.date) && !Number.isNaN(Date.parse(sp.date)) ? sp.date : today;
  const p = payPeriod(sp.by === "two-weeks" ? "two-weeks" : "month", date, payday);
  const data = await payroll(p.from, p.to);
  const h = (n: number) => (n ? formatHours(n, hoursFormat(settings)) : "–");
  const href = (by: string, d: string) => `/reports/payroll?by=${by}&date=${d}`;
  const waiting = data.people.reduce((t, x) => t + x.waiting, 0);
  const total = (f: (x: (typeof data.people)[number]) => number) => data.people.reduce((t, x) => t + f(x), 0);
  const dates = [...new Set(data.holidays.map((x) => x.date))];
  const query = `by=${p.kind}&date=${p.from}`;

  return (
    <div>
      <h1 className="page-title mb-4">Reports</h1>
      <ReportTabs active="/reports/payroll" isAdmin carry="" />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="switch">
          {([["month", "Calendar month"], ["two-weeks", "Two weeks"]] as const).map(([k, l]) => (
            k === "two-weeks" && !payday
              ? <span key={k} title="Add a payday in Settings first" className="flex items-center px-3.5 text-slate-400">{l}</span>
              : <Link key={k} href={href(k, date)} aria-current={p.kind === k ? "page" : undefined} className="switch-item">{l}</Link>
          ))}
        </div>
        <Stepper back={[href(p.kind, p.previous), "Previous period"]} next={[href(p.kind, p.next), "Next period"]}><span className="stepper-label min-w-40 justify-center">{rangeName(p.from, p.to)}</span></Stepper>
        {p.kind === "two-weeks" && <span className="text-sm text-slate-500">Ends on payday</span>}
        <div className="ml-auto flex flex-wrap gap-2">
          <a className="btn-secondary" href={`/api/reports/payroll?${query}`}>Export hours</a>
          <a className="btn-secondary" href={`/api/reports/payroll-holidays?${query}`}>Export holidays</a>
          {user.accountant ? null : settings.payrollTo && settings.mailFrom ? <EmailPayroll by={p.kind} date={p.from} to={settings.payrollTo} period={rangeName(p.from, p.to)} />
            : <Link className="btn-secondary" href="/manage/connections">Set up email</Link>}
        </div>
      </div>
      {data.drafts.length > 0 && <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">Not counted, because they are drafts nobody has checked: {data.drafts.map((d) => `${d.name} ${h(d.hours)}`).join(", ")}.</p>}
      {waiting > 0 && <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">{h(waiting)} hours in this period aren&apos;t approved yet, so these totals may still change.</p>}

      <div className="card mb-6 overflow-x-auto">
        <table className="w-full whitespace-nowrap text-sm">
          <thead className="table-head text-left text-slate-500">
            <tr><th className="px-4 py-2.5">Person</th><th className="px-3 py-2.5">Pay type</th>
              {["Hours worked", "Worked on holidays", "Holiday hours", ...data.types.map((t) => t.name + (t.isPaid ? "" : " (unpaid)")), "Total paid"].map((x) => <th key={x} className="px-3 py-2.5 text-right">{x}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.people.map((x) => (
              <tr key={x.id}>
                <td className="px-4 py-2.5 font-medium">{x.name}</td><td className="px-3 py-2.5">{x.pay}</td>
                {[x.worked, x.workedOnHolidays, x.holiday, ...data.types.map((t) => x.leave.get(t.id) ?? 0)].map((n, i) => <td key={i} className="px-3 py-2.5 text-right tabular-nums">{h(n)}</td>)}
                <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{h(x.total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-slate-50 font-semibold"><tr><td className="px-4 py-2.5" colSpan={2}>Total</td>
            {[total((x) => x.worked), total((x) => x.workedOnHolidays), total((x) => x.holiday), ...data.types.map((t) => total((x) => x.leave.get(t.id) ?? 0)), total((x) => x.total)].map((n, i) => <td key={i} className="px-3 py-2.5 text-right tabular-nums">{h(n)}</td>)}</tr></tfoot>
        </table>
      </div>

      <h2 className="mb-3 text-lg font-bold">Holidays by person and date</h2>
      {dates.length === 0 && <p className="card p-5 text-slate-500">No holidays in this period.</p>}
      {dates.map((d) => {
        const rows = data.holidays.filter((x) => x.date === d);
        return (
          <div key={d} className="card mb-4 overflow-x-auto">
            <h3 className="border-b border-slate-100 px-4 py-3 font-semibold">{weekdayShort(d)} {formatDateShort(d)}: {[...new Set(rows.map((r) => r.holiday))].join(" / ")}</h3>
            <table className="w-full text-sm">
              <thead className="table-head text-left text-slate-500"><tr><th className="px-4 py-2">Person</th><th className="px-3 py-2">Type</th><th className="px-3 py-2 text-right">Holiday hours</th><th className="px-3 py-2 text-right">Hours worked</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => <tr key={r.userId}><td className="px-4 py-2 font-medium">{r.name}</td><td className="px-3 py-2">{holidayKind(r.statutory)}</td><td className="px-3 py-2 text-right tabular-nums">{formatHours(r.hours, hoursFormat(settings))}</td><td className="px-3 py-2 text-right tabular-nums">{formatHours(r.worked, hoursFormat(settings))}</td></tr>)}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
