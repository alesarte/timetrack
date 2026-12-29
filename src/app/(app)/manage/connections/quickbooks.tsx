"use client";
import { useTransition } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { disconnectClaude } from "@/app/connect/actions";
import { disconnectQuickBooks, saveQuickBooks } from "./actions";

type Choice = { id: string; name: string };
export type QbSettings = { serviceItemId: string; expenseItemId: string; taxCodeId: string; taxCode2Id: string; noTaxCodeId: string; sendFrom: string };

export function QuickBooksForm({ s, items, codes, twoTaxes }: { s: QbSettings; items: Choice[]; codes: Choice[]; twoTaxes: boolean }) {
  const pick = (name: keyof QbSettings, label: string, from: Choice[], hint?: string) => (
    <Field label={label} hint={hint}><select name={name} aria-label={label} className="input" required={name !== "taxCode2Id"} defaultValue={s[name]}><option value="">Choose</option>{from.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
  );
  return (
    <ActionForm action={saveQuickBooks} submitLabel="Save QuickBooks choices" savedMessage="Saved." className="mt-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {pick("serviceItemId", "Item for time and services", items)}{pick("expenseItemId", "Item for expenses", items)}
        {pick("taxCodeId", "Tax code for taxed lines", codes)}{pick("noTaxCodeId", "Tax code for untaxed lines", codes)}
        {twoTaxes && pick("taxCode2Id", "Tax code for lines with both taxes", codes)}
        <Field label="Send invoices and payments dated from" hint="Anything earlier is never sent."><input type="date" name="sendFrom" aria-label="Send from" className="input" required defaultValue={s.sendFrom} /></Field>
      </div>
    </ActionForm>
  );
}
export function DisconnectQuickBooks() {
  const [pending, start] = useTransition();
  return <button type="button" className="btn-secondary" disabled={pending} onClick={() => confirm("Disconnect QuickBooks? Invoices already there stay there.") && start(() => disconnectQuickBooks())}>Disconnect</button>;
}
export function EndClaude({ userId }: { userId: string }) {
  const [pending, start] = useTransition();
  return <button type="button" className="btn-danger-link" disabled={pending} onClick={() => confirm("Disconnect this person's Claude?") && start(() => disconnectClaude(userId))}>Disconnect</button>;
}
