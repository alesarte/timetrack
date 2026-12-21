"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ActionForm, Field } from "@/components/action-form";
import { money } from "@/components/ui";
import { formatDateLong } from "@/lib/time";
import { markSent, returnToDraft, closeInvoice, reopenInvoice, deleteInvoice, recordPayment, deletePayment } from "../actions";

type Result = { ok: boolean; error?: string };

export function InvoiceActions(p: { id: string; status: string; hasPayments: boolean; balance: number; currency: string; today: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const router = useRouter();
  const run = (fn: () => Promise<Result>, confirmText?: string, after?: () => void) => {
    if (confirmText && !confirm(confirmText)) return;
    start(async () => {
      const r = await fn();
      setError(r.ok ? null : r.error ?? "Failed.");
      if (r.ok) after?.();
    });
  };

  return (
    <div className="mb-5">
      <div className="flex flex-wrap gap-2">
        {p.status === "DRAFT" && (
          <>
            <Link href={`/invoices/${p.id}/edit`} className="btn-secondary">Edit</Link>
            <button className="btn-primary" disabled={pending} onClick={() => run(() => markSent(p.id), "Mark this invoice as sent? Its time and expenses will be locked.")}>Mark as sent</button>
          </>
        )}
        {p.status === "OPEN" && (
          <button className="btn-primary" disabled={pending} onClick={() => setPaying((v) => !v)}>Record payment</button>
        )}
        <a href={`/api/invoices/${p.id}/pdf`} target="_blank" rel="noopener" className="btn-secondary">Download PDF</a>
        <span className="ml-auto flex flex-wrap gap-2">
          {p.status === "OPEN" && !p.hasPayments && (
            <button className="btn-secondary" disabled={pending} onClick={() => run(() => returnToDraft(p.id), "Return this invoice to draft so it can be edited?")}>Return to draft</button>
          )}
          {p.status === "OPEN" && (
            <button className="btn-secondary" disabled={pending} onClick={() => run(() => closeInvoice(p.id), `Write off the ${money(p.balance, p.currency)} still owing? The invoice will be closed.`)}>Write off</button>
          )}
          {p.status === "CLOSED" && (
            <button className="btn-secondary" disabled={pending} onClick={() => run(() => reopenInvoice(p.id))}>Reopen</button>
          )}
          {p.status === "DRAFT" && (
            <button className="btn-danger-link" disabled={pending}
              onClick={() => run(() => deleteInvoice(p.id), "Delete this draft? Its time and expenses go back to uninvoiced.", () => router.push("/invoices"))}>Delete draft</button>
          )}
        </span>
      </div>
      {error && <p role="alert" className="mt-3 rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {paying && p.status === "OPEN" && (
        <div className="card mt-4 p-5">
          <h2 className="mb-3 font-bold">Record a payment</h2>
          <ActionForm action={recordPayment.bind(null, p.id)} submitLabel="Save payment" successMessage="Payment recorded." className="grid gap-3 sm:grid-cols-3">
            <Field label={`Amount (${p.currency})`}><input name="amount" inputMode="decimal" className="input" defaultValue={p.balance.toFixed(2)} required /></Field>
            <Field label="Date paid"><input type="date" name="paidDate" className="input" defaultValue={p.today} required /></Field>
            <Field label="Note (optional)"><input name="notes" className="input" placeholder="Cheque 1042, e-transfer…" maxLength={500} /></Field>
          </ActionForm>
        </div>
      )}
    </div>
  );
}

export function Payments(p: { invoiceId: string; status: string; currency: string; payments: { id: string; amount: number; date: string; notes: string | null }[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (p.payments.length === 0) return null;
  return (
    <div className="card mt-5">
      <h2 className="border-b border-slate-100 px-5 py-3 font-bold">Payments</h2>
      {error && <p className="m-3 rounded-md bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
      <ul className="divide-y divide-slate-100 text-sm">
        {p.payments.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
            <span>{formatDateLong(x.date)}</span>
            {x.notes && <span className="text-slate-500">{x.notes}</span>}
            <span className="ml-auto font-semibold tabular-nums">{money(x.amount, p.currency)}</span>
            {p.status !== "CLOSED" && (
              <button className="btn-danger-link" disabled={pending}
                onClick={() => confirm("Delete this payment?") && start(async () => { const r = await deletePayment(x.id); setError(r.ok ? null : r.error ?? "Failed."); })}>Delete</button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
