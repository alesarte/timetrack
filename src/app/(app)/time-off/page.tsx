import { db } from "@/lib/db";
import { requireUser, hasRole } from "@/lib/authz";
import { balances } from "@/lib/data/timeoff";
import { parseISODate, todayIn, toISODate, addDays, formatDateShort } from "@/lib/time";
import { RequestForm, MyRequests, ReviewList } from "./client";

export const metadata = { title: "Time Off" };

export default async function TimeOffPage() {
  const user = await requireUser();
  const today = todayIn(user.timezone);
  const year = Number(today.slice(0, 4));
  const isManager = hasRole(user, "MANAGER");

  const [bal, types, mine, toReview, away] = await Promise.all([
    balances(user.id, year),
    db.timeOffType.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.timeOffRequest.findMany({ where: { userId: user.id, endDate: { gte: parseISODate(`${year}-01-01`) } }, include: { type: true }, orderBy: { startDate: "desc" } }),
    isManager ? db.timeOffRequest.findMany({ where: { status: "PENDING" }, include: { type: true, user: true }, orderBy: { startDate: "asc" } }) : [],
    db.timeOffRequest.findMany({
      where: { status: "APPROVED", endDate: { gte: parseISODate(today) }, startDate: { lte: parseISODate(addDays(today, 60)) } },
      include: { user: true, type: true }, orderBy: { startDate: "asc" },
    }),
  ]);

  const show = (h: number) => `${Math.round(h * 100) / 100}h`;
  return (
    <div>
      <h1 className="page-title mb-5">Time Off</h1>
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {bal.map((b) => (
          <div key={b.typeId} className="card p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{b.name}{!b.isPaid && " (unpaid)"}</div>
            {b.unlimited ? (
              <><div className="mt-1 text-2xl font-bold">{show(b.used)}</div><div className="text-xs text-slate-500">taken in {year}{b.pending > 0 && ` · ${show(b.pending)} pending`}</div></>
            ) : (
              <><div className="mt-1 text-2xl font-bold">{show(b.remaining)}</div><div className="text-xs text-slate-500">left of {show(b.allowance)} · {show(b.used)} taken{b.pending > 0 && ` · ${show(b.pending)} pending`}</div></>
            )}
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          {isManager && toReview.length > 0 && (
            <ReviewList requests={toReview.map((r) => ({
              id: r.id, person: `${r.user.firstName} ${r.user.lastName}`, type: r.type.name, start: toISODate(r.startDate), end: toISODate(r.endDate),
              hours: Number(r.totalHours), notes: r.notes, own: r.userId === user.id && user.role !== "ADMIN",
            }))} />
          )}
          <MyRequests requests={mine.map((r) => ({
            id: r.id, type: r.type.name, start: toISODate(r.startDate), end: toISODate(r.endDate), hours: Number(r.totalHours),
            status: r.status, notes: r.notes, reviewNote: r.reviewNote, started: toISODate(r.startDate) <= today,
          }))} />
          <div className="card">
            <h2 className="border-b border-slate-100 px-5 py-3 font-bold">Who&apos;s away (next 60 days)</h2>
            <ul className="divide-y divide-slate-100 text-sm">
              {away.map((r) => (
                <li key={r.id} className="flex gap-3 px-5 py-2.5">
                  <span className="font-medium">{r.user.firstName} {r.user.lastName}</span>
                  <span className="text-slate-500">{formatDateShort(toISODate(r.startDate))}{r.endDate > r.startDate && ` – ${formatDateShort(toISODate(r.endDate))}`}</span>
                  {/* The type (e.g. sick leave) is private; only managers see it. */}
                  <span className="ml-auto text-slate-500">{isManager || r.userId === user.id ? r.type.name : "Away"}</span>
                </li>
              ))}
              {away.length === 0 && <li className="px-5 py-4 text-slate-500">Nobody has time off booked.</li>}
            </ul>
          </div>
        </div>
        <RequestForm types={types.map((t) => ({ id: t.id, name: t.name }))} today={today} defaultHoursPerDay={Number(user.weeklyCapacityHours) / 5} />
      </div>
    </div>
  );
}
