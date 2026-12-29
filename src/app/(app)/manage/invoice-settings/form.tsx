"use client";
import Link from "next/link";
import { useState } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { LABEL_NAMES, MESSAGE_KINDS, VARIABLES, type LabelKey, type Labels, type Message, type MessageKind } from "@/lib/invoice-text";
import { saveInvoiceSettings } from "../settings/actions";

type S = {
  companyAddress: string; taxRegistrationNumber: string; invoicePrefix: string; nextInvoiceNumber: number; defaultPaymentTermDays: number;
  defaultTaxName: string; defaultTaxPercent: number; defaultTax2Name: string; defaultTax2Percent: number | "";
  invoiceSubject: string; invoiceFooter: string; showTotalHours: boolean; invoiceApprovalWarnings: boolean; keepInvoicedOnDelete: boolean;
};

export function InvoiceSettingsForm({ s, labels, messages, from }: { s: S; labels: Labels; messages: Record<MessageKind, Message>; from: string | null }) {
  const [tab, setTab] = useState<MessageKind>("invoice");
  const tick = (name: string, on: boolean, text: string) => <label className="flex items-center gap-2 text-sm"><input type="checkbox" name={name} defaultChecked={on} /> {text}</label>;
  return (
    <ActionForm action={saveInvoiceSettings} submitLabel="Save invoice settings" savedMessage="Invoice settings saved." className="space-y-5">
      <section className="card space-y-4 p-5">
        <h2 className="font-bold">Company details on invoices</h2>
        <Field label="Address"><textarea name="companyAddress" rows={3} className="input" defaultValue={s.companyAddress} /></Field>
        <Field label="GST/HST registration number"><input name="taxRegistrationNumber" className="input max-w-md" defaultValue={s.taxRegistrationNumber} placeholder="123456789 RT0001" /></Field>
      </section>

      <section className="card space-y-4 p-5">
        <h2 className="font-bold">Starting values for new invoices</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Number prefix"><input name="invoicePrefix" className="input" defaultValue={s.invoicePrefix} /></Field>
          <Field label="Next number"><input name="nextInvoiceNumber" inputMode="numeric" className="input" defaultValue={s.nextInvoiceNumber} /></Field>
          <Field label="Payment due (days)" hint="0 means on receipt."><input name="defaultPaymentTermDays" inputMode="numeric" className="input" defaultValue={s.defaultPaymentTermDays} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Tax name"><input name="defaultTaxName" className="input" defaultValue={s.defaultTaxName} /></Field>
          <Field label="Tax %"><input name="defaultTaxPercent" inputMode="decimal" className="input" defaultValue={s.defaultTaxPercent} /></Field>
          <Field label="Second tax name"><input name="defaultTax2Name" className="input" defaultValue={s.defaultTax2Name} /></Field>
          <Field label="Second tax %"><input name="defaultTax2Percent" inputMode="decimal" className="input" defaultValue={s.defaultTax2Percent} /></Field>
        </div>
        <Field label="Subject"><input name="invoiceSubject" className="input" defaultValue={s.invoiceSubject} /></Field>
        <Field label="Notes"><textarea name="invoiceFooter" rows={3} className="input" defaultValue={s.invoiceFooter} /></Field>
        <div className="space-y-2.5">
          {tick("showTotalHours", s.showTotalHours, "Show total hours")}
          {tick("invoiceApprovalWarnings", s.invoiceApprovalWarnings, "Warn when time or expenses being invoiced aren't approved")}
          {tick("keepInvoicedOnDelete", s.keepInvoicedOnDelete, "Keep time and expenses marked as invoiced when their line is deleted")}
        </div>
      </section>

      <section className="card space-y-4 p-5">
        <h2 className="font-bold">Email messages</h2>
        <p className="text-sm text-slate-600">{from ? <>Sent from {from}. Recipients are chosen each time.</> : <>Add the mailbox to send from under <Link href="/manage/connections" className="font-medium text-brand-700 hover:underline">Connections</Link> first.</>}</p>
        <div role="tablist" className="flex gap-1 border-b border-slate-200">
          {(Object.keys(MESSAGE_KINDS) as MessageKind[]).map((k) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${tab === k ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500"}`} onClick={() => setTab(k)}>{MESSAGE_KINDS[k]}</button>)}
        </div>
        {(Object.keys(MESSAGE_KINDS) as MessageKind[]).map((k) => (
          <div key={k} hidden={tab !== k} className="space-y-4">
            <Field label="Subject"><input name={`subject.${k}`} aria-label={`${MESSAGE_KINDS[k]} subject`} className="input" defaultValue={messages[k].subject} /></Field>
            <Field label="Message"><textarea name={`body.${k}`} aria-label={`${MESSAGE_KINDS[k]} message`} rows={12} className="input" defaultValue={messages[k].body} /></Field>
          </div>
        ))}
        <details className="text-sm"><summary className="font-medium text-brand-700">Details you can insert</summary>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">{Object.entries(VARIABLES).map(([k, v]) => <div key={k} className="contents"><dt><code>%{k}%</code></dt><dd className="text-slate-600">{v}</dd></div>)}</dl></details>
      </section>

      <section className="card p-5">
        <h2 className="mb-1 font-bold">Wording on the invoice</h2>
        <p className="mb-4 text-sm text-slate-600">Clear a box to go back to the standard wording.</p>
        <div className="grid gap-3 sm:grid-cols-3">{(Object.keys(LABEL_NAMES) as LabelKey[]).map((k) => <Field key={k} label={LABEL_NAMES[k]}><input name={`label.${k}`} aria-label={LABEL_NAMES[k]} className="input" maxLength={60} defaultValue={labels[k]} /></Field>)}</div>
      </section>
    </ActionForm>
  );
}
