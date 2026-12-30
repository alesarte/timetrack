import Link from "next/link";
import { requireUser, hasRole } from "@/lib/authz";
import { teamCalendar } from "@/lib/data/timeoff";
import { TeamGrid } from "../team-grid";
import { PageHeader, Stepper } from "@/components/ui";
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
  const data = await teamCalendar(user, hasRole(user, "ADMIN"), first, last);
  const title = new Intl.DateTimeFormat("en-CA", { month: "long", year: "numeric", timeZone: "UTC" }).format(parseISODate(first));
  return (
    <div>
      <PageHeader back={{ href: "/time-off", label: "Time off" }} title={title} actions={<Stepper back={[`?month=${addDays(first, -1).slice(0, 7)}`, "Previous month"]} next={[`?month=${next}`, "Next month"]}><Link className="stepper-label hover:text-slate-900" href="/time-off/calendar">Today</Link></Stepper>} />
      <TeamGrid from={first} to={last} today={today} data={data} legend />
    </div>
  );
}
