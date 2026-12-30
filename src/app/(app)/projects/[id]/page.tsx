import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser, canManageProject } from "@/lib/authz";
import { timeTotals, totalsFor, budgetStatus, monthStart } from "@/lib/data/stats";
import { getSettings } from "@/lib/data/settings";
import { formatDate, formatHours, toISODate } from "@/lib/time";
import { feeStatus } from "@/lib/data/fees";
import { earned } from "@/lib/fees";
import { hasRole } from "@/lib/authz";
import { ArchiveButton } from "./archive-button";
import { MatchLines } from "./match-lines";
import { PageHeader, ProgressBar, Badge, money } from "@/components/ui";

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!(await canManageProject(user, id))) notFound();
  const project = await db.project.findUnique({
    where: { id },
    include: {
      client: true,
      tasks: { include: { task: true }, orderBy: { task: { name: "asc" } } },
      users: { include: { user: true }, orderBy: { user: { firstName: "asc" } } },
    },
  });
  if (!project) notFound();

  const settings = await getSettings();
  const fmt = (h: number) => formatHours(h, settings.timeFormat === "decimal" ? "decimal" : "hhmm");
  const cur = (n: number) => money(n, project.client.currency);
  const from = project.budgetIsMonthly ? monthStart() : null;
  const [totals, byTask, byUser, recent, expenses] = await Promise.all([
    timeTotals({ groupBy: "projectId", projectIds: [id], from }),
    timeTotals({ groupBy: "taskId", projectIds: [id], from }),
    timeTotals({ groupBy: "userId", projectIds: [id], from }),
    db.timeEntry.findMany({ where: { projectId: id, draftFrom: null }, include: { user: true, task: true }, orderBy: [{ spentDate: "desc" }, { createdAt: "desc" }], take: 15 }),
    db.expense.groupBy({ by: ["isBillable"], where: { projectId: id, ...(from ? { spentDate: { gte: from } } : {}) }, _sum: { totalCost: true } }),
  ]);
  const fee = (await feeStatus([id])).get(id);
  const isAdmin = hasRole(user, "ADMIN");
  const loose = fee && fee.unmatched !== 0 && isAdmin
    ? await db.invoiceLineItem.findMany({ where: { projectId: id, kind: "SERVICE", stageId: null }, include: { invoice: { select: { number: true } } }, orderBy: { invoice: { issueDate: "asc" } } }) : [];
  const expenseTotal = expenses.reduce((s, e) => s + Number(e._sum.totalCost ?? 0), 0);
  const billableExpenses = Number(expenses.find((e) => e.isBillable)?._sum.totalCost ?? 0);
  const t = totalsFor(totals, id);
  const b = budgetStatus(project, t, settings.budgetBillableOnly);
  const show = (n: number) => (b.kind === "hours" ? fmt(n) : cur(n));

  const stat = (label: string, value: string, sub?: string) => (
    <div className="card p-4">
      <div className="text-sm text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  );

  return (
    <div>
      <PageHeader
        back={{ href: "/projects", label: "Projects" }}
        title={project.name}
        actions={<>{isAdmin && !project.isFixedFee && project.tasks.filter((x) => x.isActive).length > 1 && <Link href={`/projects/${id}/move`} className="btn-secondary">Move tasks</Link>}<Link href={`/projects/${id}/edit`} className="btn-secondary">Edit project</Link>{isAdmin && <ArchiveButton id={id} name={project.name} archived={!project.isActive} />}</>}
      />
      <p className="-mt-4 mb-6 text-sm text-slate-500">
        {project.client.name}{project.groupName && ` · ${project.groupName}`}{project.code && ` · ${project.code}`}
        {" · "}{project.isFixedFee ? `Fixed fee ${cur(Number(project.fee ?? 0))}` : project.isBillable ? "Time & materials" : "Non-billable"}
        {project.budgetIsMonthly && " · Budget resets monthly (figures are this month)"}
        {!project.isActive && <> · <Badge>Archived</Badge></>}
      </p>

      {project.notes && (isAdmin || settings.notesForManagers) && <p className="card mb-6 whitespace-pre-line p-4 text-sm">{project.notes}</p>}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stat("Total hours", fmt(t.hours), `${fmt(t.billableHours)} billable`)}
        {fee ? stat("Fee left to invoice", cur(fee.remaining), `${cur(fee.invoiced)} of ${cur(fee.fee)} invoiced`) : stat("Billable amount", cur(t.billableAmount), `${cur(t.uninvoicedAmount)} uninvoiced`)}
        {isAdmin
          ? stat("Costs", cur(t.cost + expenseTotal), `${cur(t.cost)} time · ${cur(expenseTotal)} expenses (${cur(billableExpenses)} billable)`)
          : stat("Expenses", cur(expenseTotal), `${cur(billableExpenses)} billable`)}
        <div className="card p-4">
          <div className="text-sm text-slate-500">{b.kind === "hours" ? (b.used > b.budget ? "Over target hours" : "Hours left in target") : "Budget remaining"}</div>
          {b.kind && b.budget > 0 ? (
            <>
              <div className={`mt-1 text-2xl font-bold tabular-nums ${b.used > b.budget ? "text-red-600" : ""}`}>{b.kind === "hours" ? show(Math.abs(b.budget - b.used)) : show(b.budget - b.used)}</div>
              <div className="mb-2 text-xs text-slate-500">{show(b.used)} of {show(b.budget)} ({Math.round((b.used / b.budget) * 100)}%)</div>
              <ProgressBar value={b.used} max={b.budget} />
            </>
          ) : <div className="mt-1 text-sm text-slate-500">No budget set</div>}
        </div>
      </div>

      {fee && (
        <div className="card mb-6 overflow-x-auto">
          <h2 className="border-b border-slate-100 px-4 py-3 font-bold">Fixed fee: earned and invoiced</h2>
          <table className="w-full text-sm">
            <thead className="table-head text-left text-slate-500"><tr><th className="px-4 py-2">Stage</th><th className="px-4 py-2 text-right">Value</th><th className="px-4 py-2 text-right">% complete</th><th className="px-4 py-2 text-right">Earned</th><th className="px-4 py-2 text-right">Invoiced</th><th className="px-4 py-2 text-right">Left to invoice</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {fee.stages.map((x) => (
                <tr key={x.id}><td className="px-4 py-2">{x.name}</td><td className="px-4 py-2 text-right tabular-nums">{cur(x.value)}</td><td className="px-4 py-2 text-right tabular-nums">{x.percent}%</td><td className="px-4 py-2 text-right tabular-nums">{cur(earned(x.value, x.percent))}</td><td className="px-4 py-2 text-right tabular-nums">{cur(x.invoiced)}</td><td className="px-4 py-2 text-right tabular-nums">{cur(x.value - x.invoiced)}</td></tr>
              ))}
              {fee.unmatched !== 0 && <tr className="text-amber-800"><td className="px-4 py-2" colSpan={4}>Invoiced without a stage</td><td className="px-4 py-2 text-right tabular-nums">{cur(fee.unmatched)}</td><td className="px-4 py-2 text-right tabular-nums">{cur(-fee.unmatched)}</td></tr>}
            </tbody>
            <tfoot className="border-t border-slate-200 font-semibold"><tr><td className="px-4 py-2">Total</td><td className="px-4 py-2 text-right tabular-nums">{cur(fee.fee)}</td><td className="px-4 py-2 text-right tabular-nums">{fee.fee > 0 ? `${Math.round((fee.earned / fee.fee) * 1000) / 10}%` : "–"}</td><td className="px-4 py-2 text-right tabular-nums">{cur(fee.earned)}</td><td className="px-4 py-2 text-right tabular-nums">{cur(fee.invoiced)}</td><td className="px-4 py-2 text-right tabular-nums">{cur(fee.remaining)}</td></tr></tfoot>
          </table>
          {b.kind === "hours" && b.budget > 0 && fee.fee > 0 && (
            <p className="border-t border-slate-100 px-4 py-3 text-sm">
              At {Math.round((fee.earned / fee.fee) * 100)}% complete the target was {fmt((b.budget * fee.earned) / fee.fee)} hours. The team has used {fmt(b.used)}, which is{" "}
              <strong className={b.used > (b.budget * fee.earned) / fee.fee ? "text-red-600" : ""}>{fmt(Math.abs(b.used - (b.budget * fee.earned) / fee.fee))} {b.used > (b.budget * fee.earned) / fee.fee ? "over" : "under"}</strong>.
            </p>
          )}
          {loose.length > 0 && <MatchLines projectId={id} stages={fee.stages.map((x) => ({ id: x.id, name: x.name }))} lines={loose.map((l) => ({ id: l.id, text: `${l.invoice.number}: ${l.description}`, amount: cur(Number(l.amount)) }))} />}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card overflow-hidden">
          <h2 className="border-b border-slate-100 px-4 py-3 font-bold">Tasks</h2>
          <table className="w-full text-sm">
            <thead className="table-head text-left text-slate-500"><tr><th className="px-4 py-2">Task</th><th className="px-4 py-2 text-right">Hours</th><th className="px-4 py-2 text-right">Billable amount</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {project.tasks.map((pt) => {
                const x = totalsFor(byTask, pt.taskId);
                return (
                  <tr key={pt.id} className={pt.isActive ? "" : "text-slate-400"}>
                    <td className="px-4 py-2">{pt.task.name} {!pt.isBillable && <Badge>Non-billable</Badge>}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{fmt(x.hours)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{cur(x.billableAmount)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="card overflow-hidden">
          <h2 className="border-b border-slate-100 px-4 py-3 font-bold">Team</h2>
          <table className="w-full text-sm">
            <thead className="table-head text-left text-slate-500"><tr><th className="px-4 py-2">Person</th><th className="px-4 py-2 text-right">Hours</th><th className="px-4 py-2 text-right">Billable amount</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {project.users.map((pu) => {
                const x = totalsFor(byUser, pu.userId);
                return (
                  <tr key={pu.id} className={pu.isActive ? "" : "text-slate-400"}>
                    <td className="px-4 py-2">{pu.user.firstName} {pu.user.lastName} {pu.isProjectManager && <Badge tone="brand">Project manager</Badge>}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{fmt(x.hours)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{cur(x.billableAmount)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card mt-6 overflow-hidden">
        <h2 className="border-b border-slate-100 px-4 py-3 font-bold">Recent time</h2>
        <table className="w-full text-sm">
          <tbody className="divide-y divide-slate-100">
            {recent.map((e) => (
              <tr key={e.id}>
                <td className="whitespace-nowrap px-4 py-2 text-slate-500">{formatDate(toISODate(e.spentDate))}</td>
                <td className="px-4 py-2">{e.user.firstName} {e.user.lastName}</td>
                <td className="px-4 py-2">{e.task.name}{e.notes && <span className="text-slate-500"> – {e.notes}</span>}</td>
                <td className="px-4 py-2 text-right tabular-nums">{fmt(Number(e.hours))}</td>
              </tr>
            ))}
            {recent.length === 0 && <tr><td className="px-4 py-6 text-center text-slate-500">No time tracked yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
