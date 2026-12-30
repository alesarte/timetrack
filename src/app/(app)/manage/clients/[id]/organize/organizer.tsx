"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { organizeClient } from "../../../actions";

type Named = { id: string; name: string };
type Project = Named & { code: string | null; isActive: boolean; clientId: string };

/** Sets out a client's departments in one go. Nothing changes until it is saved. */
export function Organizer(p: { clientId: string; name: string; departments: Named[]; projects: Project[]; others: (Named & { short: string })[] }) {
  const [added, setAdded] = useState<string[]>([]), [joining, setJoining] = useState<{ id: string; department: string }[]>([]);
  const [place, setPlace] = useState(() => new Map(p.projects.map((x) => [x.id, x.clientId])));
  const [ticked, setTicked] = useState(new Set<string>()), [bulk, setBulk] = useState(""), [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null), [busy, start] = useTransition(), router = useRouter();

  const moves = p.projects.filter((x) => place.get(x.id) !== x.clientId), changes = added.length + joining.length + moves.length;
  const places = [{ id: p.clientId, name: "No department" }, ...p.departments, ...added.map((n) => ({ id: `new:${n}`, name: `${n} (new)` })), ...joining.map((j) => ({ id: j.id, name: `${j.department} (joining)` }))];
  const free = p.others.filter((c) => !joining.some((j) => j.id === c.id));
  const add = () => {
    const n = name.replace(/\s+/g, " ").trim();
    if (!n) return;
    if ([...p.departments.map((d) => d.name), ...added, ...joining.map((j) => j.department)].some((x) => x.toLowerCase() === n.toLowerCase())) return setError(`There is already a department called ${n}.`);
    setAdded([...added, n]); setName(""); setError(null);
  };
  // Projects placed in a department that is taken off the list go back where they were.
  const put = (from: string) => setPlace(new Map(p.projects.map((x) => [x.id, place.get(x.id) === from ? x.clientId : place.get(x.id)!])));
  const save = () => start(async () => {
    const r = await organizeClient(p.clientId, { departments: added, joining, moves: moves.map((x) => ({ id: x.id, to: place.get(x.id)! })) });
    if (!r?.error) router.push(`/manage/clients/${p.clientId}`); else setError(r.error);
  });

  return (
    <div className="space-y-6">
      <section className="card p-5">
        <h2 className="font-bold">1. Departments</h2>
        <ul className="mt-3 divide-y divide-slate-100 border-y border-slate-100">
          {p.departments.map((d) => <li key={d.id} className="py-2.5">{d.name}</li>)}
          {added.map((n) => <li key={n} className="flex items-center gap-3 py-1.5"><span>{n} <span className="text-sm text-slate-600">new</span></span><button type="button" className="btn-danger-link ml-auto" onClick={() => { setAdded(added.filter((x) => x !== n)); put(`new:${n}`); }}>Remove</button></li>)}
          {joining.map((j) => (
            <li key={j.id} className="flex flex-wrap items-center gap-3 py-2"><input aria-label={`Department name for ${p.others.find((c) => c.id === j.id)?.name}`} className="input w-56" maxLength={100} value={j.department} onChange={(e) => setJoining(joining.map((x) => (x.id === j.id ? { ...x, department: e.target.value } : x)))} />
              <span className="text-sm text-slate-600">was the client {p.others.find((c) => c.id === j.id)?.name}</span><button type="button" className="btn-danger-link ml-auto" onClick={() => { setJoining(joining.filter((x) => x.id !== j.id)); put(j.id); }}>Remove</button></li>
          ))}
          {places.length === 1 && <li className="py-2.5 text-slate-600">None yet.</li>}
        </ul>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div><label className="label" htmlFor="new-department">Start a new department</label>
            <div className="flex gap-2"><input id="new-department" className="input" maxLength={100} placeholder="Operations" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} /><button type="button" className="btn-secondary" onClick={add}>Add</button></div></div>
          {free.length > 0 && <div><label className="label" htmlFor="bring">Bring in a client you already have</label>
            <select id="bring" className="input" value="" onChange={(e) => { const c = p.others.find((x) => x.id === e.target.value); if (c) setJoining([...joining, { id: c.id, department: c.short || c.name }]); }}><option value="">Choose a client</option>{free.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <p className="mt-1 text-xs text-slate-600">It keeps its projects, time, contacts, address and invoices.</p></div>}
        </div>
      </section>

      <section className="card p-5">
        <h2 className="font-bold">2. Projects</h2>
        <p className="mt-1 text-sm text-slate-600">Time and expenses move with a project. Invoices already made stay with whoever they were made out to.</p>
        {p.projects.length === 0 ? <p className="mt-3 text-slate-600">{p.name} has no projects.</p> : <>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
            <label className="mr-auto flex items-center gap-2 text-sm"><input type="checkbox" aria-label="Select all projects" checked={ticked.size === p.projects.length} onChange={(e) => setTicked(new Set(e.target.checked ? p.projects.map((x) => x.id) : []))} /> {ticked.size ? `${ticked.size} selected` : "Select all"}</label>
            <select aria-label="Move selected to" className="input w-auto max-w-full" value={bulk} onChange={(e) => setBulk(e.target.value)}><option value="">Move selected to…</option>{places.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
            <button type="button" className="btn-secondary" disabled={!bulk || !ticked.size} onClick={() => { setPlace(new Map([...place, ...[...ticked].map((x) => [x, bulk] as const)])); setTicked(new Set()); setBulk(""); }}>Move</button>
          </div>
          <ul className="divide-y divide-slate-100">
            {p.projects.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <label className="flex min-w-60 flex-1 gap-2.5"><input type="checkbox" checked={ticked.has(x.id)} onChange={(e) => { const n = new Set(ticked); if (e.target.checked) n.add(x.id); else n.delete(x.id); setTicked(n); }} /><span>{x.name}{!x.isActive && " (archived)"}{x.code && <span className="block text-[13px] text-slate-600">{x.code}</span>}</span></label>
                <select aria-label={`Department for ${x.name}`} className={`input w-56 ${place.get(x.id) !== x.clientId ? "border-brand-600 font-semibold" : ""}`} value={place.get(x.id)} onChange={(e) => setPlace(new Map([...place, [x.id, e.target.value]]))}>{places.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}</select>
              </li>
            ))}
          </ul></>}
      </section>

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" disabled={!changes || busy} onClick={save}>{busy ? "Saving…" : "Save changes"}</button>
        <span className="text-sm text-slate-600">{changes ? [added.length && `${added.length} new`, joining.length && `${joining.length} joining`, moves.length && `${moves.length} ${moves.length === 1 ? "project" : "projects"} moving`].filter(Boolean).join(", ") : "Nothing changed yet."}</span>
      </div>
    </div>
  );
}
