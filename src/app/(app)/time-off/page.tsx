import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser, hasRole } from "@/lib/authz";
import { earnedLeave, fixedBalances, holidaysBetween, leaveData, leftAfter, yearlyLimit } from "@/lib/data/timeoff";
import { parseISODate, todayIn, toISODate, addDays, formatDateShort, weekdayShort } from "@/lib/time";
import { RequestForm, MyRequests, ReviewList } from "./client";

export const metadata = { title: "Time Off" };

const show = (h: number) => `${Math.round(h * 100) / 100}h`;

export default async function TimeOffPage() {
  const user = await requireUser();
  const today = todayIn(user.timezone);
  const isManager = hasRole(user, "MANAGER");
  // Managers need everyone's figures to review requests; others load only their own.
  const data = await leaveData(today, isManager ? undefined : user.id);
  const { year } = data;

  const [fixed, types, mine, toReview, away, holidays] = await Promise.all([
    fixedBalances(data, user.id),
    db.timeOffType.findMany({ where: { isActive: true }, orderBy: [{ accrues: "desc" }, { name: "asc" }] }),
    db.timeOffRequest.findMany({ where: { userId: user.id, endDate: { gte: parseISODate(year.start) } }, include: { type: true }, orderBy: { startDate: "desc" } }),
    isManager ? db.timeOffRequest.findMany({ where: { status: "PENDING" }, include: { type: true, user: true }, orderBy: { startDate: "asc" } }) : [],
    db.timeOffRequest.findMany({
      where: { status: "APPROVED", endDate: { gte: parseISODate(today) }, startDate: { lte: parseISODate(addDays(today, 60)) } },
      include: { user: true, type: true }, orderBy: { startDate: "asc" },
    }),
    holidaysBetween(today, addDays(today, 730)),
  ]);

  const reviews = await Promise.all(toReview.map(async (r) => {
    const start = toISODate(r.startDate), end = toISODate(r.endDate), hours = Number(r.totalHours);
    const warnings: string[] = [];
    const left = leftAfter(data, { id: r.id, userId: r.userId, typeId: r.typeId, start, end, hours }, await yearlyLimit(r.userId, r.type, start));
    if (left !== null && left < 0) warnings.push(`Over by ${-left} hours: they'll have earned ${show(hours + left)} of these ${show(hours)} by ${formatDateShort(end)}.`);
    if (r.type.accrues && left === null) warnings.push("Their time off isn't set up yet, so the balance can't be checked.");
    const others = await db.timeOffRequest.findMany({
      where: { status: "APPROVED", userId: { not: r.userId }, startDate: { lte: r.endDate }, endDate: { gte: r.startDate } }, include: { user: true },
    });
    const names = [...new Set(others.map((o) => `${o.user.firstName} ${o.user.lastName}`))];
    if (names.length) warnings.push(`Also away on some of these dates: ${names.join(", ")}.`);
    return { id: r.id, person: `${r.user.firstName} ${r.user.lastName}`, type: r.type.name, start, end, hours, notes: r.notes, own: r.userId === user.id && user.role !== "ADMIN", warnings };
  }));

  const earned = data.accruing ? earnedLeave(data, user.id) : null;
  const input = data.inputFor(user.id);
  const inDays = (h: number) => (earned && earned.dayHours > 0 ? `${Math.round((h / earned.dayHours) * 10) / 10} days` : "");
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="page-title">Time off</h1>
        <Link href="/time-off/calendar" className="btn-secondary ml-auto">Team calendar</Link>
      </div>
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {data.accruing && earned && !(user.isContractor && !earned.term) && (
          <div className="card p-4 sm:col-span-2">
            <div className="text-sm text-slate-500">{data.accruing.name}</div>
            {!earned.now ? (
              <><div className="mt-1 text-lg font-bold">Not set up yet</div><div className="text-xs text-slate-500">An administrator needs to enter your working hours and vacation days.</div></>
            ) : earned.term?.payType === "HOURLY" && earned.now.balance === 0 ? (
              <><div className="mt-1 text-lg font-bold">Hourly</div><div className="text-xs text-slate-500">Hourly staff don&apos;t earn {data.accruing.name.toLowerCase()} time here. You can still request unpaid time off.</div></>
            ) : (
              <>
                <div className="mt-1 text-2xl font-bold">{show(earned.now.balance)} <span className="text-base font-medium text-slate-500">{inDays(earned.now.balance)}</span></div>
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

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          {isManager && reviews.length > 0 && <ReviewList requests={reviews} />}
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
<div className="space-y-6">
          <RequestForm types={types.map((t) => ({ id: t.id, name: t.name, accrues: t.accrues }))} today={today} weekly={Number(user.weeklyCapacityHours)}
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
