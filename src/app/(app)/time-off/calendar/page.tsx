import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser, hasRole } from "@/lib/authz";
import { holidaysBetween } from "@/lib/data/timeoff";
import { PageHeader } from "@/components/ui";
import { addDays, countWeekdays, parseISODate, todayIn, toISODate, weekdayShort } from "@/lib/time";

export const metadata = { title: "Team calendar" };

export default async function TeamCalendar({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const user = await requireUser();
  const today = todayIn(user.timezone);
  const asked = (await searchParams).month;
  const month = asked && /^20\d{2}-(0[1-9]|1[0-2])$/.test(asked) ? asked : today.slice(0, 7);
  const first = `${month}-01`;
  const next = addDays(first, 32).slice(0, 7);
  const last = addDays(`${next}-01`, -1);
  const days: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) days.push(d);

  const isManager = hasRole(user, "MANAGER");
  const [people, requests, holidays] = await Promise.all([
    db.user.findMany({ where: { isActive: true }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true } }),
    db.timeOffRequest.findMany({
      where: {
        startDate: { lte: parseISODate(last) }, endDate: { gte: parseISODate(first) },
        // Requests still waiting show to managers and to the person who asked.
        OR: [{ status: "APPROVED" }, { status: "PENDING", ...(isManager ? {} : { userId: user.id }) }],
      },
      include: { type: true },
    }),
    holidaysBetween(first, last),
  ]);
  const holiday = new Map(holidays.map((h) => [h.date, h.name]));
  const title = new Intl.DateTimeFormat("en-CA", { month: "long", year: "numeric", timeZone: "UTC" }).format(parseISODate(first));
  const closed = (d: string) => countWeekdays(d, d) === 0;
  return (
    <div>
      <PageHeader back={{ href: "/time-off", label: "Time off" }} title={title} actions={<>
        <Link className="btn-secondary" href={`?month=${addDays(first, -1).slice(0, 7)}`} aria-label="Previous month">‹</Link>
        <Link className="btn-secondary" href="/time-off/calendar">Today</Link>
        <Link className="btn-secondary" href={`?month=${next}`} aria-label="Next month">›</Link>
      </>} />
      <div className="card overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 min-w-32 bg-surface px-3 py-2 text-left text-sm">Person</th>
              {days.map((d) => (
                <th key={d} title={holiday.get(d)} className={`min-w-7 border-l border-slate-100 py-2 text-center font-medium ${closed(d) ? "bg-slate-50 text-slate-500" : ""} ${holiday.has(d) ? "bg-sky-50 text-sky-800" : ""}`}>
                  <span className="block">{weekdayShort(d).slice(0, 1)}</span>
                  <span className={d === today ? "font-bold underline decoration-2 underline-offset-4" : ""}>{Number(d.slice(8))}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {people.map((u) => {
              const mine = requests.filter((r) => r.userId === u.id);
              return (
                <tr key={u.id} className="border-t border-slate-100">
                  <th scope="row" className="sticky left-0 z-10 bg-surface px-3 py-2 text-left text-sm font-medium">{u.firstName} {u.lastName}</th>
                  {days.map((d) => {
                    const r = mine.find((x) => toISODate(x.startDate) <= d && d <= toISODate(x.endDate));
                    // Only managers and the person see the type; it can be private.
                    const label = r && (isManager || u.id === user.id ? r.type.name : "Away") + (r.status === "PENDING" ? " (waiting for approval)" : "");
                    const show = r && !closed(d) && !holiday.has(d);
                    return (
                      <td key={d} className={`h-9 border-l border-slate-100 p-0.5 ${closed(d) ? "bg-slate-50" : ""} ${holiday.has(d) ? "bg-sky-50" : ""}`}>
                        {show && <span title={label} role="img" aria-label={label} className={`block h-full min-h-6 rounded ${r.status === "PENDING" ? "border-2 border-dashed border-glow" : "bg-glow"}`} />}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-500">
        <span className="flex items-center gap-2"><span className="h-3 w-5 rounded bg-glow" />Away</span>
        <span className="flex items-center gap-2"><span className="h-3 w-5 rounded border-2 border-dashed border-glow" />Waiting for approval</span>
        {holidays.map((h) => <span key={h.id}>{Number(h.date.slice(8))}: {h.name}</span>)}
      </div>
    </div>
  );
}
