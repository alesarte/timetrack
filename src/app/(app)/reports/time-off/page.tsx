import Link from "next/link";
import { reportContext, qs, type SP } from "@/lib/data/report-context";
import { lastHoliday, timeOffInRange } from "@/lib/data/reports";
import { showHours } from "@/lib/leave";
import { earnedLeave, holidayHoursFor, leaveData } from "@/lib/data/timeoff";
import { requireReader } from "@/lib/authz";
import { db } from "@/lib/db";
import { toISODate, formatDate, formatDateShort, todayIn } from "@/lib/time";
import { Badge, Empty } from "@/components/ui";
import { ReportShell } from "../shell";

export const metadata = { title: "Time off report" };

export default async function TimeOffReport({ searchParams }: { searchParams: Promise<SP> }) {
  await requireReader(true);
  const sp = await searchParams;
  const ctx = await reportContext({ range: "this-year", ...sp });
  const asOf = sp.on && /^20\d{2}-\d{2}-\d{2}$/.test(sp.on) && !Number.isNaN(Date.parse(sp.on)) ? sp.on : todayIn(ctx.user.timezone);
  const includePending = sp.pending === "1";
  const [rows, types, data, staff] = await Promise.all([
    timeOffInRange(ctx.filters, includePending),
    db.timeOffType.findMany({ orderBy: { name: "asc" } }),
    leaveData(asOf),
    db.user.findMany({ where: { isActive: true, ...(ctx.filters.userId ? { id: ctx.filters.userId } : {}) }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }] }),
  ]);
  const holidays = await holidayHoursFor(staff.map((u) => u.id), ctx.range.from ?? "2000-01-01", lastHoliday(ctx.range.to, ctx.filters.holidaysUntil) ?? todayIn(ctx.user.timezone));
  const holidayTotal = (id: string) => holidays.filter((x) => x.userId === id).reduce((t, x) => t + x.hours, 0);
  const dayOf = (id: string) => earnedLeave(data, id).dayHours;
  const people = new Map<string, { name: string; byType: Map<string, number> }>();
  for (const r of rows) {
    const p = people.get(r.userId) ?? { name: `${r.user.firstName} ${r.user.lastName}`, byType: new Map() };
    p.byType.set(r.typeId, (p.byType.get(r.typeId) ?? 0) + Number(r.totalHours));
    people.set(r.userId, p);
  }
  for (const u of staff) if (holidayTotal(u.id) > 0 && !people.has(u.id)) people.set(u.id, { name: `${u.firstName} ${u.lastName}`, byType: new Map() });
  const usedTypes = types.filter((t) => rows.some((r) => r.typeId === t.id));
  const h = (n: number, id: string) => (n ? showHours(n, dayOf(id)) : "–");

  const balances = staff.map((u) => ({ u, e: earnedLeave(data, u.id) })).filter(({ u, e }) => e.term || !u.isContractor);
  const n = (x: number) => String(Math.round(x * 100) / 100);

  return (
    <ReportShell active="/reports/time-off" sp={sp} isAdmin={ctx.user.role === "ADMIN"} range={ctx.range} labels={ctx.labels} exportKind="time-off" showUpcomingFilter showBillableFilter={false}>
      <p className="mb-3 text-sm">
        <Link href={"/reports/time-off" + qs(sp, { pending: includePending ? null : "1" })} className="text-brand-700 hover:underline">
          {includePending ? "Show approved only" : "Include pending requests"}
        </Link>
        <span className="ml-2 text-slate-500">Requests are counted in the period where they start.</span>
      </p>
      {data.accruing && balances.length > 0 && (
        <div className="card mb-6 overflow-x-auto">
          <h2 className="border-b border-slate-100 px-4 py-3 font-bold"><span className="flex flex-wrap items-center gap-3"><span>{data.accruing.name} earned and taken, as of {formatDate(asOf)} <span className="font-normal text-slate-500">({data.year.label} leave year)</span></span>
            <form className="ml-auto flex items-center gap-2 text-sm font-normal">{Object.entries(sp).filter(([k, v]) => k !== "on" && v).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}<label htmlFor="on">As of</label><input type="date" id="on" name="on" defaultValue={asOf} required className="input w-auto py-1" /><button className="btn-secondary">Show</button><a className="btn-secondary" href={`/api/reports/vacation?on=${asOf}`}>Export balances</a></form></span></h2>
          <table className="w-full whitespace-nowrap text-sm">
            <thead className="table-head text-left text-slate-500">
              <tr>
                <th className="px-3 py-2.5">Person</th><th className="px-3 py-2.5">Pay type</th>
                {["Carried over", "Adjusted", "Earned", "Taken", "Available", "Upcoming", `On ${formatDateShort(data.year.end)}`].map((x) => <th key={x} className="px-3 py-2.5 text-right">{x}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {balances.map(({ u, e }) => (
                <tr key={u.id}>
                  <td className="px-3 py-2.5 font-medium">{u.firstName} {u.lastName}</td>
                  {!e.now || !e.term ? <td colSpan={8} className="px-3 py-2.5 text-slate-500">Not set up yet</td>
                    : e.term.payType === "HOURLY" && e.now.balance === 0 ? <><td className="px-3 py-2.5">Hourly</td><td colSpan={7} className="px-3 py-2.5 text-slate-500">Doesn&apos;t earn {data.accruing!.name.toLowerCase()} time</td></>
                    : <>
                      <td className="px-3 py-2.5">{e.term.payType === "HOURLY" ? "Hourly" : "Salaried"}</td>
                      {[e.now.carriedOver, e.now.adjusted, e.now.earned, e.now.used].map((x, i) => <td key={i} className="px-3 py-2.5 text-right tabular-nums">{n(x)}</td>)}
                      <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${e.now.balance < 0 ? "text-red-700" : ""}`}>{showHours(e.now.balance, e.dayHours)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{n(e.booked + e.pending)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{showHours(e.yearEnd, e.dayHours)}</td>
                    </>}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">Hours. Adjusted is the opening balance and corrections. Upcoming is booked or waiting for approval.</p>
        </div>
      )}
      {people.size === 0 ? <Empty>No time off in this range.</Empty> : (
        <>
          <div className="card mb-6 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="table-head text-left text-slate-500">
                <tr><th className="px-4 py-2.5">Person</th>{usedTypes.map((t) => <th key={t.id} className="px-4 py-2.5 text-right">{t.name}{!t.isPaid && " (unpaid)"}</th>)}<th className="px-4 py-2.5 text-right">Holidays</th><th className="px-4 py-2.5 text-right">Total</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...people.entries()].map(([uid, p]) => (
                  <tr key={uid}>
                    <td className="px-4 py-2.5"><Link className="font-semibold text-brand-700 hover:underline" href={"/reports/time-off" + qs(sp, { person: uid })}>{p.name}</Link></td>
                    {usedTypes.map((t) => <td key={t.id} className="px-4 py-2.5 text-right tabular-nums">{h(p.byType.get(t.id) ?? 0, uid)}</td>)}
                    <td className="px-4 py-2.5 text-right tabular-nums">{h(holidayTotal(uid), uid)}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{h([...p.byType.values()].reduce((a, b) => a + b, holidayTotal(uid)), uid)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 0 && <div className="card divide-y divide-slate-100 text-sm">
            {rows.map((r) => (
              <div key={r.id} className="flex gap-3 px-4 py-2">
                <span className="w-40 font-medium">{r.user.firstName} {r.user.lastName}</span>
                <span className="w-40">{r.type.name}</span>
                <span className="text-slate-500">{formatDateShort(toISODate(r.startDate))}{r.endDate > r.startDate && ` – ${formatDateShort(toISODate(r.endDate))}`}</span>
                <span className="ml-auto tabular-nums">{h(Number(r.totalHours), r.userId)}</span>
                {r.status === "PENDING" && <Badge tone="amber">pending</Badge>}
              </div>
            ))}
          </div>}
        </>
      )}
    </ReportShell>
  );
}
