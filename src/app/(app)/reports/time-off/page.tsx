import Link from "next/link";
import { reportContext, qs, type SP } from "@/lib/data/report-context";
import { timeOffInRange } from "@/lib/data/reports";
import { db } from "@/lib/db";
import { toISODate, formatDateShort } from "@/lib/time";
import { Badge, Empty } from "@/components/ui";
import { ReportShell } from "../shell";

export const metadata = { title: "Time off report" };

export default async function TimeOffReport({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await reportContext({ range: "this-year", ...sp });
  const includePending = sp.pending === "1";
  const [rows, types] = await Promise.all([
    timeOffInRange(ctx.filters, includePending),
    db.timeOffType.findMany({ orderBy: { name: "asc" } }),
  ]);
  const people = new Map<string, { name: string; byType: Map<string, number> }>();
  for (const r of rows) {
    const p = people.get(r.userId) ?? { name: `${r.user.firstName} ${r.user.lastName}`, byType: new Map() };
    p.byType.set(r.typeId, (p.byType.get(r.typeId) ?? 0) + Number(r.totalHours));
    people.set(r.userId, p);
  }
  const usedTypes = types.filter((t) => rows.some((r) => r.typeId === t.id));
  const h = (n: number) => (n ? `${Math.round(n * 100) / 100}h` : "–");

  return (
    <ReportShell active="/reports/time-off" sp={sp} isAdmin={ctx.user.role === "ADMIN"} range={ctx.range} labels={ctx.labels} exportKind="time-off" showBillableFilter={false}>
      <p className="mb-3 text-sm">
        <Link href={"/reports/time-off" + qs(sp, { pending: includePending ? null : "1" })} className="text-brand-700 hover:underline">
          {includePending ? "Show approved only" : "Include pending requests"}
        </Link>
        <span className="ml-2 text-slate-500">Requests are counted in the period where they start.</span>
      </p>
      {rows.length === 0 ? <Empty>No time off in this range.</Empty> : (
        <>
          <div className="card mb-6 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-500">
                <tr><th className="px-4 py-2.5">Person</th>{usedTypes.map((t) => <th key={t.id} className="px-4 py-2.5 text-right">{t.name}{!t.isPaid && " (unpaid)"}</th>)}<th className="px-4 py-2.5 text-right">Total</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...people.entries()].map(([uid, p]) => (
                  <tr key={uid}>
                    <td className="px-4 py-2.5"><Link className="font-semibold text-brand-700 hover:underline" href={"/reports/time-off" + qs(sp, { person: uid })}>{p.name}</Link></td>
                    {usedTypes.map((t) => <td key={t.id} className="px-4 py-2.5 text-right tabular-nums">{h(p.byType.get(t.id) ?? 0)}</td>)}
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{h([...p.byType.values()].reduce((a, b) => a + b, 0))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card divide-y divide-slate-100 text-sm">
            {rows.map((r) => (
              <div key={r.id} className="flex gap-3 px-4 py-2">
                <span className="w-40 font-medium">{r.user.firstName} {r.user.lastName}</span>
                <span className="w-40">{r.type.name}</span>
                <span className="text-slate-500">{formatDateShort(toISODate(r.startDate))}{r.endDate > r.startDate && ` – ${formatDateShort(toISODate(r.endDate))}`}</span>
                <span className="ml-auto tabular-nums">{h(Number(r.totalHours))}</span>
                {r.status === "PENDING" && <Badge tone="amber">pending</Badge>}
              </div>
            ))}
          </div>
        </>
      )}
    </ReportShell>
  );
}
