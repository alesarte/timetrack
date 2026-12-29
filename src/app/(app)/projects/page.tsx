import { Fragment } from "react";
import Link from "next/link";
import { db } from "@/lib/db";
import { underClient } from "@/lib/data/clients";
import { requireProjectManager, hasRole } from "@/lib/authz";
import { timeTotals, totalsFor, budgetStatus, monthStart } from "@/lib/data/stats";
import { feeStatus } from "@/lib/data/fees";
import { allProjects, place } from "@/lib/data/projects";
import { pendingProposals } from "@/lib/data/proposals";
import { ProjectRequests } from "./requests";
import { getSettings } from "@/lib/data/settings";
import { formatHours } from "@/lib/time";
import { PageHeader, ProgressBar, Badge, money, Empty } from "@/components/ui";

export const metadata = { title: "Projects" };

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ archived?: string; client?: string }> }) {
  const { user, ids } = await requireProjectManager();
  const isAdmin = hasRole(user, "ADMIN");
  const sp = await searchParams;
  // Archived projects and their history are for administrators only.
  const archived = isAdmin && sp.archived === "1";
  const settings = await getSettings();
  const fmt = (h: number) => formatHours(h, settings.timeFormat === "decimal" ? "decimal" : "hhmm");

  const projects = await db.project.findMany({
    where: { isActive: !archived, ...(ids ? { id: { in: ids } } : {}), ...(sp.client ? { client: underClient(sp.client) } : {}) },
    include: { client: { include: { parent: true } }, tasks: true, users: true },
    orderBy: { name: "asc" },
  });
  const at = new Map(projects.map((p) => [p.id, place(p)]));
  projects.sort((a, b) => { const x = at.get(a.id)!, y = at.get(b.id)!; return x.clientName.localeCompare(y.clientName) || (x.groupName ?? "").localeCompare(y.groupName ?? "") || a.name.localeCompare(b.name); });
  const [all, thisMonth] = await Promise.all([
    timeTotals({ groupBy: "projectId", projectIds: projects.map((p) => p.id) }),
    timeTotals({ groupBy: "projectId", projectIds: projects.filter((p) => p.budgetIsMonthly).map((p) => p.id), from: monthStart() }),
  ]);

  const fees = await feeStatus(projects.filter((p) => p.isFixedFee).map((p) => p.id));
  const requests = isAdmin && !archived ? await pendingProposals() : [];

  const byClient = new Map<string, typeof projects>();
  for (const p of projects) { const c = at.get(p.id)!.clientName; byClient.set(c, [...(byClient.get(c) ?? []), p]); }

  return (
    <div>
      <PageHeader title="Projects" actions={isAdmin && <Link href="/projects/new" className="btn-go">+ New project</Link>} />
      {requests.length > 0 && <ProjectRequests projects={await allProjects()} requests={requests.map((r) => ({ ...r, hours: fmt(r.hours) }))} />}
      {isAdmin && <div className="mb-4 flex gap-4 text-sm">
        <Link href="/projects" className={!archived ? "font-semibold text-slate-900" : "text-brand-700 hover:underline"}>Active</Link>
        <Link href="/projects?archived=1" className={archived ? "font-semibold text-slate-900" : "text-brand-700 hover:underline"}>Archived</Link>
      </div>}
      {projects.length === 0 ? (
        <Empty>{archived ? "No archived projects." : "No projects here."}</Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Project</th>
                <th className="px-4 py-2.5 text-right">Budget</th>
                <th className="px-4 py-2.5 text-right">Spent</th>
                <th className="w-40 px-4 py-2.5"></th>
                <th className="px-4 py-2.5 text-right">Remaining</th>
                <th className="px-4 py-2.5 text-right">Uninvoiced</th>
              </tr>
            </thead>
            {[...byClient.entries()].map(([client, ps]) => (
              <tbody key={client} className="divide-y divide-slate-100 border-t border-slate-200">
                <tr><td colSpan={6} className="bg-slate-50/50 px-4 py-2 text-sm font-medium text-slate-500">{client}</td></tr>
                {ps.map((p, i) => {
                  const t = totalsFor(p.budgetIsMonthly ? thisMonth : all, p.id);
                  const b = budgetStatus(p, t, settings.budgetBillableOnly);
                  const show = (n: number) => (b.kind === "hours" ? fmt(n) : money(n, p.client.currency));
                  const group = at.get(p.id)!.groupName;
                  return (
                    <Fragment key={p.id}>
                    {group && group !== (i > 0 && at.get(ps[i - 1].id)!.groupName) && <tr><td colSpan={6} className="px-4 py-2 font-semibold">{group}</td></tr>}
                    <tr className="hover:bg-slate-50">
                      <td className={`py-3 pr-4 ${group ? "pl-9" : "pl-4"}`}>
                        <Link href={`/projects/${p.id}`} className="font-semibold text-brand-700 hover:underline">{p.name}</Link>
                        {p.code && <span className="ml-2 text-xs text-slate-400">{p.code}</span>}
                        <span className="ml-2">
                          {p.isFixedFee ? <Badge>Fixed fee</Badge> : !p.isBillable ? <Badge>Non-billable</Badge> : null}
                          {p.isGeneral && <Badge>General work</Badge>}
                          {p.budgetIsMonthly && <Badge tone="brand">Monthly</Badge>}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{b.kind ? show(b.budget) : "–"}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{b.kind ? show(b.used) : fmt(t.hours)}</td>
                      <td className="px-4 py-3">{b.kind && b.budget > 0 && <ProgressBar value={b.used} max={b.budget} />}</td>
                      <td className={`px-4 py-3 text-right tabular-nums ${b.kind && b.used > b.budget ? "font-semibold text-red-600" : ""}`}>{b.kind ? show(b.budget - b.used) : "–"}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{p.isBillable ? money(fees.get(p.id)?.remaining ?? totalsFor(all, p.id).uninvoicedAmount, p.client.currency) : "–"}</td>
                    </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </div>
  );
}
