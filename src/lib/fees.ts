// Fixed fees billed by earned value: each stage is worth its value times its percent complete.
import { cents, fromCents, round2, type DraftLine } from "@/lib/invoice-math";

export type Stage = { id: string; name: string; value: number; percent: number; invoiced: number };

export const earned = (value: number, percent: number) => round2((value * percent) / 100);

const dollars = (n: number) => n.toLocaleString("en-CA", { style: "currency", currency: "CAD", currencyDisplay: "narrowSymbol" });

/** The invoice line that brings a stage up to a new percent complete. Null when there is nothing to bill. */
export function progressLine(project: { id: string; name: string }, s: Stage, percent: number): (DraftLine & { stageId: string; percent: number }) | null {
  if (!(percent >= 0 && percent <= 100)) throw new Error(`${s.name}: percent complete must be between 0 and 100.`);
  const amount = fromCents(cents(earned(s.value, percent)) - cents(s.invoiced));
  if (amount < 0) throw new Error(`${s.name}: ${dollars(s.invoiced)} is already invoiced, which is more than ${percent}% of ${dollars(s.value)}.`);
  if (amount === 0) return null;
  const before = s.invoiced > 0 ? `, less ${dollars(s.invoiced)} already invoiced` : "";
  return {
    kind: "SERVICE", projectId: project.id, stageId: s.id, percent,
    description: `${project.name}: ${s.name}. ${percent}% complete of ${dollars(s.value)}${before}.`,
    quantity: 1, unitPrice: amount, amount, timeIds: [], expenseIds: [],
  };
}
