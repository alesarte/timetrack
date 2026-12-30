import "server-only";
import { audit } from "@/lib/audit";
import { requireReader, type Reader } from "@/lib/authz";
import { getSettings } from "@/lib/data/settings";
import { parseFilters, filterLabels } from "@/lib/data/reports";
import { resolveRange } from "@/lib/ranges";
import { formatHours, todayIn } from "@/lib/time";

export type SP = Record<string, string | undefined>;

/** Everything a report page or export needs: the viewer, the date range and filters. */
export async function reportContext(sp: SP) {
  const user = await requireReader();
  const settings = await getSettings();
  const range = resolveRange(sp.range, todayIn(user.timezone), settings.weekStartsOn, sp.from, sp.to, settings.fiscalYearStartMonth);
  const filters = { ...parseFilters(sp, range), holidaysUntil: sp.upcoming === "1" ? undefined : todayIn(user.timezone) };
  const fmtH = (h: number) => formatHours(h, settings.timeFormat === "decimal" ? "decimal" : "hhmm");
  return { user, settings, range, filters, fmtH, labels: await filterLabels(filters), currency: settings.currency };
}

/** Builds a query string from the current params with some changed or removed. */
export function qs(sp: SP, changes: Record<string, string | null | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...sp, ...changes })) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** Exports are recorded for accountants too, who have no user to record them against. */
export const auditExport = (who: Reader, kind: string, after: Record<string, unknown>) => audit(who.accountant ? null : who.id, "export", "Report", kind, null, who.accountant ? { ...after, accountant: who.accountant } : after);
