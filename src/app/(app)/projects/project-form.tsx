"use client";
import { useState } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { saveProject } from "./actions";

export type ProjectFormData = {
  id: string | null;
  clientId: string; name: string; code: string; startsOn: string; endsOn: string; notes: string;
  type: "tm" | "fixed" | "nonbillable"; fee: string; billBy: string; hourlyRate: string;
  budgetBy: string; budget: string; budgetIsMonthly: boolean; notifyWhenOverBudget: boolean; overBudgetNotifyPercent: string;
  showBudgetToAll: boolean; isActive: boolean;
  tasks: { id: string; name: string; on: boolean; billable: boolean; rate: string; budget: string }[];
  users: { id: string; name: string; on: boolean; pm: boolean; rate: string; budget: string; defaultRate: string }[];
};

export function ProjectForm({ p, clients }: { p: ProjectFormData; clients: { id: string; name: string }[] }) {
  const [type, setType] = useState(p.type);
  const [billBy, setBillBy] = useState(p.billBy);
  const [budgetBy, setBudgetBy] = useState(p.budgetBy);
  const billable = type !== "nonbillable";

  return (
    <ActionForm action={saveProject.bind(null, p.id)} submitLabel={p.id ? "Save project" : "Create project"} className="max-w-4xl space-y-5">
      <section className="card grid gap-4 p-5 sm:grid-cols-2">
        <Field label="Client">
          <select name="clientId" className="input" defaultValue={p.clientId} required>
            <option value="">Choose a client…</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-[1fr_120px] gap-3">
          <Field label="Project name"><input name="name" required className="input" defaultValue={p.name} /></Field>
          <Field label="Code"><input name="code" className="input" defaultValue={p.code} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Starts on"><input type="date" name="startsOn" className="input" defaultValue={p.startsOn} /></Field>
          <Field label="Ends on"><input type="date" name="endsOn" className="input" defaultValue={p.endsOn} /></Field>
        </div>
        <Field label="Notes"><textarea name="notes" rows={2} className="input" defaultValue={p.notes} /></Field>
        {p.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={p.isActive} /> Active (untick to archive)</label>}
      </section>

      <section className="card space-y-4 p-5">
        <h2 className="font-bold">Project type</h2>
        <div className="grid gap-2 sm:grid-cols-3">
          {([["tm", "Time & materials", "Bill by the hour"], ["fixed", "Fixed fee", "One agreed price"], ["nonbillable", "Non-billable", "Internal work"]] as const).map(([v, label, sub]) => (
            <label key={v} className={`cursor-pointer rounded-md border p-3 text-sm ${type === v ? "border-brand-500 bg-brand-50" : "border-slate-300"}`}>
              <input type="radio" name="type" value={v} checked={type === v} onChange={() => setType(v)} className="mr-2" />
              <span className="font-semibold">{label}</span>
              <span className="block pl-5 text-xs text-slate-500">{sub}</span>
            </label>
          ))}
        </div>
        {type === "fixed" && <Field label="Project fee" className="max-w-xs"><input name="fee" inputMode="decimal" className="input" defaultValue={p.fee} /></Field>}
        {billable && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Billable rates" hint="Rates are copied onto each time entry when it's saved.">
              <select name="billBy" className="input" value={billBy} onChange={(e) => setBillBy(e.target.value)}>
                <option value="PROJECT">Project hourly rate</option>
                <option value="TASKS">Task hourly rate</option>
                <option value="PEOPLE">Person hourly rate</option>
                <option value="NONE">No billable rate</option>
              </select>
            </Field>
            {billBy === "PROJECT" && <Field label="Hourly rate"><input name="hourlyRate" inputMode="decimal" className="input" defaultValue={p.hourlyRate} /></Field>}
          </div>
        )}
        {p.id && billable && (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="applyRates" /> Apply rate changes to time that hasn&apos;t been invoiced yet</label>
        )}
      </section>

      <section className="card space-y-4 p-5">
        <h2 className="font-bold">Budget</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Budget type">
            <select name="budgetBy" className="input" value={budgetBy} onChange={(e) => setBudgetBy(e.target.value)}>
              <option value="NONE">No budget</option>
              <option value="PROJECT_HOURS">Total project hours</option>
              {billable && <option value="PROJECT_FEES">Total project fees</option>}
              <option value="TASK_HOURS">Hours per task</option>
              {billable && <option value="TASK_FEES">Fees per task</option>}
              <option value="PERSON_HOURS">Hours per person</option>
            </select>
          </Field>
          {(budgetBy === "PROJECT_HOURS" || budgetBy === "PROJECT_FEES") && (
            <Field label={budgetBy === "PROJECT_HOURS" ? "Budget (hours)" : "Budget ($)"}><input name="budget" inputMode="decimal" className="input" defaultValue={p.budget} /></Field>
          )}
        </div>
        {budgetBy !== "NONE" && (
          <div className="space-y-2 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" name="budgetIsMonthly" defaultChecked={p.budgetIsMonthly} /> Budget resets every month</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="showBudgetToAll" defaultChecked={p.showBudgetToAll} /> Show budget to everyone on the project</label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="notifyWhenOverBudget" defaultChecked={p.notifyWhenOverBudget} /> Alert project managers at
              <input name="overBudgetNotifyPercent" inputMode="decimal" className="input w-16 py-1" defaultValue={p.overBudgetNotifyPercent} />% of budget
            </label>
          </div>
        )}
      </section>

      <section className="card overflow-hidden">
        <h2 className="px-5 pt-5 font-bold">Tasks</h2>
        <table className="mt-3 w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="px-5 py-2">Task</th><th className="px-3 py-2">Billable</th>
              {billBy === "TASKS" && billable && <th className="px-3 py-2">Hourly rate</th>}
              {(budgetBy === "TASK_HOURS" || budgetBy === "TASK_FEES") && <th className="px-3 py-2">Budget {budgetBy === "TASK_HOURS" ? "(hours)" : "($)"}</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {p.tasks.map((t) => (
              <tr key={t.id}>
                <td className="px-5 py-2"><label className="flex items-center gap-2"><input type="checkbox" name={`task.${t.id}.on`} defaultChecked={t.on} /> {t.name}</label></td>
                <td className="px-3 py-2"><input type="checkbox" name={`task.${t.id}.billable`} defaultChecked={t.billable} disabled={!billable} aria-label="Billable" /></td>
                {billBy === "TASKS" && billable && <td className="px-3 py-2"><input name={`task.${t.id}.rate`} inputMode="decimal" className="input w-28 py-1" defaultValue={t.rate} /></td>}
                {(budgetBy === "TASK_HOURS" || budgetBy === "TASK_FEES") && <td className="px-3 py-2"><input name={`task.${t.id}.budget`} inputMode="decimal" className="input w-28 py-1" defaultValue={t.budget} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card overflow-hidden">
        <h2 className="px-5 pt-5 font-bold">Team</h2>
        <table className="mt-3 w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="px-5 py-2">Person</th><th className="px-3 py-2">Project manager</th>
              {billBy === "PEOPLE" && billable && <th className="px-3 py-2">Hourly rate</th>}
              {budgetBy === "PERSON_HOURS" && <th className="px-3 py-2">Budget (hours)</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {p.users.map((u) => (
              <tr key={u.id}>
                <td className="px-5 py-2"><label className="flex items-center gap-2"><input type="checkbox" name={`user.${u.id}.on`} defaultChecked={u.on} /> {u.name}</label></td>
                <td className="px-3 py-2"><input type="checkbox" name={`user.${u.id}.pm`} defaultChecked={u.pm} aria-label="Project manager" /></td>
                {billBy === "PEOPLE" && billable && <td className="px-3 py-2"><input name={`user.${u.id}.rate`} inputMode="decimal" className="input w-28 py-1" defaultValue={u.rate} placeholder={u.defaultRate} /></td>}
                {budgetBy === "PERSON_HOURS" && <td className="px-3 py-2"><input name={`user.${u.id}.budget`} inputMode="decimal" className="input w-28 py-1" defaultValue={u.budget} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </ActionForm>
  );
}
