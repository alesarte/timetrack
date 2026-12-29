import { cookies } from "next/headers";
import { ClaudeCard } from "@/components/claude-card";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/authz";
import { Appearance } from "@/components/appearance";
import { getSettings } from "@/lib/data/settings";
import { formatMoment, toISODate } from "@/lib/time";
import { SettingsForm } from "./settings-form";

export const metadata = { title: "Preferences" };

export default async function SettingsPage() {
  const user = await requireRole("ADMIN");
  const grant = await db.connectorGrant.findFirst({ where: { userId: user.id, refreshExpiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
  const s = await getSettings();
  const theme = (await cookies()).get("tt-theme")?.value;
  return (
    <div className="max-w-3xl space-y-5">
      <SettingsForm s={{
        companyName: s.companyName, defaultTimezone: s.defaultTimezone, defaultCapacityHours: Number(s.defaultCapacityHours), fiscalYearStartMonth: s.fiscalYearStartMonth, weekStartsOn: s.weekStartsOn,
        currency: s.currency, dateFormat: s.dateFormat, clock24: s.clock24, timeFormat: s.timeFormat, currencyFormat: s.currencyFormat, numberFormat: s.numberFormat, navColor: s.navColor,
        requireTimesheetApproval: s.requireTimesheetApproval, lockApprovedTime: s.lockApprovedTime, managerSelfApproval: s.managerSelfApproval, requireNotes: s.requireNotes, roundMinutes: s.roundMinutes, roundUp: s.roundUp,
        deadlineEvery: s.deadlineEvery, deadlineHour: s.deadlineHour, autoLock: s.autoLock, lockAfterDays: s.lockAfterDays, autoSubmit: s.autoSubmit,
        remind: s.remind, remindBeforeHours: s.remindBeforeHours, remindAfterHours: s.remindAfterHours, remindWho: s.remindWho, remindPercent: s.remindPercent, remindEmail: s.remindEmail, remindInApp: s.remindInApp,
        allowReimbursement: s.allowReimbursement, notesForManagers: s.notesForManagers, budgetBillableOnly: s.budgetBillableOnly,
        leaveYearStartMonth: s.leaveYearStartMonth, firstPayday: s.firstPayday ? toISODate(s.firstPayday) : "", holidayHoursFrom: s.holidayHoursFrom ? toISODate(s.holidayHoursFrom) : "",
      }} />
      <Appearance saved={theme === "light" || theme === "dark" ? theme : "system"} />
      <ClaudeCard on={Boolean(grant)} address={`${(process.env.AUTH_URL ?? "").replace(/\/$/, "")}/api/mcp`} lastUsed={grant?.lastUsedAt ? formatMoment(grant.lastUsedAt, user.timezone) : null} />
    </div>
  );
}
