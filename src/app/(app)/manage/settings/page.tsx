import { cookies } from "next/headers";
import { requireRole } from "@/lib/authz";
import { Appearance } from "@/components/appearance";
import { getSettings } from "@/lib/data/settings";
import { toISODate } from "@/lib/time";
import { SettingsForm } from "./settings-form";

export const metadata = { title: "Preferences" };

export default async function SettingsPage() {
  await requireRole("ADMIN");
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
    </div>
  );
}
