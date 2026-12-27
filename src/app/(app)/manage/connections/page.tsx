import { requireRole } from "@/lib/authz";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/data/settings";
import { dextQueue } from "@/lib/data/deliveries";
import { claude, learnedCount } from "@/lib/auto/run";
import { microsoftApp } from "@/lib/microsoft";
import { formatDateShort, toISODate, todayIn } from "@/lib/time";
import { Badge, money } from "@/components/ui";
import { ConnectionsForm, SendDext, TestMailbox } from "./form";

export const metadata = { title: "Connections" };

export default async function ConnectionsPage() {
  const user = await requireRole("ADMIN");
  const s = await getSettings(), today = todayIn(user.timezone);
  const [queue, sent, runs, learned] = await Promise.all([
    dextQueue(today), db.delivery.findMany({ orderBy: { createdAt: "desc" }, take: 12 }),
    db.autoRun.count({ where: { status: "done", createdAt: { gte: new Date(`${today.slice(0, 7)}-01T00:00:00Z`) } } }), learnedCount(user.id),
  ]);
  const failed = sent.find((d) => d.status === "failed" && !sent.some((x) => x.kind === d.kind && x.status === "sent" && x.createdAt > d.createdAt));
  const problems = queue.ready.filter((e) => e.dextProblem), on = Boolean(claude());
  const count = (n: number) => `${n} expense${n === 1 ? "" : "s"}`;
  return (
    <div className="max-w-3xl space-y-6">
      {failed && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">The last {failed.kind === "dext" ? "Dext" : "payroll"} email didn&apos;t go: {failed.problem}</p>}

      <section className="card p-5">
        <div className="flex items-center gap-3"><h2 className="font-bold">Auto</h2><Badge tone={on ? "green" : "slate"}>{on ? "On" : "Not switched on"}</Badge></div>
        <p className="mt-2 text-sm text-slate-600">Fills in timesheets from each person&apos;s own calendar, email and Teams. It is paid for by the API credits in our Claude Team plan, and stops when the month&apos;s credits run out. To keep a client out of it, open the client and untick Auto.</p>
        <p className="mt-2 text-sm text-slate-600">{runs} use{runs === 1 ? "" : "s"} this month. Learning from {learned.team} correction{learned.team === 1 ? "" : "s"} the team has made. Microsoft 365 {microsoftApp() ? "sign-in is set up" : "isn't set up on this copy"}.</p>
      </section>

      <ConnectionsForm s={{ mailFrom: s.mailFrom ?? "", dextAddress: s.dextAddress ?? "", dextAutomatic: s.dextAutomatic, dextFrom: s.dextFrom ? toISODate(s.dextFrom) : "2027-01-01", payrollTo: s.payrollTo ?? "", payrollCc: s.payrollCc ?? "", payrollDay: s.payrollDay ?? "" }}
        test={<TestMailbox ready={Boolean(s.mailFrom)} />} />

      <section className="card p-5">
        <h2 className="font-bold">Waiting to go to Dext</h2>
        <p className="mt-2 text-sm text-slate-600">{count(queue.ready.length)} ready{queue.waiting.length > 0 && `, and ${queue.waiting.length} that can go once approved`}. Receipts go one to an email. Mileage and anything else with no receipt goes as one PDF claim for each person.</p>
        {queue.ready.length > 0 && <SendDext count={queue.ready.length} ready={Boolean(s.mailFrom && s.dextAddress)} to={s.dextAddress ?? ""} />}
        {problems.length > 0 && <ul className="mt-3 space-y-1 text-sm text-red-700">{problems.map((e) => <li key={e.id}>{formatDateShort(toISODate(e.spentDate))}, {e.user.firstName} {e.user.lastName}, {money(Number(e.totalCost), s.currency)}: {e.dextProblem}</li>)}</ul>}
      </section>

      <section className="card overflow-x-auto">
        <h2 className="border-b border-slate-100 px-5 py-3 font-bold">Sent</h2>
        {sent.length === 0 ? <p className="p-5 text-sm text-slate-500">Nothing sent yet.</p> : (
          <table className="w-full text-sm"><tbody className="divide-y divide-slate-100">
            {sent.map((d) => (
              <tr key={d.id}><td className="whitespace-nowrap px-5 py-2.5">{formatDateShort(toISODate(d.createdAt))}</td><td className="px-3 py-2.5">{d.kind === "dext" ? "Dext" : "Payroll"}</td><td className="px-3 py-2.5">{d.period}</td>
                <td className="px-3 py-2.5">{d.kind === "dext" ? count(d.items) : "Report"}{d.problem && <span className="block text-red-700">{d.problem}</span>}</td>
                <td className="px-5 py-2.5 text-right"><Badge tone={d.status === "sent" ? "green" : d.status === "failed" ? "red" : "amber"}>{d.status}</Badge></td></tr>
            ))}
          </tbody></table>
        )}
      </section>
    </div>
  );
}
