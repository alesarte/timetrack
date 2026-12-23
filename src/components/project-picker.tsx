"use client";
import { useMemo, useState } from "react";
import type { Recent, TrackableProject } from "@/lib/data/projects";

export type Picked =
  | { kind: "project"; projectId: string; taskId: string }
  | { kind: "new"; name: string; client: string };

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/**
 * Picks a client, then a project, then a task, one click each. Typing searches all
 * three at once, and recent picks need a single click. With `tasks` off it stops at the project.
 */
export function ProjectPicker({ projects, recent = [], value, onChange, tasks = true, allowNew = false }: {
  projects: TrackableProject[]; recent?: Recent[]; value: Picked | null; onChange: (v: Picked | null) => void; tasks?: boolean; allowNew?: boolean;
}) {
  const [open, setOpen] = useState(!value);
  const [client, setClient] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const project = projects.find((p) => p.id === (open ? projectId : value?.kind === "project" ? value.projectId : null));

  const clients = useMemo(() => {
    const m = new Map<string, { name: string; count: number }>();
    for (const p of projects) m.set(p.clientId, { name: p.clientName, count: (m.get(p.clientId)?.count ?? 0) + 1 });
    return [...m.entries()];
  }, [projects]);

  const done = (p: string, t: string) => { onChange({ kind: "project", projectId: p, taskId: t }); setOpen(false); setQ(""); };
  const chooseProject = (p: TrackableProject) => {
    if (!tasks) return done(p.id, "");
    if (p.tasks.length === 1) return done(p.id, p.tasks[0].id);
    setClient(p.clientId); setProjectId(p.id); setQ("");
  };

  // Every word has to match somewhere in the client, group, code, project or task name.
  const terms = plain(q).split(/\s+/).filter(Boolean);
  const results = useMemo(() => {
    if (terms.length === 0) return [];
    const out: { p: TrackableProject; taskId?: string; taskName?: string }[] = [];
    for (const p of projects) {
      const base = plain(`${p.clientName} ${p.groupName ?? ""} ${p.code ?? ""} ${p.name}`);
      if (terms.every((t) => base.includes(t))) out.push({ p });
      else if (tasks) for (const t of p.tasks) if (terms.every((w) => `${base} ${plain(t.name)}`.includes(w))) out.push({ p, taskId: t.id, taskName: t.name });
    }
    return out.slice(0, 40);
  }, [projects, q, tasks]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickResult = (r: (typeof results)[number]) => (r.taskId ? done(r.p.id, r.taskId) : chooseProject(r.p));

  if (!open && value) {
    const task = project?.tasks.find((t) => value.kind === "project" && t.id === value.taskId);
    return (
      <div className="flex items-center gap-3 rounded-md border border-slate-300 bg-surface px-3 py-2">
        <div className="min-w-0 flex-1">
          {value.kind === "new"
            ? <><div className="font-semibold">{value.name}</div><div className="text-sm text-slate-500">Not set up yet{value.client && ` · ${value.client}`}</div></>
            : <><div className="font-semibold">{project?.name ?? "Unavailable project"}{project?.code && <span className="ml-2 text-[13px] font-normal text-slate-500">{project.code}</span>}</div>
              <div className="text-sm text-slate-500">{project?.clientName}{task && <> · <span className="text-slate-700">{task.name}</span></>}</div></>}
        </div>
        {tasks && project && project.tasks.length > 1 && (
          <button type="button" className="text-sm font-medium text-brand-700 hover:underline" onClick={() => { setClient(project.clientId); setProjectId(project.id); setOpen(true); }}>Task</button>
        )}
        <button type="button" className="text-sm font-medium text-brand-700 hover:underline" onClick={() => { setClient(null); setProjectId(null); setOpen(true); }}>Change</button>
      </div>
    );
  }

  const row = "flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-100 focus-visible:bg-slate-100";
  const projectRow = (p: TrackableProject, showClient = false) => (
    <button key={p.id} type="button" className={row} onClick={() => chooseProject(p)}>
      <span className="min-w-0"><span className="block font-medium">{p.name}</span>{(showClient || p.code) && <span className="block text-[13px] text-slate-500">{[showClient && p.clientName, p.code].filter(Boolean).join(" · ")}</span>}</span>
      <span aria-hidden="true" className="ml-auto text-slate-400">{tasks && p.tasks.length > 1 && "›"}</span>
    </button>
  );
  const heading = (t: string) => <div className="bg-slate-50 px-3 py-1.5 text-[13px] font-semibold text-slate-500">{t}</div>;
  const clientName = clients.find(([id]) => id === client)?.[1].name;
  const inClient = projects.filter((p) => p.clientId === client);
  const groups = [...new Set(inClient.map((p) => p.groupName ?? ""))].sort();

  return (
    <div className="overflow-hidden rounded-md border border-slate-300 bg-surface has-[input:focus-visible]:border-brand-500">
      <div className="flex items-center border-b border-slate-200">
        <input autoFocus aria-label={tasks ? "Search clients, projects and tasks" : "Search clients and projects"} placeholder={tasks ? "Search clients, projects, tasks or codes" : "Search clients, projects or codes"}
          className="w-full bg-transparent px-3 py-2 focus-visible:outline-none" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (results[0]) pickResult(results[0]); } }} />
        {value && <button type="button" className="px-3 text-sm font-medium text-brand-700 hover:underline" onClick={() => setOpen(false)}>Cancel</button>}
      </div>
      {!q && client && (
        <nav aria-label="Where you are" className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 px-3 py-1.5 text-sm">
          <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => { setClient(null); setProjectId(null); }}>All clients</button>
          <span aria-hidden="true">›</span>
          {project ? <><button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => setProjectId(null)}>{clientName}</button><span aria-hidden="true">›</span><span className="font-semibold">{project.name}</span></> : <span className="font-semibold">{clientName}</span>}
        </nav>
      )}
      <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto text-[15px]">
        {q ? (
          results.length === 0 ? <p className="px-3 py-4 text-slate-500">Nothing matches “{q}”.</p>
            : results.map((r) => (r.taskId
              ? <button key={r.p.id + r.taskId} type="button" className={row} onClick={() => pickResult(r)}><span><span className="block font-medium">{r.taskName}</span><span className="block text-[13px] text-slate-500">{r.p.clientName} · {r.p.name}</span></span></button>
              : projectRow(r.p, true)))
        ) : project ? (
          project.tasks.map((t) => <button key={t.id} type="button" className={row} onClick={() => done(project.id, t.id)}><span className="font-medium">{t.name}</span></button>)
        ) : client ? (
          groups.map((g) => <div key={g} className="divide-y divide-slate-100">{(g || groups.length > 1) && heading(g || "Other projects")}{inClient.filter((p) => (p.groupName ?? "") === g).map((p) => projectRow(p))}</div>)
        ) : (
          <>
            {recent.length > 0 && tasks && heading("Recent")}
            {tasks && recent.map((r) => {
              const p = projects.find((x) => x.id === r.projectId), t = p?.tasks.find((x) => x.id === r.taskId);
              return p && t && <button key={r.projectId + r.taskId} type="button" className={row} onClick={() => done(p.id, t.id)}><span><span className="block font-medium">{p.name} · {t.name}</span><span className="block text-[13px] text-slate-500">{p.clientName}</span></span></button>;
            })}
            {heading("Clients")}
            {clients.map(([id, c]) => (
              <button key={id} type="button" className={row} onClick={() => setClient(id)}>
                <span className="font-medium">{c.name}</span><span className="ml-auto text-[13px] text-slate-500">{c.count} project{c.count === 1 ? "" : "s"} <span aria-hidden="true" className="text-slate-400">›</span></span>
              </button>
            ))}
          </>
        )}
      </div>
      {allowNew && (
        <button type="button" className={`${row} border-t border-slate-200 bg-slate-50 font-medium text-brand-700`}
          onClick={() => { onChange({ kind: "new", name: q.trim(), client: clientName ?? "" }); setOpen(false); setQ(""); }}>
          Project not listed
        </button>
      )}
    </div>
  );
}
