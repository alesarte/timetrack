import { requireRole } from "@/lib/authz";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/data/settings";
import { dextQueue } from "@/lib/data/deliveries";
import { claude, learnedCount } from "@/lib/auto/run";
import { microsoftApp } from "@/lib/microsoft";
import { formatDateShort, formatMoment, toISODate, todayIn } from "@/lib/time";
import { Badge, money } from "@/components/ui";
import Link from "next/link";
import { quickBooksApp, quickBooksChoices } from "@/lib/data/quickbooks";
import { DisconnectQuickBooks, EndClaude, QuickBooksForm } from "./quickbooks";
import { ConnectionsForm, SendDext, TestMailbox } from "./form";

const SAID: Record<string, string> = {
  connected: "Connected. Choose the items and tax codes below to start sending invoices.", denied: "QuickBooks wasn't connected, because permission wasn't given.",
  retry: "QuickBooks couldn't be connected. Try again.", other: "That is a different QuickBooks company. Disconnect the current one first.", unavailable: "The QuickBooks keys aren't set up yet.",
};

export const metadata = { title: "Connections" };

export default async function ConnectionsPage({ searchParams }: { searchParams: Promise<{ quickbooks?: string }> }) {
  const user = await requireRole("ADMIN");
  const s = await getSettings(), today = todayIn(user.timezone);
  const thisMonth = { gte: new Date(`${today.slice(0, 7)}-01T00:00:00Z`) };
  const [queue, sent, runs, learned, asked, checks] = await Promise.all([
    dextQueue(today), db.delivery.findMany({ orderBy: { createdAt: "desc" }, take: 12 }),
    db.autoRun.count({ where: { status: "done", createdAt: thisMonth } }), learnedCount(user.id), db.askUse.count({ where: { kind: "ask", createdAt: thisMonth } }), db.askUse.count({ where: { kind: "expense", createdAt: thisMonth } }),
  ]);
  const said = (await searchParams).quickbooks ?? "", app = quickBooksApp(), qb = await db.quickBooksConnection.findUnique({ where: { id: 1 } });
  let choices: Awaited<ReturnType<typeof quickBooksChoices>> | null = null, trouble = qb?.problem ?? null;
  if (qb && app && !trouble) try { choices = await quickBooksChoices(); } catch (e) { trouble = e instanceof Error ? e.message : "QuickBooks couldn't be reached."; }
  const ready = Boolean(qb?.serviceItemId && qb.taxCodeId), stuck = await db.invoice.findMany({ where: { quickbooksProblem: { not: null } }, select: { id: true, number: true, quickbooksProblem: true }, take: 20 });
  const stuckPayments = await db.invoicePayment.findMany({ where: { quickbooksProblem: { not: null } }, select: { id: true, quickbooksProblem: true, invoice: { select: { id: true, number: true } } }, take: 20 });
  const grants = await db.connectorGrant.findMany({ where: { refreshExpiresAt: { gt: new Date() } }, include: { user: true }, orderBy: { createdAt: "desc" }, distinct: ["userId"] });
  const failed = sent.find((d) => d.status === "failed" && !sent.some((x) => x.kind === d.kind && x.status === "sent" && x.createdAt > d.createdAt));
  const problems = queue.ready.filter((e) => e.dextProblem), on = Boolean(claude());
  const count = (n: number) => `${n} expense${n === 1 ? "" : "s"}`;
  return (
    <div className="max-w-3xl space-y-6">
      {failed && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">The last {failed.kind === "dext" ? "Dext" : failed.kind === "reminder" ? "reminder" : "payroll"} email didn&apos;t go: {failed.problem}</p>}

      <section className="card p-5">
        <div className="flex items-center gap-3"><h2 className="font-bold">Auto and Ask Claude</h2><Badge tone={on ? "green" : "slate"}>{on ? "On" : "Not switched on"}</Badge></div>
        <p className="mt-2 text-sm text-slate-600">Auto fills in timesheets from each person&apos;s own calendar, email and Teams. Ask Claude answers questions about what each person can already see. Both are paid for by the API credits in our Claude Team plan, and stop when the month&apos;s credits run out. To keep a client out of both, open the client and untick Claude.</p>
        <p className="mt-2 text-sm text-slate-600">This month: {runs} use{runs === 1 ? "" : "s"} of Auto, {asked} question{asked === 1 ? "" : "s"} and {checks} expense check{checks === 1 ? "" : "s"}. Learning from {learned.team} checked draft{learned.team === 1 ? "" : "s"} the team has made. Microsoft 365 {microsoftApp() ? "sign-in is set up" : "isn't set up on this copy"}.</p>
      </section>

      <section className="card p-5">
        <div className="flex flex-wrap items-center gap-3"><h2 className="font-bold">QuickBooks</h2><Badge tone={!qb ? "slate" : trouble ? "red" : ready ? "green" : "amber"}>{!qb ? "Not connected" : trouble ? "Needs attention" : ready ? "On" : "Finish setting up"}</Badge>
          <span className="ml-auto flex gap-2">{app && (!qb || trouble) && <a href="/api/quickbooks/connect" className="btn-primary">{qb ? "Connect again" : "Connect QuickBooks"}</a>}{qb && <DisconnectQuickBooks />}</span></div>
        <p className="mt-2 text-sm text-slate-600">Copies each invoice to QuickBooks Online when it&apos;s sent, and each payment when it&apos;s recorded. An invoice QuickBooks already has under the same number is matched, never added twice.</p>
        {qb && <p className="mt-2 text-sm">Company: <strong>{qb.companyName ?? qb.realmId}</strong></p>}
        {!app && <p className="mt-2 text-sm text-amber-800">The QuickBooks keys haven&apos;t been added to this copy of Timetrack yet. The deployment guide has the steps.</p>}
        {SAID[said] && <p role="status" className="mt-3 rounded-lg bg-slate-100 p-3 text-sm">{SAID[said]}</p>}
        {trouble && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{trouble}</p>}
        {qb && choices && <QuickBooksForm items={choices.items} codes={choices.codes} twoTaxes={Boolean(s.defaultTax2Name)} s={{ serviceItemId: qb.serviceItemId ?? "", expenseItemId: qb.expenseItemId ?? "", taxCodeId: qb.taxCodeId ?? "", taxCode2Id: qb.taxCode2Id ?? "", noTaxCodeId: qb.noTaxCodeId ?? "", sendFrom: toISODate(qb.sendFrom) }} />}
        {(stuck.length > 0 || stuckPayments.length > 0) && <ul className="mt-4 space-y-1 text-sm text-red-700">{stuck.map((i) => <li key={i.id}><Link href={`/invoices/${i.id}`} className="font-semibold underline">{i.number}</Link>: {i.quickbooksProblem}</li>)}{stuckPayments.map((p) => <li key={p.id}><Link href={`/invoices/${p.invoice.id}`} className="font-semibold underline">Payment on {p.invoice.number}</Link>: {p.quickbooksProblem}</li>)}</ul>}
      </section>

      <section className="card p-5">
        <div className="flex items-center gap-3"><h2 className="font-bold">Claude</h2><Badge tone={grants.length ? "green" : "slate"}>{grants.length ? `${grants.length} connected` : "Nobody connected"}</Badge></div>
        <p className="mt-2 text-sm text-slate-600">Each person connects their own Claude and it works with their own permissions. The owner of our Claude team adds it once, under Connectors, with this address: <code className="rounded bg-slate-100 px-1.5 py-0.5">{(process.env.AUTH_URL ?? "").replace(/\/$/, "")}/api/mcp</code></p>
        {grants.length > 0 && <ul className="mt-3 divide-y divide-slate-100 text-sm">{grants.map((g) => <li key={g.id} className="flex items-center gap-3 py-2"><span className="font-medium">{g.user.firstName} {g.user.lastName}</span><span className="text-slate-500">{g.lastUsedAt ? `Last used ${formatMoment(g.lastUsedAt, user.timezone)}` : "Not used yet"}</span><span className="ml-auto"><EndClaude userId={g.userId} /></span></li>)}</ul>}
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
              <tr key={d.id}><td className="whitespace-nowrap px-5 py-2.5">{formatDateShort(toISODate(d.createdAt))}</td><td className="px-3 py-2.5">{d.kind === "dext" ? "Dext" : d.kind === "reminder" ? "Reminder" : "Payroll"}</td><td className="px-3 py-2.5">{d.period}</td>
                <td className="px-3 py-2.5">{d.kind === "dext" ? count(d.items) : d.kind === "reminder" ? "Timesheet" : "Report"}{d.problem && <span className="block text-red-700">{d.problem}</span>}</td>
                <td className="px-5 py-2.5 text-right"><Badge tone={d.status === "sent" ? "green" : d.status === "failed" ? "red" : "amber"}>{d.status}</Badge></td></tr>
            ))}
          </tbody></table>
        )}
      </section>
    </div>
  );
}
