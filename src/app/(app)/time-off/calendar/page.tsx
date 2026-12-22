import Link from "next/link";
import { requireUser, hasRole } from "@/lib/authz";
import { teamCalendar } from "@/lib/data/timeoff";
import { TeamGrid } from "../team-grid";
import { PageHeader } from "@/components/ui";
import { addDays, parseISODate, todayIn } from "@/lib/time";

export const metadata = { title: "Team calendar" };

export default async function TeamCalendar({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const user = await requireUser();
  const today = todayIn(user.timezone);
  const asked = (await searchParams).month;
  const month = asked && /^20\d{2}-(0[1-9]|1[0-2])$/.test(asked) ? asked : today.slice(0, 7);
  const first = `${month}-01`;
  const next = addDays(first, 32).slice(0, 7);
  const last = addDays(`${next}-01`, -1);
  const isManager = hasRole(user, "MANAGER");
  const data = await teamCalendar(user, isManager, first, last);
  const title = new Intl.DateTimeFormat("en-CA", { month: "long", year: "numeric", timeZone: "UTC" }).format(parseISODate(first));
  return (
    <div>
      <PageHeader back={{ href: "/time-off", label: "Time off" }} title={title} actions={<>
        <Link className="btn-secondary" href={`?month=${addDays(first, -1).slice(0, 7)}`} aria-label="Previous month">‹</Link>
        <Link className="btn-secondary" href="/time-off/calendar">Today</Link>
        <Link className="btn-secondary" href={`?month=${next}`} aria-label="Next month">›</Link>
      </>} />
      <TeamGrid from={first} to={last} today={today} data={data} legend />
    </div>
  );
}
