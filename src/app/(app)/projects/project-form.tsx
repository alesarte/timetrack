"use client";
import { useState } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { money } from "@/lib/display";
import { saveProject } from "./actions";

export type StageRow = { id: string | null; name: string; value: string; percent: string };
/** Time already logged under a name that wasn't set up. Saving moves it here. */
export type ProposalInfo = { id: string; entries: number; hours: string; requestedBy: string; notes: string[]; similar: string | null };

export type ProjectFormData = {
  id: string | null;
  clientId: string; name: string; code: string; groupName: string; isGeneral: boolean; costShare: string; startsOn: string; endsOn: string; notes: string;
  type: "tm" | "fixed" | "nonbillable"; stages: StageRow[]; billBy: string; hourlyRate: string;
  budgetBy: string; budget: string; budgetIsMonthly: boolean; notifyWhenOverBudget: boolean; overBudgetNotifyPercent: string;
  showBudgetToAll: boolean;
  tasks: { id: string; name: string; clientId: string | null; on: boolean; billable: boolean; rate: string; budget: string }[];
  users: { id: string; name: string; on: boolean; pm: boolean; rate: string; budget: string; defaultRate: string }[];
};

export function ProjectForm({ p, clients, groups, proposal, showNotes = true }: { p: ProjectFormData; showNotes?: boolean; clients: { id: string; name: string; parentId: string | null; department: string | null; /** Its standard tasks. */ tasks: string[] | null }[]; groups: string[]; proposal?: ProposalInfo }) {
  const [clientId, setClientId] = useState(p.clientId), [general, setGeneral] = useState(p.isGeneral);
  const here = clients.find((c) => c.id === clientId), top = here?.parentId ?? clientId, departments = clients.filter((c) => c.parentId && c.parentId === top);
  const [stages, setStages] = useState<StageRow[]>(p.stages.length ? p.stages : [{ id: null, name: "Fixed fee", value: "", percent: "0" }]);
  const amount = (v: string) => Number(v.replace(/[$,\s]/g, "")) || 0;
  const fee = stages.reduce((sum, x) => sum + amount(x.value), 0);
  const setStage = (i: number, patch: Partial<StageRow>) => setStages(stages.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const [tasksOn, setTasksOn] = useState(() => new Set(p.tasks.filter((t) => t.on).map((t) => t.id)));
  // A new project starts with its client's standard tasks, if it has any.
  const choose = (id: string) => {
    setClientId(id);
    const usual = clients.find((c) => c.id === id)?.tasks, before = clients.find((c) => c.id === clientId)?.tasks;
    if (!p.id && usual && usual !== before && usual.join() !== before?.join()) setTasksOn(new Set(usual));
  };
  const [findTask, setFindTask] = useState("");
  const [allTasks, setAllTasks] = useState(false);
  // A company with many tasks sees the chosen ones first; the rest are a search away.
  const visible = (t: ProjectFormData["tasks"][number]) => {
    if (findTask) return t.name.toLowerCase().includes(findTask.toLowerCase()) && (!t.clientId || t.clientId === clientId || tasksOn.has(t.id));
    return tasksOn.has(t.id) || (allTasks && (!t.clientId || t.clientId === clientId));
  };
  const [type, setType] = useState(p.type);
  const [billBy, setBillBy] = useState(p.billBy);
  const [budgetBy, setBudgetBy] = useState(p.budgetBy);
  const billable = type !== "nonbillable";

  return (
    <ActionForm action={saveProject.bind(null, p.id)} submitLabel={p.id ? "Save project" : "Create project"} className="max-w-4xl space-y-5">
      {proposal && (
        <section className="rounded-md border border-amber-300 bg-amber-50 p-4 text-amber-900">
          <input type="hidden" name="proposalId" value={proposal.id} />
          <p className="font-semibold">{proposal.requestedBy} logged {proposal.hours} to this project ({proposal.entries} {proposal.entries === 1 ? "entry" : "entries"}). Creating it moves that time here.</p>
          {proposal.notes.length > 0 && <p className="mt-1 text-sm">Work described: {proposal.notes.join("; ")}</p>}
          <p className="mt-1 text-sm">{proposal.similar ? `The settings below are copied from ${proposal.similar}, the closest match. Check the client, rates, tasks and team.` : "No similar project was found, so choose the client, rates and tasks."}</p>
          <label className="label mt-3" htmlFor="proposalTask">Put the time under this task</label>
          <select id="proposalTask" name="proposalTaskId" className="input max-w-md bg-surface" required>
            {p.tasks.filter((t) => tasksOn.has(t.id)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </section>
      )}
      <section className="card grid gap-4 p-5 sm:grid-cols-2">
        <Field label="Client">
          <input type="hidden" name="clientId" value={clientId} />
          <select aria-label="Client" className="input" value={top} onChange={(e) => choose(e.target.value)} required>
            <option value="">Choose a client…</option>
            {clients.filter((c) => !c.parentId || !clients.some((x) => x.id === c.parentId)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-[1fr_150px] gap-3">
          <Field label="Project name"><input name="name" required className="input" defaultValue={p.name} /></Field>
          <Field label="Code or GL code"><input name="code" className="input" defaultValue={p.code} /></Field>
        </div>
        {departments.length > 0 && (
          <Field label="Department"><select aria-label="Department" className="input" value={here?.parentId ? clientId : ""} onChange={(e) => choose(e.target.value || top)}><option value="">No department</option>{departments.map((c) => <option key={c.id} value={c.id}>{c.department}</option>)}</select></Field>
        )}
        {p.groupName && <Field label="Group (optional)" hint="A heading these projects are listed under.">
          <input name="groupName" className="input" list="group-names" defaultValue={p.groupName} />
          <datalist id="group-names">{groups.map((g) => <option key={g} value={g} />)}</datalist>
        </Field>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Starts on"><input type="date" name="startsOn" className="input" defaultValue={p.startsOn} /></Field>
          <Field label="Ends on"><input type="date" name="endsOn" className="input" defaultValue={p.endsOn} /></Field>
        </div>
        {showNotes && <Field label="Notes"><textarea name="notes" rows={2} className="input" defaultValue={p.notes} /></Field>}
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
        {type === "fixed" && (
          <div>
            <input type="hidden" name="stages" value={JSON.stringify(stages)} />
            <p className="mb-2 text-sm text-slate-500">Split the fee into stages if you bill by percent complete. Invoices bill each stage up to its percent, less what was billed before. Hours are tracked against the budget below and never count as uninvoiced.</p>
            <table className="w-full max-w-2xl text-sm">
              <thead className="text-left text-slate-500"><tr><th className="pb-1.5">Stage</th><th className="w-36 pb-1.5">Value</th><th className="w-28 pb-1.5">% complete</th><th className="w-10" /></tr></thead>
              <tbody>
                {stages.map((x, i) => (
                  <tr key={i}>
                    <td className="pb-2 pr-2"><input aria-label={`Stage ${i + 1} name`} required className="input py-1.5" value={x.name} onChange={(e) => setStage(i, { name: e.target.value })} /></td>
                    <td className="pb-2 pr-2"><input aria-label={`Stage ${i + 1} value`} required inputMode="decimal" className="input py-1.5" value={x.value} onChange={(e) => setStage(i, { value: e.target.value })} /></td>
                    <td className="pb-2 pr-2"><input aria-label={`Stage ${i + 1} percent complete`} inputMode="decimal" className="input py-1.5" value={x.percent} onChange={(e) => setStage(i, { percent: e.target.value })} /></td>
                    <td className="pb-2">{stages.length > 1 && <button type="button" aria-label={`Remove stage ${i + 1}`} className="px-2 text-lg text-slate-500 hover:text-red-600" onClick={() => setStages(stages.filter((_, j) => j !== i))}>×</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex max-w-2xl items-center gap-4">
              <button type="button" className="btn-secondary" onClick={() => setStages([...stages, { id: null, name: "", value: "", percent: "0" }])}>+ Add stage</button>
              <span className="ml-auto pr-10 font-semibold tabular-nums">Total fee {money(fee)}</span>
            </div>
          </div>
        )}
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

      {billable && (
        <section className="card space-y-3 p-5">
          <h2 className="font-bold">Invoice breakdown</h2>
          <p className="text-sm text-slate-600">Invoices that cover several projects come with a breakdown by project and code. General work can be shared across the others.</p>
          <label className="flex gap-2 text-sm"><input type="checkbox" name="isGeneral" checked={general} onChange={(e) => setGeneral(e.target.checked)} /> <span>This is general work. Share it across the {here?.department ? "department" : "client"}&apos;s other projects.</span></label>
          {!general && <Field label="Consulting value ($, optional)" hint="Sets this project's part of the general work. A project worth twice as much takes twice as much. Without a value it takes none, unless no project has one, in which case hours are used." className="max-w-md"><input name="costShare" aria-label="Consulting value" inputMode="decimal" className="input" defaultValue={p.costShare} /></Field>}
        </section>
      )}

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 px-5 pt-5">
          <h2 className="font-bold">Tasks</h2>
          <input type="search" aria-label="Find a task to add" placeholder="Find a task to add" className="input ml-auto w-60 py-1.5" value={findTask} onChange={(e) => setFindTask(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />
          <button type="button" className="text-sm font-medium text-brand-700 hover:underline" onClick={() => { setFindTask(""); setAllTasks(!allTasks); }}>{allTasks ? "Show chosen only" : `Show all ${p.tasks.length}`}</button>
        </div>
        <p className="px-5 pt-1 text-sm text-slate-500">{tasksOn.size} chosen</p>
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
              <tr key={t.id} hidden={!visible(t)}>
                <td className="px-5 py-2"><label className="flex items-center gap-2"><input type="checkbox" name={`task.${t.id}.on`} checked={tasksOn.has(t.id)}
                  onChange={(e) => { const next = new Set(tasksOn); if (e.target.checked) next.add(t.id); else next.delete(t.id); setTasksOn(next); }} /> {t.name}</label></td>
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
