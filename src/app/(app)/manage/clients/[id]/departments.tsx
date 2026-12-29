"use client";
import { ActionForm, Field } from "@/components/action-form";
import { addDepartment, moveProjects, saveStandardTasks } from "../../actions";

type Named = { id: string; name: string };

export function DepartmentForm({ clientId, others }: { clientId: string; others: Named[] }) {
  return (
    <ActionForm action={addDepartment.bind(null, clientId)} submitLabel="Add department" successMessage="Department added." className="space-y-3">
      <Field label="Department name"><input name="department" aria-label="Department name" required maxLength={100} className="input" placeholder="Operations" /></Field>
      {others.length > 0 && (
        <Field label="Use a client you already have (optional)" hint="It keeps its projects, contacts, address and invoices.">
          <select name="existing" aria-label="Use a client you already have" className="input" defaultValue=""><option value="">No, start a new one</option>{others.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        </Field>
      )}
    </ActionForm>
  );
}

export function MoveProjects({ clientId, projects }: { clientId: string; projects: (Named & { from: string })[] }) {
  return (
    <details className="mt-4 border-t border-slate-100 pt-3">
      <summary className="cursor-pointer text-sm font-medium text-brand-700">Move projects here</summary>
      <ActionForm action={moveProjects.bind(null, clientId)} submitLabel="Move projects" successMessage="Moved." className="mt-3">
        <ul className="max-h-72 space-y-1.5 overflow-y-auto text-sm">
          {projects.map((p) => <li key={p.id}><label className="flex gap-2"><input type="checkbox" name="projectIds" value={p.id} /><span>{p.name} <span className="text-slate-500">from {p.from}</span></span></label></li>)}
        </ul>
        <p className="mt-3 text-xs text-slate-500">Time and expenses move with them. Invoices already made stay where they are.</p>
      </ActionForm>
    </details>
  );
}

export function StandardTasks({ clientId, tasks, departments }: { clientId: string; tasks: string[]; departments: boolean }) {
  return (
    <ActionForm action={saveStandardTasks.bind(null, clientId)} submitLabel="Save tasks" savedMessage="Saved." className="space-y-3">
      <Field label="One task on each line" hint="New names are added to your task list."><textarea name="tasks" aria-label="One task on each line" rows={Math.max(4, tasks.length + 1)} className="input" defaultValue={tasks.join("\n")} /></Field>
      <label className="flex gap-2 text-sm"><input type="checkbox" name="apply" /><span>Also use only these on this client&apos;s active projects{departments && ", in every department"}<span className="block text-xs text-slate-500">Other tasks are switched off for new time. Past time keeps the task it was logged to.</span></span></label>
    </ActionForm>
  );
}
