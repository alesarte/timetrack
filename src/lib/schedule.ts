import "server-only";
import { fillHolidayYears } from "@/lib/data/holidays";
import { runDeliveries } from "@/lib/data/deliveries";
import { syncQuickBooks } from "@/lib/data/quickbooks";
import { emailReminders } from "@/lib/data/reminders";
import { submitLockedWeeks } from "@/lib/data/submissions";

const EVERY = 30 * 60 * 1000;
const state = globalThis as unknown as { timetrackSchedule?: NodeJS.Timeout };

async function tick() {
  for (const [name, job] of [["holidays", fillHolidayYears], ["deliveries", runDeliveries], ["locked weeks", submitLockedWeeks], ["reminders", emailReminders], ["QuickBooks", syncQuickBooks]] as const) {
    try { await job(); } catch (e) { console.error(`[schedule] FAILED ${name}:`, e instanceof Error ? e.message : e); }
  }
}

/** Runs the daily jobs from the web app itself, which Azure keeps running. Every job is safe to repeat. */
export function startSchedule() {
  if (state.timetrackSchedule) return;
  state.timetrackSchedule = setInterval(tick, EVERY);
  setTimeout(tick, 20_000);
}
