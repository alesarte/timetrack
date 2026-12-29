// Splits an invoice across its projects, with general work shared between them. No database code, so it can be tested.

export type CostShares = { general: string[]; shares: Record<string, number> };
export type BreakdownInput = {
  projects: { id: string; code: string | null; name: string }[];
  shares: CostShares;
  hours: { projectId: string; person: string; hours: number }[];
  /** Amounts in cents by project. */
  labour: Map<string, number>;
  expenses: Map<string, number>;
  /** Cents that belong to no project, such as disbursements, less any discount. */
  other: number;
};
export type BreakdownRow = { id: string; code: string | null; name: string; hours: number[]; totalHours: number; labour: number; expenses: number; other: number; total: number };
export type Breakdown = { people: string[]; rows: BreakdownRow[]; sharedBy: "value" | "hours" | null; totals: Omit<BreakdownRow, "id" | "code" | "name"> };

/** Splits a whole number by weight so the parts always add back up to it. */
export function spread(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!sum) return weights.map(() => 0);
  const exact = weights.map((w) => (Math.abs(total) * w) / sum), parts = exact.map(Math.floor);
  const left = Math.abs(total) - parts.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => ({ i, rest: x - parts[i] })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (let k = 0; k < left; k++) parts[order[k % order.length].i]++;
  return total < 0 ? parts.map((x) => (x ? -x : 0)) : parts;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export function buildBreakdown(input: BreakdownInput): Breakdown {
  const general = new Set(input.shares.general);
  const people = [...new Set(input.hours.map((h) => h.person))].sort((a, b) => a.localeCompare(b));
  const rows = input.projects.map((p) => ({
    ...p, hours: people.map((who) => Math.round(sum(input.hours.filter((h) => h.projectId === p.id && h.person === who).map((h) => h.hours)) * 100)),
    labour: input.labour.get(p.id) ?? 0, expenses: input.expenses.get(p.id) ?? 0, other: 0,
  }));
  const shared = rows.filter((r) => general.has(r.id)), own = rows.filter((r) => !general.has(r.id));
  const hasWork = shared.some((r) => r.labour || r.expenses || sum(r.hours));

  // By consulting value where it's known, otherwise by each project's own hours.
  let sharedBy: Breakdown["sharedBy"] = null, weights: number[] = [];
  if (hasWork) {
    weights = own.map((r) => input.shares.shares[r.id] ?? 0);
    if (sum(weights)) sharedBy = "value";
    else { weights = own.map((r) => sum(r.hours)); if (sum(weights)) sharedBy = "hours"; }
  }
  if (sharedBy) {
    people.forEach((_, i) => spread(sum(shared.map((r) => r.hours[i])), weights).forEach((x, k) => { own[k].hours[i] += x; }));
    spread(sum(shared.map((r) => r.labour)), weights).forEach((x, k) => { own[k].labour += x; });
    spread(sum(shared.map((r) => r.expenses)), weights).forEach((x, k) => { own[k].expenses += x; });
  }
  const listed = (sharedBy ? own : rows).filter((r) => r.labour || r.expenses || sum(r.hours));
  if (input.other && listed.length) {
    let by = listed.map((r) => Math.max(0, r.labour));
    if (!sum(by)) by = listed.map((r) => Math.max(0, r.expenses));
    if (!sum(by)) by = listed.map(() => 1);
    spread(input.other, by).forEach((x, k) => { listed[k].other = x; });
  }
  const done = (r: { hours: number[]; labour: number; expenses: number; other: number }) => ({
    hours: r.hours.map((h) => h / 100), totalHours: sum(r.hours) / 100, labour: r.labour / 100, expenses: r.expenses / 100, other: r.other / 100, total: (r.labour + r.expenses + r.other) / 100,
  });
  listed.sort((a, b) => Number(!a.code) - Number(!b.code) || (a.code ?? "").localeCompare(b.code ?? "") || a.name.localeCompare(b.name));
  return {
    people, sharedBy, rows: listed.map((r) => ({ id: r.id, code: r.code, name: r.name, ...done(r) })),
    totals: done({ hours: people.map((_, i) => sum(listed.map((r) => r.hours[i]))), labour: sum(listed.map((r) => r.labour)), expenses: sum(listed.map((r) => r.expenses)), other: sum(listed.map((r) => r.other)) }),
  };
}
