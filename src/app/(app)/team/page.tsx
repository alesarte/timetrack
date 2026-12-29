import Link from "next/link";
import { db } from "@/lib/db";
import { requireTeamManager, hasRole } from "@/lib/authz";
import { getSettings } from "@/lib/data/settings";
import { addDays, formatDateShort, formatHours, parseISODate, startOfWeek, todayIn } from "@/lib/time";
import { PageHeader, ProgressBar, Badge } from "@/components/ui";

export const metadata = { title: "Team" };

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ week?: string; inactive?: string }> }) {
  const { user: actor, ids } = await requireTeamManager();
  const settings = await getSettings();
  const sp = await searchParams;
  const base = sp.week && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? sp.week : todayIn(actor.timezone);
  const weekStart = startOfWeek(base, settings.weekStartsOn);
  const fmt = (h: number) => formatHours(h, settings.timeFormat === "decimal" ? "decimal" : "hhmm");
  const showInactive = sp.inactive === "1";

  const [users, sums] = await Promise.all([
    db.user.findMany({ where: { ...(showInactive ? {} : { isActive: true }), ...(ids ? { id: { in: ids } } : {}) }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }] }),
    db.timeEntry.groupBy({
      by: ["userId", "isBillable"],
      where: { draftFrom: null, ...(ids ? { userId: { in: ids } } : {}), spentDate: { gte: parseISODate(weekStart), lte: parseISODate(addDays(weekStart, 6)) } },
      _sum: { hours: true },
    }),
  ]);
  const hours = (uid: string, billable?: boolean) =>
    sums.filter((s) => s.userId === uid && (billable === undefined || s.isBillable === billable)).reduce((t, s) => t + Number(s._sum.hours ?? 0), 0);
  const totalHours = users.reduce((t, u) => t + hours(u.id), 0);
  const totalCapacity = users.filter((u) => u.isActive).reduce((t, u) => t + Number(u.weeklyCapacityHours), 0);

  return (
    <div>
      <PageHeader title="Team" actions={hasRole(actor, "ADMIN") && <Link href="/team/new" className="btn-go">+ Add person</Link>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex overflow-hidden rounded-md border border-slate-300 bg-surface">
          <Link aria-label="Previous week" href={`/team?week=${addDays(weekStart, -7)}`} className="px-3 py-1.5 hover:bg-slate-100">‹</Link>
          <Link aria-label="Next week" href={`/team?week=${addDays(weekStart, 7)}`} className="border-l border-slate-300 px-3 py-1.5 hover:bg-slate-100">›</Link>
        </div>
        <span className="font-semibold">Week of {formatDateShort(weekStart)}</span>
        <span className="text-sm text-slate-500">· {fmt(totalHours)} tracked of {fmt(totalCapacity)} capacity</span>
        <Link href={showInactive ? "/team" : "/team?inactive=1"} className="ml-auto text-sm text-brand-700 hover:underline">
          {showInactive ? "Hide deactivated people" : "Show deactivated people"}
        </Link>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr><th className="px-4 py-2.5">Person</th><th className="px-4 py-2.5 text-right">Hours</th><th className="w-48 px-4 py-2.5">Capacity</th><th className="px-4 py-2.5 text-right">Billable</th><th className="px-4 py-2.5 text-right">Non-billable</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.map((u) => {
              const h = hours(u.id);
              const cap = Number(u.weeklyCapacityHours);
              return (
                <tr key={u.id} className={u.isActive ? "" : "text-slate-400"}>
                  <td className="px-4 py-3">
                    {hasRole(actor, "ADMIN") ? <Link href={`/team/${u.id}`} className="font-semibold text-brand-700 hover:underline">{u.firstName} {u.lastName}</Link> : <span className="font-semibold">{u.firstName} {u.lastName}</span>}
                    <span className="ml-2">
                      {u.role === "ADMIN" && <Badge tone="brand">Administrator</Badge>} {u.isContractor && <Badge>Contractor</Badge>} {!u.isActive && <Badge>Deactivated</Badge>}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">{fmt(h)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2"><ProgressBar value={h} max={cap} /><span className="w-12 text-right text-xs text-slate-500">{fmt(cap)}</span></div>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{fmt(hours(u.id, true))}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{fmt(hours(u.id, false))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
