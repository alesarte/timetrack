import Link from "next/link";
import { requireOwner } from "@/lib/authz";
import { getSettings } from "@/lib/data/settings";
import { PRESETS, resolveRange } from "@/lib/ranges";
import { formatDate, todayIn } from "@/lib/time";

export type CostSearch = { range?: string; from?: string; to?: string; basis?: string; by?: string; year?: string };

/** The dates being looked at, up to today: costs and hours that haven't happened aren't counted. */
export async function costRange(sp: CostSearch) {
  const user = await requireOwner(), s = await getSettings(), today = todayIn(user.timezone);
  const r = resolveRange(sp.range ?? "this-year", today, s.weekStartsOn, sp.from, sp.to, s.fiscalYearStartMonth);
  const from = r.from ?? "2020-01-01", to = r.to && r.to < today ? r.to : today;
  return { preset: r.preset, from: from > to ? to : from, to, today };
}

/** The dates as part of an address, so moving between pages keeps them. */
export const rangeQuery = (r: { preset: string; from: string; to: string }) => `?${new URLSearchParams({ range: r.preset, ...(r.preset === "custom" ? { from: r.from, to: r.to } : {}) })}`;

export function RangeForm({ range, keep = {} }: { range: { preset: string; from: string; to: string }; keep?: Record<string, string | undefined> }) {
  return (
    <form className="mb-5 flex flex-wrap items-end gap-2">
      {Object.entries(keep).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
      <label className="text-sm"><span className="label">Period</span><select name="range" defaultValue={range.preset} className="input w-auto">{PRESETS.filter(([k]) => k !== "all").map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label className="text-sm"><span className="label">From (custom)</span><input type="date" name="from" defaultValue={range.from} className="input w-auto" /></label>
      <label className="text-sm"><span className="label">To (custom)</span><input type="date" name="to" defaultValue={range.to} className="input w-auto" /></label>
      <button className="btn-secondary">Show</button>
      <span className="pb-2 text-sm text-slate-600">{formatDate(range.from)} to {formatDate(range.to)}</span>
    </form>
  );
}

export function NoPlan({ unreadable }: { unreadable: number }) {
  return (
    <div className="card p-10 text-center text-slate-600">
      <p>{unreadable ? "Your saved costs can't be opened, because the app's sign-in secret has changed since. Load the copy you downloaded to bring them back." : "Add what each person costs, or load your setup file, to see costs and margins here."}</p>
      <Link href="/costs/setup" className="btn-primary mt-4 inline-flex">Go to setup</Link>
    </div>
  );
}

export const pct = (n: number, d = 0) => `${(n * 100).toFixed(d)}%`;
export const num = "whitespace-nowrap px-3 py-2 text-right tabular-nums";
export const tone = (n: number) => (n < 0 ? "text-red-700" : "");
