"use client";
import { useState } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { money } from "@/components/ui";
import { formatDate } from "@/lib/time";
import { recordPayment } from "../actions";

type I = { id: string; number: string; client: string; clientId: string; currency: string; due: string; balance: number };
const n = (v: string | undefined) => Number((v ?? "").replace(/[$,\s]/g, "")) || 0;

/** One payment for one client, shared out over the invoices it covers. */
export function PaymentForm({ invoices, today, start }: { invoices: I[]; today: string; start: string | null }) {
  const first = invoices.find((i) => i.id === start), key = (i: I) => `${i.clientId} ${i.currency}`;
  const [who, setWho] = useState(first ? key(first) : ""), [paid, setPaid] = useState<Record<string, string>>(first ? { [first.id]: first.balance.toFixed(2) } : {});
  const clients = [...new Map(invoices.map((i) => [key(i), i])).entries()].sort(([, a], [, b]) => a.client.localeCompare(b.client));
  const mine = invoices.filter((i) => key(i) === who), total = mine.reduce((s, i) => s + Math.round(n(paid[i.id]) * 100), 0) / 100;
  const set = (id: string, v: string | null) => setPaid((p) => { const next = { ...p }; if (v === null) delete next[id]; else next[id] = v; return next; });
  return (
    <ActionForm action={recordPayment} submitLabel="Save payment" successMessage="Payment recorded." className="card space-y-4 p-5">
      <Field label="Client"><select aria-label="Client" className="input max-w-md" value={who} onChange={(e) => { setWho(e.target.value); setPaid({}); }}><option value="" disabled>Choose a client</option>{clients.map(([k, i]) => <option key={k} value={k}>{i.client}{clients.filter(([, x]) => x.clientId === i.clientId).length > 1 ? ` (${i.currency})` : ""}</option>)}</select></Field>
      {mine.length > 0 && (
        <table className="w-full text-sm">
          <thead className="table-head text-left text-slate-500"><tr><th /><th className="py-2">Invoice</th><th>Due</th><th className="text-right">Owing</th><th className="w-40 pl-4">Paid</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{mine.map((i) => (
            <tr key={i.id}>
              <td className="w-8 py-2"><input type="checkbox" aria-label={`Invoice ${i.number}`} checked={i.id in paid} onChange={(e) => set(i.id, e.target.checked ? i.balance.toFixed(2) : null)} /></td>
              <td className="font-medium">{i.number}</td><td>{formatDate(i.due)}</td><td className="text-right tabular-nums">{money(i.balance, i.currency)}</td>
              <td className="pl-4">{i.id in paid && <input name={`amount.${i.id}`} aria-label={`Paid on ${i.number}`} inputMode="decimal" className="input text-right" value={paid[i.id]} onChange={(e) => set(i.id, e.target.value)} />}</td>
            </tr>
          ))}</tbody>
          <tfoot><tr className="font-bold"><td /><td className="py-2" colSpan={3}>Payment total</td><td className="pl-4 pr-3 text-right tabular-nums">{money(total, mine[0].currency)}</td></tr></tfoot>
        </table>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Date paid"><input type="date" name="paidDate" aria-label="Date paid" className="input" defaultValue={today} required /></Field>
        <Field label="Note (optional)"><input name="notes" aria-label="Note" className="input" placeholder="Cheque 1042, e-transfer" maxLength={500} /></Field>
      </div>
    </ActionForm>
  );
}
