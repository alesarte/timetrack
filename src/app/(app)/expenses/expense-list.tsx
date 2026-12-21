"use client";
import { useState, useTransition } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { formatDateShort } from "@/lib/time";
import { saveExpense, deleteExpense } from "./actions";
import { submitWeek, withdrawWeek } from "../time/actions";

type Category = { id: string; name: string; unitName: string | null; unitPrice: number | null };
type Expense = {
  id: string; date: string; projectId: string; project: string; categoryId: string; category: string; notes: string | null;
  units: number | null; totalCost: number; isBillable: boolean; status: string; hasReceipt: boolean; receiptName: string | null; locked: boolean;
};

export function ExpenseList(p: {
  today: string; weekStart: string; submissionStatus: string | null; hasUnsubmitted: boolean;
  projects: { id: string; label: string }[]; categories: Category[]; expenses: Expense[];
}) {
  const [editing, setEditing] = useState<Expense | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => { setError(null); const r = await fn(); if (!r.ok) setError(r.error ?? "Failed"); });

  return (
    <div>
      {p.submissionStatus === "REJECTED" && <p className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">This week was sent back. Fix it and resubmit from Time or here.</p>}
      {p.submissionStatus === "SUBMITTED" && <p className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">This week is submitted and waiting for approval.</p>}

      {editing ? (
        <ExpenseForm key={editing === "new" ? "new" : editing.id} expense={editing === "new" ? null : editing} {...p} onDone={() => setEditing(null)} />
      ) : (
        <button className="btn-go mb-5" onClick={() => setEditing("new")} disabled={p.projects.length === 0}>+ Track expense</button>
      )}
      {p.projects.length === 0 && <p className="mb-4 text-sm text-amber-700">You are not assigned to any active projects yet.</p>}
      {error && <p className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="card divide-y divide-slate-100">
        {p.expenses.length === 0 && <p className="p-10 text-center text-slate-500">No expenses this week.</p>}
        {p.expenses.map((e) => (
          <div key={e.id} className="flex items-center gap-4 px-5 py-3.5">
            <div className="w-16 text-sm text-slate-500">{formatDateShort(e.date)}</div>
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-slate-900">{e.project}</div>
              <div className="text-sm text-slate-600">
                {e.category}{e.units !== null && ` (${e.units})`}{e.notes && <span className="text-slate-500"> – {e.notes}</span>}
              </div>
              <div className="mt-0.5 flex gap-2 text-xs">
                {e.hasReceipt ? <a href={`/api/receipts/${e.id}`} target="_blank" rel="noopener" className="text-brand-700 hover:underline">📎 {e.receiptName ?? "Receipt"}</a> : <span className="text-slate-400">No receipt</span>}
                {!e.isBillable && <span className="text-slate-400">· Non-billable</span>}
                {e.status !== "UNSUBMITTED" && <span className="font-semibold uppercase text-slate-500">· {e.status.toLowerCase()}</span>}
              </div>
            </div>
            <div className="w-28 text-right text-lg font-semibold tabular-nums">${e.totalCost.toFixed(2)}</div>
            {!e.locked && (
              <>
                <button className="btn-secondary" onClick={() => setEditing(e)}>Edit</button>
                <button className="btn-danger-link" disabled={pending} onClick={() => confirm("Delete this expense?") && run(() => deleteExpense(e.id))}>Delete</button>
              </>
            )}
          </div>
        ))}
      </div>

      {(p.hasUnsubmitted || p.submissionStatus === "SUBMITTED") && (
        <div className="mt-5 flex justify-end">
          {p.submissionStatus === "SUBMITTED" && !p.hasUnsubmitted ? (
            <button className="btn-secondary" disabled={pending} onClick={() => run(() => withdrawWeek(p.weekStart))}>Withdraw submission</button>
          ) : (
            <button className="btn-primary" disabled={pending} onClick={() => confirm("Submit this week's time and expenses for approval?") && run(() => submitWeek(p.weekStart))}>Submit week for approval</button>
          )}
        </div>
      )}
    </div>
  );
}

function ExpenseForm(props: { expense: Expense | null; today: string; projects: { id: string; label: string }[]; categories: Category[]; onDone: () => void }) {
  const e = props.expense;
  const [categoryId, setCategoryId] = useState(e?.categoryId ?? props.categories[0]?.id ?? "");
  const cat = props.categories.find((c) => c.id === categoryId);
  const [units, setUnits] = useState(e?.units?.toString() ?? "");
  const action = async (prev: Parameters<typeof saveExpense>[1], fd: FormData) => {
    const r = await saveExpense(e?.id ?? null, prev, fd);
    if (r?.ok) props.onDone();
    return r;
  };
  return (
    <div className="card mb-5 p-5">
      <h2 className="mb-4 text-lg font-bold">{e ? "Edit expense" : "New expense"}</h2>
      <ActionForm action={action} submitLabel={e ? "Update expense" : "Save expense"}
        extraButtons={<button type="button" className="btn-secondary" onClick={props.onDone}>Cancel</button>}
        className="grid gap-4 sm:grid-cols-2">
        <Field label="Date"><input type="date" name="date" required className="input" defaultValue={e?.date ?? props.today} /></Field>
        <Field label="Project">
          <select name="projectId" className="input" defaultValue={e?.projectId}>{props.projects.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
        </Field>
        <Field label="Category">
          <select name="categoryId" className="input" value={categoryId} onChange={(ev) => setCategoryId(ev.target.value)}>
            {props.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        {cat?.unitPrice ? (
          <Field label={`${cat.unitName ?? "Units"} at $${cat.unitPrice}`} hint={units ? `= $${(Number(units) * cat.unitPrice).toFixed(2)}` : undefined}>
            <input name="units" inputMode="decimal" className="input" value={units} onChange={(ev) => setUnits(ev.target.value)} />
          </Field>
        ) : (
          <Field label="Amount ($, including tax)"><input name="totalCost" inputMode="decimal" required className="input" defaultValue={e?.totalCost ?? ""} /></Field>
        )}
        <Field label="Notes" className="sm:col-span-2"><input name="notes" className="input" defaultValue={e?.notes ?? ""} /></Field>
        <Field label="Receipt" hint="PDF or photo, up to 10 MB.">
          <input type="file" name="receipt" accept="application/pdf,image/*" className="block w-full text-sm" />
          {e?.hasReceipt && <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" name="removeReceipt" /> Remove current receipt ({e.receiptName})</label>}
        </Field>
        <label className="flex items-center gap-2 self-end text-sm"><input type="checkbox" name="isBillable" defaultChecked={e?.isBillable ?? true} /> Bill to client</label>
      </ActionForm>
    </div>
  );
}
