// Billable and cost rate resolution, following Harvest's "bill by" rules.

type Num = number | null | undefined;
const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export function resolveBillableRate(opts: {
  billBy: "PROJECT" | "TASKS" | "PEOPLE" | "NONE";
  projectIsBillable: boolean;
  taskIsBillable: boolean;
  projectRate?: unknown;
  taskAssignmentRate?: unknown;
  taskDefaultRate?: unknown;
  userAssignmentRate?: unknown;
  userDefaultRate?: unknown;
}): { isBillable: boolean; rate: number | null } {
  if (!opts.projectIsBillable || opts.billBy === "NONE" || !opts.taskIsBillable) {
    return { isBillable: false, rate: null };
  }
  let rate: Num = null;
  if (opts.billBy === "PROJECT") rate = n(opts.projectRate);
  if (opts.billBy === "TASKS") rate = n(opts.taskAssignmentRate) ?? n(opts.taskDefaultRate);
  if (opts.billBy === "PEOPLE") rate = n(opts.userAssignmentRate) ?? n(opts.userDefaultRate);
  return { isBillable: true, rate };
}
