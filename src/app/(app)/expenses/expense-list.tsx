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
import { isChoice, keyOf, outcome, settled, type Query } from "@/lib/expense-check/core";
import { checkMileageRate, saveExpense, deleteExpense } from "./actions";
import { submitWeek, withdrawWeek } from "../time/actions";

type Category = { id: string; name: string; unitName: string | null; unitPrice: number | null; rates: DatedRate[]; used: Record<string, number> };
type Expense = {
  id: string; date: string; projectId: string; project: string; categoryId: string; category: string; notes: string | null;
  units: number | null; totalCost: number; isBillable: boolean; isReimbursable: boolean; status: string; unchecked: boolean; confirmed: string[]; hasReceipt: boolean; receiptName: string | null; locked: boolean;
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
      {p.submissionStatus === "REJECTED" && <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">This week was sent back. Fix it and resubmit from Time or here.</p>}
      {p.submissionStatus === "SUBMITTED" && <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">This week is submitted and waiting for approval.</p>}

      {editing ? (
        <ExpenseForm key={editing === "new" ? "new" : editing.id} expense={editing === "new" ? null : editing} {...p} onDone={closeForm} />
      ) : (
        <button className="btn-go mb-5" onClick={() => setEditing("new")} disabled={p.projects.length === 0}><Icon name="plus" className="h-[18px] w-[18px]" />Track expense</button>
      )}
      {p.projects.length === 0 && <p className="mb-4 text-sm text-amber-700">You are not assigned to any active projects yet.</p>}
      {error && <p className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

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
                {e.unchecked && !e.locked && <Badge tone="red">To check</Badge>}
                {e.status !== "UNSUBMITTED" && <Badge tone={e.status === "APPROVED" ? "green" : e.status === "REJECTED" ? "red" : "slate"}><span className="capitalize">{e.status.toLowerCase()}</span></Badge>}
              </div>
            </div>
            <div className="w-28 text-right text-lg font-semibold tabular-nums">{money(e.totalCost)}</div>
            {!e.locked && (
              <>
                <button className={e.unchecked ? "btn-primary" : "btn-secondary"} onClick={() => setEditing(e)}>{e.unchecked ? "Check" : "Edit"}</button>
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
          ) : p.expenses.some((e) => e.unchecked && !e.locked) ? (
            <p className="text-sm text-slate-600">Check the expenses marked “To check” before you submit this week.</p>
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
  // Neither choice is filled in on a new expense, so each one is a decision.
  const [billable, setBillable] = useState<boolean | null>(e ? e.isBillable : null);
  const [reimburse, setReimburse] = useState<boolean | null>(e ? e.isReimbursable : null);
  const [asked, setAsked] = useState<{ questions: Query[]; seen: string }>({ questions: [], seen: "" });
  const [kept, setKept] = useState<Query[]>([]);
  const [date, setDate] = useState(e?.date ?? props.today);
  const [picked, setPicked] = useState<Picked | null>(e ? { kind: "project", projectId: e.projectId, taskId: "" } : props.projects.length === 1 ? { kind: "project", projectId: props.projects[0].id, taskId: "" } : null);
  const rate = cat ? rateOn(date, cat.rates, cat.unitPrice) : null;
  const before = Math.max(0, (cat?.used[date.slice(0, 4)] ?? 0) - (e && e.categoryId === cat?.id && e.date.slice(0, 4) === date.slice(0, 4) ? e.units ?? 0 : 0));
  const cost = rate && Number(units) > 0 ? costOf(Number(units), before, rate) : null;
  const lower = Boolean(rate?.tierUnits && before + Number(units) > rate.tierUnits);
  const action = async (prev: Parameters<typeof saveExpense>[1], fd: FormData) => {
    if (open.length) return { error: "Answer each question above, then save." };
    fd.set("confirmed", JSON.stringify(kept)); fd.set("seen", asked.seen);
    const r = await saveExpense(e?.id ?? null, prev, fd);
    if (r?.ok) props.onDone();
    if (!r?.questions) return r;
    setAsked({ questions: r.questions, seen: r.seen ?? "" });
    return undefined;
  };
  const value = (q: Query) => (q.about === "billable" ? billable : reimburse);
  // Changing the choice settles a question as well as answering it does.
  const open = asked.questions.filter((q) => !kept.some((k) => keyOf(k) === keyOf(q)) && !(isChoice(q.about) && value(q) !== q.now));
  const keep = (q: Query) => setKept([...kept, q]);
  const choose = (about: string, v: boolean) => (about === "billable" ? setBillable(v) : setReimburse(v));
  const project = props.projects.find((x) => picked?.kind === "project" && x.id === picked.projectId);
  // A question about the details goes once they change. Saving looks at the new ones.
  const changed = (...about: Query["about"][]) => {
    if (!asked.questions.length && !kept.length) return;
    setAsked({ ...asked, questions: asked.questions.filter((q) => !about.includes(q.about)) }); setKept(kept.filter((q) => !about.includes(q.about)));
  };
  return (
    <div className="card mb-5 p-5">
      <h2 className="mb-4 text-lg font-bold">{e ? "Edit expense" : "New expense"}</h2>
      <ActionForm action={action} submitLabel={e ? (e.unchecked ? "Confirm expense" : "Update expense") : "Save expense"}
        extraButtons={<button type="button" className="btn-secondary" onClick={props.onDone}>Cancel</button>}
        className="grid gap-4 sm:grid-cols-2">
        <Field label="Date"><input type="date" name="date" required className="input" value={date} onChange={(ev) => { setDate(ev.target.value); changed("date", "duplicate"); }} /></Field>
        <Field label="Project">
          <input type="hidden" name="projectId" value={picked?.kind === "project" ? picked.projectId : ""} />
          <ProjectField title={e ? "Change project" : "New expense"} projects={props.projects} tasks={false} startOpen={!picked} value={picked} onChange={(v) => { setPicked(v); changed("project", "billable"); }} />
        </Field>
        <Field label="Category">
          <select name="categoryId" className="input" value={categoryId} onChange={(ev) => { setCategoryId(ev.target.value); changed("category", "billable", "reimbursable", "duplicate", "receipt", "amount"); }}>
            {props.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        {rate && cat ? (
          <Field key="units" label={`${cat.unitName ?? "Units"} at ${money(rate.unitPrice)}`} hint={cost === null ? undefined : `= ${money(cost)}${lower ? `, with the part over ${rate.tierUnits!.toLocaleString("en-CA")} this year at ${money(rate.priceAfter!)}` : ""}`}>
            <input name="units" inputMode="decimal" className="input" value={units} onChange={(ev) => { setUnits(ev.target.value); changed("amount", "duplicate"); }} />
          </Field>
        ) : (
          <Field key="amount" label="Amount ($, including tax)"><input name="totalCost" inputMode="decimal" required className="input" defaultValue={e?.totalCost ?? ""} onChange={() => changed("amount", "duplicate")} /></Field>
        )}
        <Field label="Notes" className="sm:col-span-2"><input name="notes" className="input" placeholder="What it was for" defaultValue={e?.notes ?? ""} onChange={() => changed("notes", "other")} /></Field>
        <Field label="Receipt" hint="PDF or photo, up to 10 MB.">
          <input type="file" name="receipt" accept="application/pdf,image/*" className="file-input" onChange={() => changed("receipt")} />
          {e?.hasReceipt && <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" name="removeReceipt" /> Remove current receipt ({e.receiptName})</label>}
        </Field>
        <div className="space-y-4">
          {project?.isBillable === false
            ? <p className="text-sm text-slate-600">This project isn’t charged to a client, so this expense won’t be either.</p>
            : <YesNo name="isBillable" question="Does the client pay for this?" value={billable} onChange={setBillable} yes="Yes, add it to an invoice" no="No" />}
          {props.reimbursement && <YesNo name="isReimbursable" question="Do you need to be paid back?" value={reimburse} onChange={setReimburse} yes="Yes, I used my own money" no="No, or the company paid" />}
        </div>
        {asked.questions.length > 0 && (
          <section role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 sm:col-span-2">
            <h3 className="font-semibold text-amber-800">{open.length ? "Please check before saving" : "All checked. You can save now."}</h3>
            <ul className="divide-y divide-amber-200">
              {asked.questions.map((q) => {
                const done = !open.includes(q);
                return (
                  <li key={keyOf(q)} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 last:pb-0">
                    <p className="min-w-0 flex-1 basis-72 text-sm text-slate-800">{q.ask}</p>
                    {done ? <span className="flex items-center gap-1.5 text-sm font-medium text-slate-700"><Icon name="check" className="h-[18px] w-[18px]" />{isChoice(q.about) ? outcome(q.about, value(q)!) : settled(q.about)}</span>
                      : isChoice(q.about) ? <span className="flex flex-wrap gap-2">{[true, false].map((v) => <button key={String(v)} type="button" className="btn-secondary" onClick={() => (v === q.now ? keep(q) : choose(q.about, v))}>{outcome(q.about, v)}</button>)}</span>
                        : <button type="button" className="btn-secondary" onClick={() => keep(q)}>{settled(q.about)}</button>}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </ActionForm>
    </div>
  );
}

function YesNo(p: { name: string; question: string; yes: string; no: string; value: boolean | null; onChange: (v: boolean) => void }) {
  return (
    <fieldset>
      <legend className="label">{p.question}</legend>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {[true, false].map((v) => (
          <label key={String(v)} className="flex items-center gap-2 text-sm"><input type="radio" name={p.name} value={v ? "yes" : "no"} required checked={p.value === v} onChange={() => p.onChange(v)} />{v ? p.yes : p.no}</label>
        ))}
      </div>
    </fieldset>
  );
}
