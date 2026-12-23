"use client";
import { Fragment, useRef, useState } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { money } from "@/components/ui";
import type { FeeStatus } from "@/lib/data/fees";
import { earned } from "@/lib/fees";
import { createInvoice } from "../actions";

type P = { id: string; name: string; isActive: boolean; hours: number; amount: number; expenses: number; fee: FeeStatus | null };

export function NewInvoiceForm(p: { clientId: string; currency: string; today: string; terms: number; approvalOn: boolean; projects: P[] }) {
  const [source, setSource] = useState<"tracked" | "blank">(p.projects.some((x) => x.amount || x.expenses || x.fee) ? "tracked" : "blank");
  const boxes = useRef<Record<string, HTMLInputElement | null>>({});
  const [period, setPeriod] = useState<"all" | "range">("all");
  const termOptions = [...new Set([0, 15, 30, 45, 60, p.terms])].sort((a, b) => a - b);

  return (
    <ActionForm action={createInvoice} submitLabel="Create invoice" className="space-y-5">
      <input type="hidden" name="clientId" value={p.clientId} />
      <div className="card space-y-3 p-5">
        <label className="flex items-start gap-2 text-sm">
          <input type="radio" name="source" value="tracked" checked={source === "tracked"} onChange={() => setSource("tracked")} className="mt-1" />
          <span><span className="font-semibold">From tracked time and expenses</span><br /><span className="text-slate-500">Bills uninvoiced billable time and expenses. They are locked once the invoice is sent.</span></span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="radio" name="source" value="blank" checked={source === "blank"} onChange={() => setSource("blank")} className="mt-1" />
          <span><span className="font-semibold">Blank invoice</span><br /><span className="text-slate-500">Type in the lines yourself, for fixed fees, retainers or products.</span></span>
        </label>
      </div>

      {source === "tracked" && (
        <>
          <div className="card p-5">
            <h2 className="mb-3 font-bold">Projects</h2>
            {p.projects.length === 0 ? <p className="text-sm text-slate-500">This client has no billable projects.</p> : (
              <table className="w-full text-sm">
                <thead className="text-left text-slate-500"><tr><th className="pb-2" /><th className="pb-2">Project</th><th className="pb-2 text-right">Uninvoiced time</th><th className="pb-2 text-right">Uninvoiced expenses</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {p.projects.map((x) => (
                    <Fragment key={x.id}><tr>
                      <td className="w-8 py-2"><input type="checkbox" name="projectIds" value={x.id} defaultChecked={Boolean(x.amount || x.expenses || (x.fee && x.fee.stages.some((s) => earned(s.value, s.percent) > s.invoiced)))} ref={(el) => { boxes.current[x.id] = el; }} aria-label={x.name} /></td>
                      <td className="py-2">{x.name}{!x.isActive && <span className="ml-1 text-xs text-slate-400">(archived)</span>}</td>
                      <td className="py-2 text-right tabular-nums">{x.fee ? "Fixed fee" : money(x.amount, p.currency)}</td>
                      <td className="py-2 text-right tabular-nums">{money(x.expenses, p.currency)}</td>
                    </tr>
                    {x.fee && <tr><td /><td colSpan={3} className="pb-4"><Stages fee={x.fee} currency={p.currency} onEdit={() => { const b = boxes.current[x.id]; if (b) b.checked = true; }} /></td></tr>}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="card space-y-4 p-5">
            <h2 className="font-bold">What to include</h2>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="radio" name="period" value="all" checked={period === "all"} onChange={() => setPeriod("all")} /> All uninvoiced</label>
              <label className="flex items-center gap-2"><input type="radio" name="period" value="range" checked={period === "range"} onChange={() => setPeriod("range")} /> Only work dated between…</label>
            </div>
            {period === "range" && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="From"><input type="date" name="from" className="input" required /></Field>
                <Field label="To"><input type="date" name="to" className="input" required defaultValue={p.today} /></Field>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Time">
                <select name="timeMode" className="input" defaultValue="task">
                  <option value="project">One line per project</option>
                  <option value="task">One line per task</option>
                  <option value="person">One line per person</option>
                  <option value="detailed">One line per time entry</option>
                  <option value="none">Don&apos;t include time</option>
                </select>
              </Field>
              <Field label="Expenses">
                <select name="expenseMode" className="input" defaultValue="category">
                  <option value="project">One line per project</option>
                  <option value="category">One line per category</option>
                  <option value="detailed">One line per expense</option>
                  <option value="none">Don&apos;t include expenses</option>
                </select>
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="approvedOnly" defaultChecked={p.approvalOn} /> Only approved time and expenses
            </label>
          </div>
        </>
      )}

      <div className="card grid gap-3 p-5 sm:grid-cols-3">
        <Field label="Issue date"><input type="date" name="issueDate" className="input" defaultValue={p.today} required /></Field>
        <Field label="Payment due">
          <select name="terms" className="input" defaultValue={String(p.terms)}>
            {termOptions.map((t) => <option key={t} value={t}>{t === 0 ? "On receipt" : `${t} days after issue`}</option>)}
          </select>
        </Field>
        <Field label="Subject (optional)"><input name="subject" className="input" maxLength={300} /></Field>
      </div>
    </ActionForm>
  );
}

/** Percent complete for each stage, showing what this invoice would bill. */
function Stages({ fee, currency, onEdit }: { fee: FeeStatus; currency: string; onEdit: () => void }) {
  const [percents, setPercents] = useState(() => fee.stages.map((s) => String(s.percent)));
  const bill = (i: number) => earned(fee.stages[i].value, Number(percents[i]) || 0) - fee.stages[i].invoiced;
  const total = fee.stages.reduce((sum, _, i) => sum + Math.max(0, bill(i)), 0);
  const cell = "px-2 py-1.5 text-right tabular-nums";
  return (
    <div className="overflow-x-auto rounded-md bg-slate-50 p-3">
      {fee.unmatched !== 0 && <p className="mb-2 text-amber-800">{money(fee.unmatched, currency)} was invoiced earlier without a stage. Match it on the project&apos;s page first, or it will be billed twice.</p>}
      <table className="w-full">
        <thead className="text-slate-500"><tr><th className="px-2 text-left font-medium">Stage</th><th className="px-2 text-right font-medium">Value</th><th className="px-2 text-right font-medium">% complete</th><th className="px-2 text-right font-medium">Invoiced before</th><th className="px-2 text-right font-medium">This invoice</th></tr></thead>
        <tbody>
          {fee.stages.map((s, i) => (
            <tr key={s.id}>
              <td className="px-2 py-1.5">{s.name}</td>
              <td className={cell}>{money(s.value, currency)}</td>
              <td className="px-2 py-1.5 text-right"><input name={`stage.${s.id}`} aria-label={`${s.name} percent complete`} inputMode="decimal" className="input ml-auto w-20 py-1 text-right" value={percents[i]} onChange={(e) => { onEdit(); setPercents(percents.map((x, j) => (j === i ? e.target.value : x))); }} /></td>
              <td className={cell}>{money(s.invoiced, currency)}</td>
              <td className={`${cell} font-semibold ${bill(i) < 0 ? "text-red-600" : ""}`}>{bill(i) < 0 ? "Over-billed" : money(bill(i), currency)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr className="font-semibold"><td className="px-2 pt-1.5" colSpan={4}>Left to bill after this invoice: {money(fee.remaining - total, currency)}</td><td className={`${cell} pt-1.5`}>{money(total, currency)}</td></tr></tfoot>
      </table>
    </div>
  );
}
