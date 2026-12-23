import Link from "next/link";
import { db } from "@/lib/db";
import { requireRole, managedProjectIds } from "@/lib/authz";
import { waitingFor } from "@/lib/data/approvals";
import { holidayHoursFor } from "@/lib/data/timeoff";
import { getSettings } from "@/lib/data/settings";
import { addDays, formatDateShort, startOfWeek, todayIn, toISODate } from "@/lib/time";
import { PageHeader, Empty } from "@/components/ui";
import { leaveData, teamCalendar } from "@/lib/data/timeoff";
import { ReviewList } from "../time-off/client";
import { timeOffReviews } from "../time-off/reviews";
import { ScrollTo } from "../time-off/scroll-to";
import { TeamGrid } from "../time-off/team-grid";
import { ReviewCard } from "./review-card";

export const metadata = { title: "Approvals" };

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const actor = await requireRole("MANAGER");
  const show = (await searchParams).show === "approved" ? "APPROVED" : "SUBMITTED";
  const settings = await getSettings();
  const ids = await managedProjectIds(actor);
  const projectFilter = ids ? { projectId: { in: ids } } : {};

  const subs = await db.timesheetSubmission.findMany({
    where: show === "SUBMITTED"
      ? waitingFor(ids)
      : { status: show, OR: [{ timeEntries: { some: projectFilter } }, { expenses: { some: projectFilter } }] },
    include: {
      user: true,
      reviewedBy: true,
      timeEntries: { where: { ...projectFilter, holidayId: null }, include: { project: { include: { client: true } }, task: true }, orderBy: { spentDate: "asc" } },
      expenses: { where: projectFilter, include: { project: true, category: true }, orderBy: { spentDate: "asc" } },
    },
    orderBy: show === "SUBMITTED" ? { submittedAt: "asc" } : { reviewedAt: "desc" },
    take: show === "APPROVED" ? 50 : undefined,
  });

  const starts = subs.map((s) => toISODate(s.weekStart)).sort();
  const holidays = subs.length ? await holidayHoursFor([...new Set(subs.map((s) => s.userId))], starts[0], addDays(starts[starts.length - 1], 6)) : [];

  const today = todayIn(actor.timezone);
  const reviews = show === "SUBMITTED" ? await timeOffReviews(actor, today, await leaveData(today)) : [];
  // Without a request to look at, show the team around the weeks being approved.
  const opensAt = startOfWeek(starts[0] ?? today, settings.weekStartsOn);
  const from = addDays(opensAt, -56), to = addDays(opensAt, 90);
  const team = show === "SUBMITTED" && reviews.length === 0 ? await teamCalendar(actor, true, from, to) : null;

  return (
    <div>
      <PageHeader title="Approvals" />
      <div className="mb-4 flex gap-4 text-sm">
        <Link href="/approvals" className={show === "SUBMITTED" ? "font-semibold" : "text-brand-700 hover:underline"}>Pending</Link>
        <Link href="/approvals?show=approved" className={show === "APPROVED" ? "font-semibold" : "text-brand-700 hover:underline"}>Recently approved</Link>
      </div>
      {reviews.length > 0 && <div className="mb-6"><ReviewList requests={reviews} /></div>}
      {team && (
        <section className="mb-6" aria-label="Team calendar">
          <ScrollTo label="Team time off"><TeamGrid from={from} to={to} today={today} data={team} focus={{ opensAt, start: starts[0] ?? "9999", end: starts.length ? addDays(starts[starts.length - 1], 6) : "0" }} /></ScrollTo>
        </section>
      )}
      {(reviews.length > 0 || team) && <h2 className="mb-2 font-bold">Timesheets</h2>}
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
