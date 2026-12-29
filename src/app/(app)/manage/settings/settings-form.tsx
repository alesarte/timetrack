"use client";
import { useState } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { CURRENCY_FORMATS, DATE_FORMATS, NAV_COLORS, NUMBER_FORMATS, clock } from "@/lib/display";
import { ROUNDING } from "@/lib/rounding";
import { MONTHS, ZONES } from "@/lib/choices";
import { savePreferences } from "./actions";

type S = {
  companyName: string; defaultTimezone: string; defaultCapacityHours: number; fiscalYearStartMonth: number; weekStartsOn: number;
  currency: string; dateFormat: string; clock24: boolean; timeFormat: string; currencyFormat: string; numberFormat: string; navColor: string;
  requireTimesheetApproval: boolean; lockApprovedTime: boolean; managerSelfApproval: boolean; requireNotes: boolean; roundMinutes: number; roundUp: boolean;
  deadlineEvery: string; deadlineHour: number; autoLock: boolean; lockAfterDays: number;
  remind: boolean; remindBeforeHours: number; remindAfterHours: number; remindWho: string; remindPercent: number; remindEmail: boolean; remindInApp: boolean;
  allowReimbursement: boolean; notesForManagers: boolean; budgetBillableOnly: boolean;
  leaveYearStartMonth: number; firstPayday: string; holidayHoursFrom: string;
};

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="card space-y-4 p-5"><h2 className="font-bold">{title}</h2>{children}</section>;
const Tick = ({ name, on, children, onChange, disabled }: { name: string; on: boolean; children: React.ReactNode; onChange?: (v: boolean) => void; disabled?: boolean }) => (
  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name={name} defaultChecked={on} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} /> {children}</label>
);
const Options = ({ from }: { from: Record<string, string> }) => <>{Object.entries(from).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</>;
const Months = () => <>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</>;

export function SettingsForm({ s }: { s: S }) {
  const [rounding, setRounding] = useState(s.roundMinutes);
  const [locks, setLocks] = useState(s.autoLock);
  const [remind, setRemind] = useState(s.remind);
  const [who, setWho] = useState(s.remindWho);
  const small = "input inline-block w-20 py-1.5 text-center";
  return (
    <ActionForm action={savePreferences} submitLabel="Save preferences" className="space-y-5" savedMessage="Preferences saved.">
      <Card title="Company">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Company name"><input name="companyName" className="input" defaultValue={s.companyName} /></Field>
          <Field label="Time zone" hint="Used for deadlines, and for new people."><select name="defaultTimezone" className="input" defaultValue={s.defaultTimezone}>{ZONES.map(([z, label]) => <option key={z} value={z}>{label}</option>)}</select></Field>
          <Field label="Fiscal year starts in" hint="Reports have This and Last fiscal year."><select name="fiscalYearStartMonth" className="input" defaultValue={s.fiscalYearStartMonth}><Months /></select></Field>
          <Field label="Week starts on"><select name="weekStartsOn" className="input" defaultValue={String(s.weekStartsOn)}><option value="1">Monday</option><option value="0">Sunday</option></select></Field>
          <Field label="Default weekly capacity (hours)" hint="For new people. Change it for one person under Team."><input name="defaultCapacityHours" inputMode="decimal" className="input" defaultValue={s.defaultCapacityHours} /></Field>
        </div>
      </Card>

      <Card title="Dates, times and money">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Date format"><select name="dateFormat" className="input" defaultValue={s.dateFormat}><Options from={DATE_FORMATS} /></select></Field>
          <Field label="Time format"><select name="clock24" className="input" defaultValue={s.clock24 ? "24" : "12"}><option value="12">12-hour (5:00 pm)</option><option value="24">24-hour (17:00)</option></select></Field>
          <Field label="Show hours as"><select name="timeFormat" className="input" defaultValue={s.timeFormat}><option value="hours_minutes">Hours and minutes (1:30)</option><option value="decimal">Decimal (1.50)</option></select></Field>
          <Field label="Currency"><select name="currency" className="input" defaultValue={s.currency}>{["CAD", "USD", "EUR", "GBP"].map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Currency format"><select name="currencyFormat" className="input" defaultValue={s.currencyFormat}><Options from={CURRENCY_FORMATS} /></select></Field>
          <Field label="Number format"><select name="numberFormat" className="input" defaultValue={s.numberFormat}><Options from={NUMBER_FORMATS} /></select></Field>
        </div>
      </Card>

      <Card title="Timesheets">
        <div className="space-y-2.5">
          <Tick name="requireTimesheetApproval" on={s.requireTimesheetApproval}>Submitted weeks need approval</Tick>
          <Tick name="lockApprovedTime" on={s.lockApprovedTime}>Lock time once it&apos;s approved</Tick>
          <Tick name="managerSelfApproval" on={s.managerSelfApproval}>Managers can approve their own weeks</Tick>
          <Tick name="requireNotes" on={s.requireNotes}>Every time entry needs a description</Tick>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Round time" hint="Applies to reports, project totals and invoices. Timesheets and payroll keep the exact time.">
            <select name="roundMinutes" className="input" value={rounding} onChange={(e) => setRounding(Number(e.target.value))}>{ROUNDING.map((m) => <option key={m} value={m}>{m ? `To ${m} minutes` : "No rounding"}</option>)}</select>
          </Field>
          {rounding > 0 && <Field label="Direction"><select name="roundUp" className="input" defaultValue={String(s.roundUp)}><option value="false">To the nearest</option><option value="true">Always up</option></select></Field>}
        </div>
      </Card>

      <Card title="Timesheet deadline">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Due on"><select name="deadlineEvery" className="input" defaultValue={s.deadlineEvery}><option value="month">The last day of the month</option><option value="week">The last day of the week</option></select></Field>
          <Field label="At"><select name="deadlineHour" className="input" defaultValue={s.deadlineHour}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{clock(h)}</option>)}</select></Field>
        </div>
        <Tick name="autoLock" on={s.autoLock} onChange={setLocks}>Lock timesheets after the deadline. Administrators can still change them.</Tick>
        {locks && (
          <div className="ml-7 space-y-3 text-sm">
            <label className="block">Lock them <input name="lockAfterDays" inputMode="numeric" className={small} defaultValue={s.lockAfterDays} /> days after the deadline</label>
            <p className="text-slate-600">Nothing is submitted automatically. People can still submit a locked week, but only an administrator can change it.</p>
          </div>
        )}
        <Tick name="remind" on={s.remind} onChange={setRemind}>Remind people about their timesheets</Tick>
        {remind && (
          <div className="ml-7 space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-2"><input aria-label="Hours before" name="remindBeforeHours" inputMode="numeric" className={small} defaultValue={s.remindBeforeHours} /> hours before the deadline, and <input aria-label="Hours after" name="remindAfterHours" inputMode="numeric" className={small} defaultValue={s.remindAfterHours} /> hours after it</div>
            <fieldset className="space-y-2"><legend className="mb-1 font-medium">Remind anyone who</legend>
              <label className="flex items-center gap-2"><input type="radio" name="remindWho" value="unsubmitted" checked={who === "unsubmitted"} onChange={() => setWho("unsubmitted")} /> hasn&apos;t submitted a finished week</label>
              <label className="flex items-center gap-2"><input type="radio" name="remindWho" value="capacity" checked={who === "capacity"} onChange={() => setWho("capacity")} /> has tracked less than <input aria-label="Percent of capacity" name="remindPercent" inputMode="numeric" className={small} defaultValue={s.remindPercent} />% of their capacity</label>
            </fieldset>
            <div className="flex flex-wrap gap-5"><Tick name="remindInApp" on={s.remindInApp}>In Timetrack</Tick><Tick name="remindEmail" on={s.remindEmail}>By email</Tick></div>
          </div>
        )}
      </Card>

      <Card title="Projects and expenses">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Project notes are seen by"><select name="notesForManagers" className="input" defaultValue={String(s.notesForManagers)}><option value="false">Administrators only</option><option value="true">Administrators and the project&apos;s managers</option></select></Field>
          <Field label="Hour budgets count"><select name="budgetBillableOnly" className="input" defaultValue={s.budgetBillableOnly ? "billable" : "all"}><option value="all">All hours</option><option value="billable">Billable hours only</option></select></Field>
        </div>
        <Tick name="allowReimbursement" on={s.allowReimbursement}>People can ask to be reimbursed for expenses</Tick>
      </Card>

      <Card title="Time off">
        <Field label="Leave year starts on the 1st of" hint="Vacation is earned and carried over by this year. Changing it recalculates everyone's balance."><select name="leaveYearStartMonth" className="input max-w-56" defaultValue={s.leaveYearStartMonth}><Months /></select></Field>
        <Field label="A payday" hint="Any one of them. Vacation is added every two weeks, on payday."><input type="date" name="firstPayday" className="input max-w-56" defaultValue={s.firstPayday} /></Field>
        <Field label="Fill in holiday hours from" hint="Earlier holidays show with no hours, because they were recorded by hand. Set this so none are counted twice."><input type="date" name="holidayHoursFrom" className="input max-w-56" defaultValue={s.holidayHoursFrom} /></Field>
      </Card>

      <Card title="Sidebar colour">
        <div className="flex flex-wrap gap-3">
          {Object.entries(NAV_COLORS).map(([k, [name, hex]]) => (
            <label key={k} className="cursor-pointer text-center text-[13px]"><input type="radio" name="navColor" value={k} defaultChecked={s.navColor === k} className="peer sr-only" />
              <span className="block h-11 w-16 rounded-lg ring-offset-2 ring-offset-surface peer-checked:ring-3 peer-checked:ring-glow peer-focus-visible:outline-3" style={{ background: hex }} />{name}</label>
          ))}
        </div>
      </Card>
    </ActionForm>
  );
}
