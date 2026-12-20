import Link from "next/link";
import { db } from "@/lib/db";
import { requireRole, managedProjectIds, hasRole } from "@/lib/authz";
import { timeTotals, totalsFor, budgetStatus, monthStart } from "@/lib/data/stats";
import { getSettings } from "@/lib/data/settings";
import { formatHours } from "@/lib/time";
import { PageHeader, ProgressBar, Badge, money, Empty } from "@/components/ui";

export const metadata = { title: "Projects" };

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ archived?: string; client?: string }> }) {
  const user = await requireRole("MANAGER");
  const sp = await searchParams;
  const archived = sp.archived === "1";
  const ids = await managedProjectIds(user);
  const settings = await getSettings();
  const fmt = (h: number) => formatHours(h, settings.timeFormat === "decimal" ? "decimal" : "hhmm");

  const projects = await db.project.findMany({
    where: { isActive: !archived, ...(ids ? { id: { in: ids } } : {}), ...(sp.client ? { clientId: sp.client } : {}) },
    include: { client: true, tasks: true, users: true },
    orderBy: [{ client: { name: "asc" } }, { name: "asc" }],
  });
  const [all, thisMonth] = await Promise.all([
    timeTotals({ groupBy: "projectId", projectIds: projects.map((p) => p.id) }),
    timeTotals({ groupBy: "projectId", projectIds: projects.filter((p) => p.budgetIsMonthly).map((p) => p.id), from: monthStart() }),
  ]);

  const byClient = new Map<string, typeof projects>();
  for (const p of projects) byClient.set(p.client.name, [...(byClient.get(p.client.name) ?? []), p]);

  return (
    <div>
      <PageHeader title="Projects" actions={hasRole(user, "ADMIN") && <Link href="/projects/new" className="btn-go">+ New project</Link>} />
      <div className="mb-4 flex gap-4 text-sm">
        <Link href="/projects" className={!archived ? "font-semibold text-slate-900" : "text-brand-700 hover:underline"}>Active</Link>
        <Link href="/projects?archived=1" className={archived ? "font-semibold text-slate-900" : "text-brand-700 hover:underline"}>Archived</Link>
      </div>
      {projects.length === 0 ? (
        <Empty>{ids && ids.length === 0 ? "You don't manage any projects yet." : "No projects here."}</Empty>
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
                <tr><td colSpan={6} className="bg-slate-50/50 px-4 py-2 text-xs font-bold uppercase tracking-wide text-slate-500">{client}</td></tr>
                {ps.map((p) => {
                  const t = totalsFor(p.budgetIsMonthly ? thisMonth : all, p.id);
                  const b = budgetStatus(p, t);
                  const show = (n: number) => (b.kind === "hours" ? fmt(n) : money(n, p.client.currency));
                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <Link href={`/projects/${p.id}`} className="font-semibold text-brand-700 hover:underline">{p.name}</Link>
                        {p.code && <span className="ml-2 text-xs text-slate-400">{p.code}</span>}
                        <span className="ml-2">
                          {p.isFixedFee ? <Badge>Fixed fee</Badge> : !p.isBillable ? <Badge>Non-billable</Badge> : null}
                          {p.budgetIsMonthly && <Badge tone="brand">Monthly</Badge>}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{b.kind ? show(b.budget) : "–"}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{b.kind ? show(b.used) : fmt(t.hours)}</td>
                      <td className="px-4 py-3">{b.kind && b.budget > 0 && <ProgressBar value={b.used} max={b.budget} />}</td>
                      <td className={`px-4 py-3 text-right tabular-nums ${b.kind && b.used > b.budget ? "font-semibold text-red-600" : ""}`}>{b.kind ? show(b.budget - b.used) : "–"}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{p.isBillable ? money(totalsFor(all, p.id).uninvoicedAmount, p.client.currency) : "–"}</td>
                    </tr>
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
