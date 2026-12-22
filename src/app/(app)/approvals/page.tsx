import Link from "next/link";
import { db } from "@/lib/db";
import { requireRole, managedProjectIds } from "@/lib/authz";
import { holidayHoursFor } from "@/lib/data/timeoff";
import { getSettings } from "@/lib/data/settings";
import { addDays, formatDateShort, toISODate } from "@/lib/time";
import { PageHeader, Empty } from "@/components/ui";
import { ReviewCard } from "./review-card";

export const metadata = { title: "Approvals" };

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const actor = await requireRole("MANAGER");
  const show = (await searchParams).show === "approved" ? "APPROVED" : "SUBMITTED";
  const settings = await getSettings();
  const ids = await managedProjectIds(actor);
  const projectFilter = ids ? { projectId: { in: ids } } : {};

  const subs = await db.timesheetSubmission.findMany({
    where: {
      status: show,
      // Pending: only weeks with something still waiting for THIS reviewer.
      OR: show === "SUBMITTED"
        ? [{ timeEntries: { some: { ...projectFilter, status: "SUBMITTED" } } }, { expenses: { some: { ...projectFilter, status: "SUBMITTED" } } }]
        : [{ timeEntries: { some: projectFilter } }, { expenses: { some: projectFilter } }],
    },
    include: {
      user: true,
      reviewedBy: true,
      timeEntries: { where: projectFilter, include: { project: { include: { client: true } }, task: true }, orderBy: { spentDate: "asc" } },
      expenses: { where: projectFilter, include: { project: true, category: true }, orderBy: { spentDate: "asc" } },
    },
    orderBy: show === "SUBMITTED" ? { submittedAt: "asc" } : { reviewedAt: "desc" },
    take: show === "APPROVED" ? 50 : undefined,
  });

  const starts = subs.map((s) => toISODate(s.weekStart)).sort();
  const holidays = subs.length ? await holidayHoursFor([...new Set(subs.map((s) => s.userId))], starts[0], addDays(starts[starts.length - 1], 6)) : [];

  return (
    <div>
      <PageHeader title="Approvals" />
      <div className="mb-4 flex gap-4 text-sm">
        <Link href="/approvals" className={show === "SUBMITTED" ? "font-semibold" : "text-brand-700 hover:underline"}>Pending</Link>
        <Link href="/approvals?show=approved" className={show === "APPROVED" ? "font-semibold" : "text-brand-700 hover:underline"}>Recently approved</Link>
      </div>
      {subs.length === 0 ? (
        <Empty>{show === "SUBMITTED" ? "Nothing waiting for approval." : "No approved weeks yet."}</Empty>
      ) : (
        <div className="space-y-4">
          {subs.map((s) => {
            const ws = toISODate(s.weekStart);
            return (
              <ReviewCard
                key={s.id}
                id={s.id}
                status={s.status}
                isAdmin={actor.role === "ADMIN"}
                isOwn={s.userId === actor.id}
                format={settings.timeFormat === "decimal" ? "decimal" : "hhmm"}
                person={`${s.user.firstName} ${s.user.lastName}`}
                week={`${formatDateShort(ws)} – ${formatDateShort(addDays(ws, 6))}`}
                submittedAt={s.submittedAt.toISOString()}
                reviewedBy={s.reviewedBy ? `${s.reviewedBy.firstName} ${s.reviewedBy.lastName}` : null}
                holidays={holidays.filter((h) => h.userId === s.userId && h.date >= ws && h.date <= addDays(ws, 6))}
                entries={s.timeEntries.map((e) => ({
                  id: e.id, date: toISODate(e.spentDate), project: `${e.project.client.name} – ${e.project.name}`,
                  task: e.task.name, notes: e.notes, hours: Number(e.hours), billable: e.isBillable, approved: e.status === "APPROVED",
                }))}
                expenses={s.expenses.map((x) => ({
                  id: x.id, date: toISODate(x.spentDate), project: x.project.name, category: x.category.name, notes: x.notes, amount: Number(x.totalCost), billable: x.isBillable, reimbursable: x.isReimbursable,
                }))}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
