"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { Icon } from "@/components/icons";
import { Badge, money } from "@/components/ui";
import { formatDateShort } from "@/lib/time";
import { ProjectField, type Picked } from "@/components/project-picker";
import type { TrackableProject } from "@/lib/data/projects";
import { costOf, rateOn, type DatedRate } from "@/lib/mileage";
import { checkMileageRate, saveExpense, deleteExpense } from "./actions";
import { submitWeek, withdrawWeek } from "../time/actions";

type Category = { id: string; name: string; unitName: string | null; unitPrice: number | null; rates: DatedRate[]; used: Record<string, number> };
type Expense = {
  id: string; date: string; projectId: string; project: string; categoryId: string; category: string; notes: string | null;
  units: number | null; totalCost: number; isBillable: boolean; isReimbursable: boolean; status: string; hasReceipt: boolean; receiptName: string | null; locked: boolean;
};

export function ExpenseList(p: {
  openNew: boolean; today: string; weekStart: string; submissionStatus: string | null; hasUnsubmitted: boolean;
  projects: TrackableProject[]; categories: Category[]; expenses: Expense[]; rateMissing: boolean; reimbursement: boolean;
}) {
  useEffect(() => { if (p.rateMissing) void checkMileageRate(); }, [p.rateMissing]);
  const [editing, setEditing] = useState<Expense | "new" | null>(p.openNew && p.projects.length > 0 ? "new" : null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const closeForm = () => { setEditing(null); if (p.openNew) router.replace(`/expenses?week=${p.weekStart}`, { scroll: false }); };
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => { setError(null); const r = await fn(); if (!r.ok) setError(r.error ?? "Failed"); });

  return (
    <div>
      {p.submissionStatus === "REJECTED" && <p className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">This week was sent back. Fix it and resubmit from Time or here.</p>}
      {p.submissionStatus === "SUBMITTED" && <p className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">This week is submitted and waiting for approval.</p>}

      {editing ? (
        <ExpenseForm key={editing === "new" ? "new" : editing.id} expense={editing === "new" ? null : editing} {...p} onDone={closeForm} />
      ) : (
        <button className="btn-go mb-5" onClick={() => setEditing("new")} disabled={p.projects.length === 0}><Icon name="plus" className="h-[18px] w-[18px]" />Track expense</button>
      )}
      {p.projects.length === 0 && <p className="mb-4 text-sm text-amber-700">You are not assigned to any active projects yet.</p>}
      {error && <p className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="card divide-y divide-slate-100">
        {p.expenses.length === 0 && <p className="p-10 text-center text-slate-500">No expenses this week.</p>}
        {p.expenses.map((e) => (
          <div key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 sm:px-5">
            <div className="w-16 text-sm text-slate-500">{formatDateShort(e.date)}</div>
            <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
              <div className="font-semibold text-slate-900">{e.project}</div>
              <div className="text-sm text-slate-600">
                {e.category}{e.units !== null && ` (${e.units})`}{e.notes && <span className="text-slate-500"> – {e.notes}</span>}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px]">
                {e.hasReceipt ? <a href={`/api/receipts/${e.id}`} target="_blank" rel="noopener" className="text-brand-700 hover:underline"><Icon name="clip" className="mr-1 inline h-4 w-4" />{e.receiptName ?? "Receipt"}</a> : <span className="text-slate-400">No receipt</span>}
                <Badge>{e.isBillable ? "Billable" : "Not billable"}</Badge>
                {e.isReimbursable && <Badge tone="amber">Reimburse</Badge>}
                {e.status !== "UNSUBMITTED" && <Badge tone={e.status === "APPROVED" ? "green" : e.status === "REJECTED" ? "red" : "slate"}><span className="capitalize">{e.status.toLowerCase()}</span></Badge>}
              </div>
            </div>
            <div className="w-28 text-right text-lg font-semibold tabular-nums">{money(e.totalCost)}</div>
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

function ExpenseForm(props: { expense: Expense | null; today: string; projects: TrackableProject[]; categories: Category[]; reimbursement: boolean; onDone: () => void }) {
  const e = props.expense;
  const [categoryId, setCategoryId] = useState(e?.categoryId ?? props.categories[0]?.id ?? "");
  const cat = props.categories.find((c) => c.id === categoryId);
  const [units, setUnits] = useState(e?.units?.toString() ?? "");
  // Mileage and other per-unit categories are nearly always the person's own cost, so
  // reimbursement starts ticked for those until they choose for themselves.
  const [reimburse, setReimburse] = useState<boolean | null>(e ? e.isReimbursable : null);
  const [date, setDate] = useState(e?.date ?? props.today);
  const [picked, setPicked] = useState<Picked | null>(e ? { kind: "project", projectId: e.projectId, taskId: "" } : props.projects.length === 1 ? { kind: "project", projectId: props.projects[0].id, taskId: "" } : null);
  const rate = cat ? rateOn(date, cat.rates, cat.unitPrice) : null;
  const before = Math.max(0, (cat?.used[date.slice(0, 4)] ?? 0) - (e && e.categoryId === cat?.id && e.date.slice(0, 4) === date.slice(0, 4) ? e.units ?? 0 : 0));
  const cost = rate && Number(units) > 0 ? costOf(Number(units), before, rate) : null;
  const lower = Boolean(rate?.tierUnits && before + Number(units) > rate.tierUnits);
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
        <Field label="Date"><input type="date" name="date" required className="input" value={date} onChange={(ev) => setDate(ev.target.value)} /></Field>
        <Field label="Project">
          <input type="hidden" name="projectId" value={picked?.kind === "project" ? picked.projectId : ""} />
          <ProjectField title={e ? "Change project" : "New expense"} projects={props.projects} tasks={false} startOpen={!picked} value={picked} onChange={setPicked} />
        </Field>
        <Field label="Category">
          <select name="categoryId" className="input" value={categoryId} onChange={(ev) => setCategoryId(ev.target.value)}>
            {props.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        {rate && cat ? (
          <Field key="units" label={`${cat.unitName ?? "Units"} at ${money(rate.unitPrice)}`} hint={cost === null ? undefined : `= ${money(cost)}${lower ? `, with the part over ${rate.tierUnits!.toLocaleString("en-CA")} this year at ${money(rate.priceAfter!)}` : ""}`}>
            <input name="units" inputMode="decimal" className="input" value={units} onChange={(ev) => setUnits(ev.target.value)} />
          </Field>
        ) : (
          <Field key="amount" label="Amount ($, including tax)"><input name="totalCost" inputMode="decimal" required className="input" defaultValue={e?.totalCost ?? ""} /></Field>
        )}
        <Field label="Notes" className="sm:col-span-2"><input name="notes" className="input" defaultValue={e?.notes ?? ""} /></Field>
        <Field label="Receipt" hint="PDF or photo, up to 10 MB.">
          <input type="file" name="receipt" accept="application/pdf,image/*" className="file-input" />
          {e?.hasReceipt && <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" name="removeReceipt" /> Remove current receipt ({e.receiptName})</label>}
        </Field>
        <div className="space-y-3">
          <label className="flex items-start gap-2.5"><input type="checkbox" name="isBillable" className="mt-0.5" defaultChecked={e?.isBillable ?? true} />
            <span>This expense is billable<small className="block text-[13px] text-slate-500">The client pays for it on an invoice.</small></span></label>
          {props.reimbursement && <label className="flex items-start gap-2.5"><input type="checkbox" name="isReimbursable" className="mt-0.5" checked={reimburse ?? Boolean(rate)} onChange={(ev) => setReimburse(ev.target.checked)} />
            <span>Request reimbursement<small className="block text-[13px] text-slate-500">I paid with personal funds and need to be paid back.</small></span></label>}
        </div>
      </ActionForm>
    </div>
  );
}
