import type { CalendarData } from "@/lib/data/timeoff";
import { holidayKind } from "@/lib/leave";
import { addDays, countWeekdays, formatDateShort, weekdayShort } from "@/lib/time";

/** Who is away on each day. The last row turns orange when two or more people are away at once. */
export function TeamGrid({ from, to, today, data, legend }: { from: string; to: string; today: string; data: CalendarData; legend?: boolean }) {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const holiday = new Map(data.holidays.map((h) => [h.date, `${h.name}: ${holidayKind(h.statutory)}`]));
  const weekend = (d: string) => countWeekdays(d, d) === 0;
  const on = (userId: string, d: string) => (weekend(d) || holiday.has(d) ? undefined : data.requests.find((r) => r.userId === userId && r.start <= d && d <= r.end));
  const back = (d: string) => (holiday.has(d) ? "stat-pattern" : weekend(d) ? "bg-slate-50" : "");
  const away = (d: string) => data.people.filter((u) => on(u.id, d)).length;
  return (
    <div>
      <div className="card overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 min-w-32 bg-surface px-3 py-2 text-left text-sm">Person</th>
              {days.map((d, i) => (
                <th key={d} title={holiday.get(d)} className={`min-w-7 border-l py-2 text-center font-medium ${i > 0 && i % 7 === 0 && legend ? "border-slate-300" : "border-slate-100"} ${back(d)} ${weekend(d) ? "text-slate-500" : ""}`}>
                  <span className="block">{weekdayShort(d).slice(0, 1)}</span>
                  <span className={d === today ? "font-bold underline decoration-2 underline-offset-4" : ""}>{Number(d.slice(8))}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.people.map((u) => (
              <tr key={u.id} className="border-t border-slate-100">
                <th scope="row" className="sticky left-0 z-10 whitespace-nowrap bg-surface px-3 py-1.5 text-left text-sm font-medium">{u.name}</th>
                {days.map((d) => {
                  const r = on(u.id, d);
                  return (
                    <td key={d} title={r ? undefined : holiday.get(d)} className={`h-8 border-l border-slate-100 p-0.5 ${back(d)}`}>
                      {r && <span title={`${u.name}: ${r.label}`} role="img" aria-label={r.label} className={`block h-full min-h-6 rounded ${r.pending ? "border-2 border-dashed border-glow" : "bg-glow"}`} />}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="border-t border-slate-200">
              <th scope="row" className="sticky left-0 z-10 bg-surface px-3 py-1.5 text-left text-sm font-medium text-slate-500">People away</th>
              {days.map((d) => {
                const n = away(d);
                return <td key={d} className={`border-l border-slate-100 text-center font-semibold tabular-nums ${n > 1 ? "bg-amber-50 text-amber-800" : `text-slate-500 ${back(d)}`}`}>{n > 0 && n}</td>;
              })}
            </tr>
          </tbody>
        </table>
      </div>
      {legend && (
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-500">
          <span className="flex items-center gap-2"><span className="h-3 w-5 rounded bg-glow" />Away</span>
          <span className="flex items-center gap-2"><span className="h-3 w-5 rounded border-2 border-dashed border-glow" />Waiting for approval</span>
          {data.holidays.length > 0 && (
            <span className="flex items-center gap-2"><span className="stat-pattern h-3 w-5 rounded border border-slate-200" />{data.holidays.map((h) => `${h.name} (${formatDateShort(h.date)}${h.statutory ? "" : ", observed by Aurora"})`).join(", ")}</span>
          )}
        </div>
      )}
    </div>
  );
}
