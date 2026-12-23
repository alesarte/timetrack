"use client";
import { useState } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { splitTasks } from "../../actions";

type Row = { id: string; task: string; code: string; name: string; hours: string };

export function SplitForm({ projectId, group, rows, tasks, suggested }: { projectId: string; group: string; rows: Row[]; tasks: { id: string; name: string }[]; suggested: string }) {
  const [on, setOn] = useState(() => new Set(rows.filter((r) => r.code).map((r) => r.id)));
  const toggle = (id: string) => { const n = new Set(on); if (!n.delete(id)) n.add(id); setOn(n); };
  return (
    <ActionForm action={splitTasks.bind(null, projectId)} submitLabel={`Create ${on.size} project${on.size === 1 ? "" : "s"}`} className="max-w-4xl space-y-5">
      <div className="card space-y-4 p-5">
        <p className="text-slate-600">Each ticked task becomes a small project with its own code, in one group. Rates and team are copied. Time that isn&apos;t invoiced moves with it. Invoiced time stays where it was billed.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Group name"><input name="groupName" required className="input" defaultValue={group} /></Field>
          <Field label="Task on the new projects" hint="Add more on each project later if you need them.">
            <select name="taskId" required className="input" defaultValue={suggested}><option value="">Choose a task…</option>{tasks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          </Field>
        </div>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500"><tr><th className="px-4 py-2.5" /><th className="px-3 py-2.5">Code</th><th className="px-3 py-2.5">Project name</th><th className="px-4 py-2.5 text-right">Hours to move</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.id} className={on.has(r.id) ? "" : "opacity-60"}>
                <td className="px-4 py-2"><input type="checkbox" name={`split.${r.id}`} aria-label={r.task} checked={on.has(r.id)} onChange={() => toggle(r.id)} /></td>
                <td className="px-3 py-2"><input name={`code.${r.id}`} aria-label={`Code for ${r.task}`} className="input w-40 py-1" maxLength={30} defaultValue={r.code} disabled={!on.has(r.id)} /></td>
                <td className="px-3 py-2"><input name={`name.${r.id}`} aria-label={`Name for ${r.task}`} className="input min-w-60 py-1" maxLength={200} defaultValue={r.name} disabled={!on.has(r.id)} /></td>
                <td className="px-4 py-2 text-right tabular-nums">{r.hours}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ActionForm>
  );
}
