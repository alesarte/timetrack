"use client";
import { ActionForm, Field } from "@/components/action-form";
import { saveSettings } from "../actions";

type S = {
  companyName: string; companyAddress: string | null; taxRegistrationNumber: string | null; nextInvoiceNumber: number; leaveYearStartMonth: number; firstPayday: string; holidayHoursFrom: string; currency: string; weekStartsOn: number; timeFormat: string;
  requireTimesheetApproval: boolean; lockApprovedTime: boolean; invoicePrefix: string;
  defaultTaxName: string; defaultTaxPercent: number; defaultTax2Name: string | null; defaultTax2Percent: number | null;
  defaultPaymentTermDays: number; invoiceFooter: string | null;
};

export function SettingsForm({ s }: { s: S }) {
  return (
    <ActionForm action={saveSettings} submitLabel="Save settings" successMessage="Settings saved." className="max-w-2xl">
      <div className="card space-y-4 p-5">
        <h2 className="font-bold">Company</h2>
        <Field label="Company name"><input name="companyName" className="input" defaultValue={s.companyName} /></Field>
        <Field label="Address (printed on invoices)"><textarea name="companyAddress" rows={3} className="input" defaultValue={s.companyAddress ?? ""} /></Field>
        <Field label="GST/HST registration number (printed on invoices)"><input name="taxRegistrationNumber" className="input" defaultValue={s.taxRegistrationNumber ?? ""} placeholder="123456789 RT0001" /></Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Currency">
            <select name="currency" className="input" defaultValue={s.currency}>{["CAD", "USD", "EUR", "GBP"].map((c) => <option key={c}>{c}</option>)}</select>
          </Field>
          <Field label="Week starts on">
            <select name="weekStartsOn" className="input" defaultValue={String(s.weekStartsOn)}><option value="1">Monday</option><option value="0">Sunday</option></select>
          </Field>
          <Field label="Show hours as">
            <select name="timeFormat" className="input" defaultValue={s.timeFormat}><option value="hours_minutes">1:30</option><option value="decimal">1.50</option></select>
          </Field>
        </div>
      </div>
      <div className="card mt-5 space-y-3 p-5">
        <h2 className="font-bold">Timesheets</h2>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="requireTimesheetApproval" defaultChecked={s.requireTimesheetApproval} /> Submitted weeks need a manager&apos;s approval</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="lockApprovedTime" defaultChecked={s.lockApprovedTime} /> Lock time once it&apos;s approved</label>
      </div>
      <div className="card mt-5 space-y-4 p-5">
        <h2 className="font-bold">Time off</h2>
        <Field label="Leave year starts on the 1st of" hint="Vacation is earned and carried over by this year. Changing it recalculates everyone's balance.">
          <select name="leaveYearStartMonth" className="input max-w-56" defaultValue={String(s.leaveYearStartMonth)}>
            {["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </Field>
        <Field label="A payday" hint="Any one of them. Vacation is added every two weeks, on payday."><input type="date" name="firstPayday" className="input max-w-56" defaultValue={s.firstPayday} /></Field>
        <Field label="Fill in holiday hours from" hint="Earlier holidays show with no hours, because they were recorded by hand. Set this so none are counted twice."><input type="date" name="holidayHoursFrom" className="input max-w-56" defaultValue={s.holidayHoursFrom} /></Field>
      </div>
      <div className="card mt-5 space-y-4 p-5">
        <h2 className="font-bold">Invoices</h2>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Invoice number prefix"><input name="invoicePrefix" className="input" defaultValue={s.invoicePrefix} /></Field>
          <Field label="Next invoice number" hint="Set this after importing old invoices so numbering carries on."><input name="nextInvoiceNumber" inputMode="numeric" className="input" defaultValue={s.nextInvoiceNumber} /></Field>
          <Field label="Payment due (days)"><input name="defaultPaymentTermDays" inputMode="numeric" className="input" defaultValue={s.defaultPaymentTermDays} /></Field>
          <Field label="Tax name"><input name="defaultTaxName" className="input" defaultValue={s.defaultTaxName} /></Field>
          <Field label="Tax %"><input name="defaultTaxPercent" inputMode="decimal" className="input" defaultValue={s.defaultTaxPercent} /></Field>
          <Field label="Second tax name (optional)"><input name="defaultTax2Name" className="input" defaultValue={s.defaultTax2Name ?? ""} /></Field>
          <Field label="Second tax %"><input name="defaultTax2Percent" inputMode="decimal" className="input" defaultValue={s.defaultTax2Percent ?? ""} /></Field>
        </div>
        <Field label="Invoice footer"><textarea name="invoiceFooter" rows={3} className="input" defaultValue={s.invoiceFooter ?? ""} /></Field>
      </div>
    </ActionForm>
  );
}
