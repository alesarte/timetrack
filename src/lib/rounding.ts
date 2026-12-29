/** Rounds one entry's hours for invoices and report totals. The timesheet itself always keeps the exact time. */
export function roundHours(hours: number, minutes: number, up: boolean): number {
  if (!minutes) return hours;
  // Hours are stored to two decimals, so 0:20 is 0.33. The small allowance stops that tipping over a boundary.
  const steps = (hours * 60) / minutes;
  return Math.round((up ? Math.ceil(steps - 0.02) : Math.round(steps)) * minutes / 60 * 100) / 100;
}
export const ROUNDING = [0, 5, 6, 10, 15, 30, 60];
