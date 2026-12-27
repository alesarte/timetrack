import Link from "next/link";
import { requireRole } from "@/lib/authz";
import { fillHolidayYears } from "@/lib/data/holidays";
import { holidaysBetween } from "@/lib/data/timeoff";
import { countWeekdays, todayIn } from "@/lib/time";
import { HolidayList } from "./list";

export const metadata = { title: "Holidays" };

export default async function HolidaysPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const user = await requireRole("ADMIN");
  await fillHolidayYears();
  const asked = Number((await searchParams).year);
  const year = Number.isInteger(asked) && asked >= 2020 && asked <= 2100 ? asked : Number(todayIn(user.timezone).slice(0, 4));
  const rows = await holidaysBetween(`${year}-01-01`, `${year}-12-31`);
  return (
    <div className="max-w-3xl">
      <p className="mb-4 text-sm text-slate-500">The 12 holidays in our time away policy are added each year by themselves, for this year and the next two. Each one adds a time entry of an average day for salaried people. Hourly staff see the holiday with no hours. Anyone can still track time that day. Holidays aren&apos;t counted when someone books time off.</p>
      <div className="mb-3 flex items-center gap-3">
        <Link className="btn-secondary" href={`?year=${year - 1}`} aria-label="Previous year">‹</Link>
        <h2 className="text-lg font-bold">{year}</h2>
        <Link className="btn-secondary" href={`?year=${year + 1}`} aria-label="Next year">›</Link>
      </div>
      <HolidayList key={year} year={year} rows={rows.map((r) => ({ ...r, weekend: countWeekdays(r.date, r.date) === 0 }))} />
    </div>
  );
}
