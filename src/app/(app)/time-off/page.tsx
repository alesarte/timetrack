import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser, hasRole } from "@/lib/authz";
import { earnedLeave, fixedBalances, holidaysBetween, leaveData, leftAfter, teamCalendar, yearlyLimit } from "@/lib/data/timeoff";
import { parseISODate, todayIn, toISODate, addDays, formatDateShort, startOfWeek, weekdayShort } from "@/lib/time";
import { showHours, termOn } from "@/lib/leave";
import { getSettings } from "@/lib/data/settings";
import { TeamGrid } from "./team-grid";
import { RequestForm, MyRequests, ReviewList } from "./client";

export const metadata = { title: "Time Off" };

export default async function TimeOffPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const user = await requireUser();
  const today = todayIn(user.timezone);
  const isManager = hasRole(user, "MANAGER");
  // Managers need everyone's figures to review requests; others load only their own.
  const data = await leaveData(today, isManager ? undefined : user.id);
  const { year } = data;
  const { weekStartsOn } = await getSettings();
  const asked = (await searchParams).from;
  const from = startOfWeek(asked && /^20\d{2}-\d{2}-\d{2}$/.test(asked) && !Number.isNaN(Date.parse(asked)) ? asked : today, weekStartsOn);
  const to = addDays(from, 27);
  const dayOf = (u: { id: string; weeklyCapacityHours: unknown }, date: string) => (termOn(data.inputFor(u.id).terms, date)?.weeklyHours ?? Number(u.weeklyCapacityHours)) / 5;
  const myDay = dayOf(user, today);
  const show = (h: number) => showHours(h, myDay);

  const [fixed, types, mine, toReview, calendar, holidays] = await Promise.all([
    fixedBalances(data, user.id),
    db.timeOffType.findMany({ where: { isActive: true }, orderBy: [{ accrues: "desc" }, { name: "asc" }] }),
    db.timeOffRequest.findMany({ where: { userId: user.id, endDate: { gte: parseISODate(year.start) } }, include: { type: true }, orderBy: { startDate: "desc" } }),
    isManager ? db.timeOffRequest.findMany({ where: { status: "PENDING" }, include: { type: true, user: true }, orderBy: { startDate: "asc" } }) : [],
    teamCalendar(user, isManager, from, to),
    holidaysBetween(today, addDays(today, 730)),
  ]);

  const reviews = await Promise.all(toReview.map(async (r) => {
    const start = toISODate(r.startDate), end = toISODate(r.endDate), hours = Number(r.totalHours), day = dayOf(r.user, start);
    const warnings: string[] = [];
    const left = leftAfter(data, { id: r.id, userId: r.userId, typeId: r.typeId, start, end, hours }, await yearlyLimit(r.userId, r.type, start));
    if (left !== null && left < 0) warnings.push(`Over by ${showHours(-left, day)}: they'll have earned ${showHours(hours + left, day)} of these ${showHours(hours, day)} by ${formatDateShort(end)}.`);
    if (r.type.accrues && left === null) warnings.push("Their time off isn't set up yet, so the balance can't be checked.");
    // Whole weeks around the request, so clashes that week are easy to see.
    const first = startOfWeek(start, weekStartsOn), last = addDays(startOfWeek(end, weekStartsOn), 6);
    const team = await teamCalendar(user, isManager, first, last);
    const names = team.people.filter((x) => x.id !== r.userId && team.requests.some((o) => o.userId === x.id && o.start <= end && o.end >= start)).map((x) => x.name);
    warnings.push(...(names.length ? [`Overlaps with: ${names.join(", ")}.`] : []));
    return {
      id: r.id, person: `${r.user.firstName} ${r.user.lastName}`, type: r.type.name, start, end, hours: showHours(hours, day), notes: r.notes,
      own: r.userId === user.id && user.role !== "ADMIN", warnings, calendar: <TeamGrid from={first} to={last} today={today} data={team} />,
    };
  }));

  const earned = data.accruing ? earnedLeave(data, user.id) : null;
  const input = data.inputFor(user.id);
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="page-title">Time off</h1>
        <Link href="/time-off/calendar" className="btn-secondary ml-auto">Month view</Link>
      </div>
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {data.accruing && earned && !(user.isContractor && !earned.term) && (
          <div className="card p-4 sm:col-span-2">
            <div className="text-sm text-slate-500">{data.accruing.name}</div>
            {!earned.now ? (
              <><div className="mt-1 text-lg font-bold">Not set up yet</div><div className="text-xs text-slate-500">An administrator needs to enter your weekly and vacation hours.</div></>
            ) : earned.term?.payType === "HOURLY" && earned.now.balance === 0 ? (
              <><div className="mt-1 text-lg font-bold">Hourly</div><div className="text-xs text-slate-500">Hourly staff don&apos;t earn {data.accruing.name.toLowerCase()} time here. You can still request unpaid time off.</div></>
            ) : (
              <>
                <div className="mt-1 text-2xl font-bold">{show(earned.now.balance)}</div>
                <div className="text-xs text-slate-500">
                  available now
                  {earned.now.carriedOver !== 0 && ` · ${show(earned.now.carriedOver)} carried over`} · {show(earned.now.earned)} earned in {year.label}
                  {earned.now.adjusted !== 0 && ` · ${show(earned.now.adjusted)} opening balance and corrections`} · {show(earned.now.used)} taken
                </div>
                <div className="mt-2 text-xs text-slate-500">
                  {earned.booked > 0 && `${show(earned.booked)} booked later. `}{earned.pending > 0 && `${show(earned.pending)} waiting for approval. `}
                  On {formatDateShort(year.end)} you&apos;ll have {show(earned.yearEnd)}{input.carryoverDays !== null && `, and up to ${input.carryoverDays} days carry over`}.
                </div>
              </>
            )}
          </div>
        )}
        {fixed.map((b) => (
          <div key={b.typeId} className="card p-4">
            <div className="text-sm text-slate-500">{b.name}{!b.isPaid && " (unpaid)"}</div>
            {b.unlimited ? (
              <><div className="mt-1 text-2xl font-bold">{show(b.used)}</div><div className="text-xs text-slate-500">taken in {year.label}{b.pending > 0 && ` · ${show(b.pending)} pending`}</div></>
            ) : (
              <><div className="mt-1 text-2xl font-bold">{show(b.remaining)}</div><div className="text-xs text-slate-500">left of {show(b.allowance)} · {show(b.used)} taken{b.pending > 0 && ` · ${show(b.pending)} pending`}</div></>
            )}
          </div>
        ))}
      </div>

      <section className="mb-6" aria-label="Team calendar">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 className="font-bold">Team calendar, {formatDateShort(from)} – {formatDateShort(to)}</h2>
          <div className="ml-auto flex gap-2">
            <Link className="btn-secondary" href={`/time-off?from=${addDays(from, -28)}`} aria-label="Previous four weeks">‹</Link>
            <Link className="btn-secondary" href="/time-off">Today</Link>
            <Link className="btn-secondary" href={`/time-off?from=${addDays(from, 28)}`} aria-label="Next four weeks">›</Link>
          </div>
        </div>
        <TeamGrid from={from} to={to} today={today} data={calendar} legend />
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          {isManager && reviews.length > 0 && <ReviewList requests={reviews} />}
          <MyRequests requests={mine.map((r) => ({
            id: r.id, type: r.type.name, start: toISODate(r.startDate), end: toISODate(r.endDate), hours: showHours(Number(r.totalHours), dayOf(user, toISODate(r.startDate))),
            status: r.status, notes: r.notes, reviewNote: r.reviewNote, started: toISODate(r.startDate) <= today,
          }))} />
        </div>
        <div className="space-y-6">
          <RequestForm types={types.map((t) => ({ id: t.id, name: t.name, accrues: t.accrues }))} today={today} allowNegative={user.allowNegativeTimeOff} weekly={Number(user.weeklyCapacityHours)}
            leave={input} used={data.accruing ? data.requestsFor(user.id, data.accruing.id).map((r) => ({ start: r.start, hours: r.hours })) : []} holidays={holidays} />
          {holidays.length > 0 && (
            <div className="card">
              <h2 className="border-b border-slate-100 px-5 py-3 font-bold">Next holidays</h2>
              <ul className="divide-y divide-slate-100 text-sm">
                {holidays.slice(0, 4).map((h) => <li key={h.id} className="flex gap-3 px-5 py-2.5"><span>{h.name}</span><span className="ml-auto text-slate-500">{weekdayShort(h.date)} {formatDateShort(h.date)}</span></li>)}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
