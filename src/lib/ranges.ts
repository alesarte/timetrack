import { addDays, startOfWeek } from "./time";

export const PRESETS = [
  ["this-week", "This week"], ["last-week", "Last week"], ["this-month", "This month"], ["last-month", "Last month"],
  ["this-quarter", "This quarter"], ["last-quarter", "Last quarter"], ["this-year", "This year"], ["last-year", "Last year"],
  ["this-fiscal-year", "This fiscal year"], ["last-fiscal-year", "Last fiscal year"],
  ["all", "All time"], ["custom", "Custom"],
] as const;
export type Preset = (typeof PRESETS)[number][0];

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

/** Resolves a preset (or custom from/to) to an inclusive ISO date range. "all" returns nulls. */
export function resolveRange(preset: string | undefined, today: string, weekStartsOn: number, from?: string, to?: string, fiscalStart = 1):
  { preset: Preset; from: string | null; to: string | null } {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)) - 1, q = Math.floor(m / 3);
  const ok = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
  switch (preset) {
    case "this-week": { const s = startOfWeek(today, weekStartsOn); return { preset, from: s, to: addDays(s, 6) }; }
    case "last-week": { const s = addDays(startOfWeek(today, weekStartsOn), -7); return { preset, from: s, to: addDays(s, 6) }; }
    case "last-month": return { preset, from: iso(y, m - 1, 1), to: iso(y, m, 0) };
    case "this-quarter": return { preset, from: iso(y, q * 3, 1), to: iso(y, q * 3 + 3, 0) };
    case "last-quarter": return { preset, from: iso(y, q * 3 - 3, 1), to: iso(y, q * 3, 0) };
    case "this-year": return { preset, from: iso(y, 0, 1), to: iso(y, 11, 31) };
    case "last-year": return { preset, from: iso(y - 1, 0, 1), to: iso(y - 1, 11, 31) };
    case "this-fiscal-year": case "last-fiscal-year": {
      const start = (m + 1 >= fiscalStart ? y : y - 1) - (preset === "last-fiscal-year" ? 1 : 0);
      return { preset, from: iso(start, fiscalStart - 1, 1), to: iso(start + 1, fiscalStart - 1, 0) };
    }
    case "all": return { preset, from: null, to: null };
    case "custom": {
      const f = ok(from), t = ok(to);
      if (f && t) return { preset, from: f <= t ? f : t, to: f <= t ? t : f };
      return { preset: "this-month", from: iso(y, m, 1), to: iso(y, m + 1, 0) };
    }
    default: return { preset: "this-month", from: iso(y, m, 1), to: iso(y, m + 1, 0) };
  }
}
