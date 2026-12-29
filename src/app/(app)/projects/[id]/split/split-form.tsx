"use client";
import { useState } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { splitTasks } from "../../actions";

type Named = { id: string; name: string };
type Row = { id: string; task: string; code: string; name: string; open: string; invoiced: string };

export function SplitForm(p: { projectId: string; project: string; client: string; homes: Named[]; rows: Row[]; tasks: Named[]; suggested: string[]; people: Named[] }) {
  const [on, setOn] = useState(() => new Set(p.rows.filter((r) => r.code && !p.suggested.includes(r.id)).map((r) => r.id)));
  const [use, setUse] = useState(p.suggested), [invoiced, setInvoiced] = useState(true);
  const toggle = (id: string) => { const n = new Set(on); if (!n.delete(id)) n.add(id); setOn(n); };
  const chosen = p.tasks.filter((t) => use.includes(t.id)), left = p.rows.filter((r) => !on.has(r.id) && !use.includes(r.id));
  return (
    <ActionForm action={splitTasks.bind(null, p.projectId)} submitLabel={`Create ${on.size} project${on.size === 1 ? "" : "s"}`} className="max-w-5xl space-y-5">
      <p className="max-w-3xl text-slate-600">Each ticked task becomes a project of its own. Rates and team are copied from {p.project}, and its time moves across. Invoices don&apos;t change.</p>

      <section className="card overflow-x-auto">
        <h2 className="px-5 pb-2 pt-5 font-bold">1. Tasks to turn into projects</h2>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500"><tr><th className="px-4 py-2.5" /><th className="px-3 py-2.5">Code</th><th className="px-3 py-2.5">Project name</th><th className="px-3 py-2.5">Consulting value ($)</th><th className="px-3 py-2.5 text-right">Uninvoiced</th><th className="px-4 py-2.5 text-right">Invoiced</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {p.rows.map((r) => (
              <tr key={r.id} className={on.has(r.id) ? "" : "opacity-60"}>
                <td className="px-4 py-2"><input type="checkbox" name={`split.${r.id}`} aria-label={r.task} checked={on.has(r.id)} onChange={() => toggle(r.id)} /></td>
                <td className="px-3 py-2"><input name={`code.${r.id}`} aria-label={`Code for ${r.task}`} className="input w-40 py-1" maxLength={30} defaultValue={r.code} disabled={!on.has(r.id)} /></td>
                <td className="px-3 py-2"><input name={`name.${r.id}`} aria-label={`Name for ${r.task}`} className="input min-w-60 py-1" maxLength={200} defaultValue={r.name} disabled={!on.has(r.id)} /></td>
                <td className="px-3 py-2"><input name={`value.${r.id}`} aria-label={`Consulting value for ${r.task}`} inputMode="decimal" className="input w-32 py-1" disabled={!on.has(r.id)} /></td>
                <td className="px-3 py-2 text-right tabular-nums">{r.open}</td>
                <td className="px-4 py-2 text-right tabular-nums">{r.invoiced}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-slate-100 px-5 py-3 text-sm text-slate-500">Consulting value is optional. It sets how much of the general work each project takes on invoice breakdowns, and you can add it later.</p>
      </section>

      <section className="card grid gap-5 p-5 sm:grid-cols-2">
        <h2 className="font-bold sm:col-span-2">2. Where they go and the tasks they use</h2>
        <Field label={p.homes.length > 1 ? "Department" : "Client"} hint={p.homes.length > 1 ? `${p.project} moves there too.` : undefined}>
          <select name="clientId" aria-label="Where they go" className="input" defaultValue={p.client}>{p.homes.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
        </Field>
        <div>
          <span className="label">Tasks</span>
          <ul className="mb-2 space-y-1 text-sm">{chosen.map((t) => <li key={t.id} className="flex items-center gap-2"><input type="hidden" name={`use.${t.id}`} value="on" />{t.name}<button type="button" aria-label={`Remove ${t.name}`} className="px-1 text-slate-500 hover:text-red-600" onClick={() => setUse(use.filter((x) => x !== t.id))}>✕</button></li>)}</ul>
          <select aria-label="Add a task" className="input" value="" onChange={(e) => setUse([...use, e.target.value])}><option value="">Add a task…</option>{p.tasks.filter((t) => !use.includes(t.id) && !on.has(t.id)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        </div>
      </section>

      <section className="card space-y-4 p-5">
        <h2 className="font-bold">3. Past time</h2>
        {p.people.length > 0 && chosen.length > 0 && (
          <div>
            <p className="mb-2 text-sm text-slate-600">Choose the task each person&apos;s past time goes to.</p>
            <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {p.people.map((u) => <label key={u.id} className="flex items-center gap-3 text-sm"><span className="w-36 shrink-0">{u.name}</span><select name={`person.${u.id}`} aria-label={`Task for ${u.name}`} className="input py-1.5" defaultValue={(chosen.find((t) => /project management/i.test(t.name)) ?? chosen[0]).id}>{chosen.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>)}
            </div>
          </div>
        )}
        <label className="flex gap-2 text-sm"><input type="checkbox" name="invoiced" checked={invoiced} onChange={(e) => setInvoiced(e.target.checked)} /><span>Move invoiced hours too<span className="block text-xs text-slate-500">They stay on the invoices they were billed on. Untick to leave them in {p.project}.</span></span></label>
        {left.length > 0 && <label className="flex gap-2 text-sm"><input type="checkbox" name="tidy" /><span>Put the rest of {p.project} under the same tasks<span className="block text-xs text-slate-500">Combines {left.map((r) => r.task).join(", ")}.</span></span></label>}
        <label className="flex gap-2 text-sm"><input type="checkbox" name="general" /><span>What&apos;s left in {p.project} is general work<span className="block text-xs text-slate-500">Its cost is shared across the other projects on invoice breakdowns.</span></span></label>
      </section>
    </ActionForm>
  );
}
