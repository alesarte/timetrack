"use client";
import { useState } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { moveTasks } from "../../actions";

type Named = { id: string; name: string };
type Row = { id: string; task: string; open: string; invoiced: string };

export function MoveForm(p: { projectId: string; project: string; client: string; homes: Named[]; others: Named[]; rows: Row[] }) {
  const [on, setOn] = useState(new Set<string>()), [to, setTo] = useState(""), [invoiced, setInvoiced] = useState(true);
  const toggle = (id: string) => { const n = new Set(on); if (!n.delete(id)) n.add(id); setOn(n); };
  return (
    <ActionForm action={moveTasks.bind(null, p.projectId)} submitLabel={`Move ${on.size} task${on.size === 1 ? "" : "s"}`} className="max-w-4xl space-y-5">
      <p className="max-w-3xl text-slate-600">The tasks keep their names and rates, and their time moves with them. Expenses stay in {p.project}, and invoices don&apos;t change.</p>

      <section className="card overflow-x-auto">
        <h2 className="px-5 pb-2 pt-5 font-bold">1. Tasks to move</h2>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500"><tr><th className="px-5 py-2.5">Task</th><th className="px-3 py-2.5 text-right">Uninvoiced</th><th className="px-5 py-2.5 text-right">Invoiced</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {p.rows.map((r) => (
              <tr key={r.id}>
                <td className="px-5 py-2"><label className="flex items-center gap-3"><input type="checkbox" name={`move.${r.id}`} checked={on.has(r.id)} onChange={() => toggle(r.id)} />{r.task}</label></td>
                <td className="px-3 py-2 text-right tabular-nums">{r.open}</td>
                <td className="px-5 py-2 text-right tabular-nums">{r.invoiced}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card grid gap-5 p-5 sm:grid-cols-2">
        <h2 className="font-bold sm:col-span-2">2. Where they go</h2>
        <Field label="Project" hint={to ? "It keeps its own team." : `The team and billing are copied from ${p.project}.`}>
          <select name="to" aria-label="Project" className="input" value={to} onChange={(e) => setTo(e.target.value)}><option value="">A new project</option>{p.others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
        </Field>
        {!to && <Field label="New project name"><input name="name" aria-label="New project name" required maxLength={200} className="input" /></Field>}
        {!to && <Field label="Code (optional)"><input name="code" aria-label="Code" maxLength={30} className="input" /></Field>}
        {!to && p.homes.length > 1 && <Field label="Department"><select name="clientId" aria-label="Department" className="input" defaultValue={p.client}>{p.homes.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></Field>}
        <label className="flex gap-2 text-sm sm:col-span-2"><input type="checkbox" name="invoiced" checked={invoiced} onChange={(e) => setInvoiced(e.target.checked)} /><span>Move invoiced hours too<span className="block text-xs text-slate-500">They stay on the invoices they were billed on. Untick to leave them in {p.project}.</span></span></label>
      </section>
    </ActionForm>
  );
}
