import { Stepper } from "@/components/ui";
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
      <div className="mb-3"><Stepper back={[`?year=${year - 1}`, "Previous year"]} next={[`?year=${year + 1}`, "Next year"]}><h2 className="stepper-label min-w-16 justify-center text-base font-semibold">{year}</h2></Stepper></div>
      <HolidayList key={year} year={year} rows={rows.map((r) => ({ ...r, weekend: countWeekdays(r.date, r.date) === 0 }))} />
    </div>
  );
}
