import "server-only";
import type { Role } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { leaveData, leftAfter, teamCalendar, yearlyLimit } from "@/lib/data/timeoff";
import { getSettings } from "@/lib/data/settings";
import { showHours, termOn } from "@/lib/leave";
import { addDays, formatDateShort, startOfWeek, toISODate } from "@/lib/time";
import { ScrollTo } from "./scroll-to";
import { TeamGrid } from "./team-grid";

/** Requests waiting for an answer, with balance and overlap warnings and the team's calendar. For managers. */
export async function timeOffReviews(user: { id: string; role: Role; province: string }, today: string, data: Awaited<ReturnType<typeof leaveData>>) {
  const { weekStartsOn } = await getSettings();
  const toReview = await db.timeOffRequest.findMany({ where: { status: "PENDING" }, include: { type: true, user: true }, orderBy: { startDate: "asc" } });
  const dayOf = (u: { id: string; weeklyCapacityHours: unknown }, date: string) => (termOn(data.inputFor(u.id).terms, date)?.weeklyHours ?? Number(u.weeklyCapacityHours)) / 5;

  return Promise.all(toReview.map(async (r) => {
    const start = toISODate(r.startDate), end = toISODate(r.endDate), hours = Number(r.totalHours), day = dayOf(r.user, start);
    const warnings: string[] = [];
    const left = leftAfter(data, { id: r.id, userId: r.userId, typeId: r.typeId, start, end, hours }, await yearlyLimit(r.userId, r.type, start));
    if (left !== null && left < 0) warnings.push(`Over by ${showHours(-left, day)}: they'll have earned ${showHours(hours + left, day)} of these ${showHours(hours, day)} by ${formatDateShort(end)}.`);
    if (r.type.accrues && left === null) warnings.push("Their time off isn't set up yet, so the balance can't be checked.");
    // The calendar opens at the request, with eight weeks either side to scroll to.
    const first = startOfWeek(start, weekStartsOn), from = addDays(first, -56), to = addDays(startOfWeek(end, weekStartsOn), 62);
    const team = await teamCalendar(user, true, from, to);
    const names = team.people.filter((x) => x.id !== r.userId && team.requests.some((o) => o.userId === x.id && o.start <= end && o.end >= start)).map((x) => x.name);
    warnings.push(...(names.length ? [`Overlaps with: ${names.join(", ")}.`] : []));
    return {
      id: r.id, person: `${r.user.firstName} ${r.user.lastName}`, type: r.type.name, start, end, hours: showHours(hours, day), notes: r.notes,
      own: r.userId === user.id && user.role !== "ADMIN", warnings, calendar: (
        <ScrollTo label="Who else is away">
          <TeamGrid from={from} to={to} today={today} data={team} focus={{ opensAt: addDays(first, -7), start, end, userId: r.userId }} />
        </ScrollTo>
      ),
    };
  }));
}
