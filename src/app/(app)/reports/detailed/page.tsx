import Link from "next/link";
import { reportContext, qs, type SP } from "@/lib/data/report-context";
import { timeEntries } from "@/lib/data/reports";
import { roundHours } from "@/lib/rounding";
import { formatDate, toISODate } from "@/lib/time";
import { money, Badge, Empty } from "@/components/ui";
import { ReportShell } from "../shell";

export const metadata = { title: "Detailed time" };
const LIMIT = 1000;

export default async function DetailedReport({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await reportContext(sp);
  const rows = await timeEntries(ctx.user, ctx.filters, LIMIT + 1);
  const shown = rows.slice(0, LIMIT);
  const hours = (e: { hours: unknown }) => roundHours(Number(e.hours), ctx.settings.roundMinutes, ctx.settings.roundUp);
  const total = shown.reduce((s, e) => s + hours(e), 0);
  const link = (k: string, v: string, label: string) => <Link className="hover:underline" href={"/reports/detailed" + qs(sp, { [k]: v })}>{label}</Link>;

  return (
    <ReportShell active="/reports/detailed" sp={sp} isAdmin={ctx.user.role === "ADMIN"} range={ctx.range} labels={ctx.labels} exportKind="detailed" showUpcomingFilter>
      {rows.length > LIMIT && <p className="mb-3 rounded-md bg-amber-50 p-2.5 text-sm text-amber-800">Showing the first {LIMIT} entries. Export CSV to get all of them, or narrow the range.</p>}
      {shown.length === 0 ? <Empty>No time entries match.</Empty> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-500">
              <tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Client / Project</th><th className="px-3 py-2">Task</th><th className="px-3 py-2">Notes</th><th className="px-3 py-2">Person</th><th className="px-3 py-2 text-right">Hours</th><th className="px-3 py-2 text-right">Amount</th><th className="px-3 py-2">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-500">{formatDate(toISODate(e.spentDate))}</td>
                  <td className="px-3 py-2">{link("client", e.project.clientId, e.project.client.name)} / {link("project", e.projectId, e.project.name)}</td>
                  <td className="px-3 py-2">{link("task", e.taskId, e.task.name)}</td>
                  <td className="max-w-xs px-3 py-2 text-slate-600">{e.notes}</td>
                  <td className="whitespace-nowrap px-3 py-2">{link("person", e.userId, `${e.user.firstName} ${e.user.lastName}`)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{ctx.fmtH(hours(e))}{e.timerStartedAt && " ⏱"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{e.isBillable ? money(hours(e) * Number(e.billableRate ?? 0), ctx.currency) : <span className="text-slate-400">NB</span>}</td>
                  <td className="px-3 py-2">{e.invoice ? <Badge tone="brand">{e.invoice.number}</Badge> : <Badge tone={e.status === "APPROVED" ? "green" : e.status === "SUBMITTED" ? "amber" : e.status === "REJECTED" ? "red" : "slate"}>{e.status.toLowerCase()}</Badge>}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-bold"><tr><td className="px-3 py-2" colSpan={5}>Total ({shown.length} entries)</td><td className="px-3 py-2 text-right tabular-nums">{ctx.fmtH(total)}</td><td colSpan={2} /></tr></tfoot>
          </table>
        </div>
      )}
    </ReportShell>
  );
}
