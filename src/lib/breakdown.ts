// What each project and task cost on an invoice. No database code, so it can be tested.

export type Work = { project: string; code: string | null; task: string | null; person: string | null; hours: number; /** Cents. */ labour: number; expenses: number };
export type BreakdownRow = { project: string; code: string | null; task: string | null; hours: number[]; totalHours: number; labour: number; expenses: number; total: number };
export type Breakdown = { people: string[]; rows: BreakdownRow[]; /** Lines that belong to no project, and any discount. */ other: number; totals: Omit<BreakdownRow, "project" | "code" | "task"> };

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

export function buildBreakdown(work: Work[], other: number): Breakdown {
  const people = [...new Set(work.flatMap((w) => (w.person ? [w.person] : [])))].sort((a, b) => a.localeCompare(b));
  const groups = new Map<string, Work[]>();
  for (const w of work) { const key = JSON.stringify([w.project, w.code, w.task]); groups.set(key, [...(groups.get(key) ?? []), w]); }
  // Hours are added in hundredths and money in cents, so nothing drifts.
  const add = (ws: Work[]) => {
    const hours = people.map((who) => sum(ws.filter((w) => w.person === who).map((w) => Math.round(w.hours * 100)))), labour = sum(ws.map((w) => w.labour)), expenses = sum(ws.map((w) => w.expenses));
    return { hours: hours.map((h) => h / 100), totalHours: sum(hours) / 100, labour: labour / 100, expenses: expenses / 100, total: (labour + expenses) / 100 };
  };
  const rows = [...groups.values()].map((ws) => ({ project: ws[0].project, code: ws[0].code, task: ws[0].task, ...add(ws) }));
  // Work without a task, such as expenses, comes last in its project.
  rows.sort((a, b) => a.project.localeCompare(b.project) || (a.code ?? "").localeCompare(b.code ?? "") || Number(!a.task) - Number(!b.task) || (a.task ?? "").localeCompare(b.task ?? "", undefined, { numeric: true }));
  const all = add(work);
  return { people, rows, other: other / 100, totals: { ...all, total: (Math.round(all.total * 100) + other) / 100 } };
}
