"use client";
import { useMemo, useState } from "react";
import type { Recent, TrackableProject } from "@/lib/data/projects";

export type Picked =
  | { kind: "project"; projectId: string; taskId: string }
  | { kind: "new"; name: string; client: string };

type Step = "recent" | "client" | "group" | "project" | "task";
type Option = { id: string; label: string; detail?: string; pick: () => void };
const OTHER = "Other projects";
const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const groupOf = (p: TrackableProject) => p.groupName || OTHER;

/**
 * Client, sub-client, project and task as a row of drop-downs. Choosing one opens the next, a list with a
 * single choice fills itself in, and typing searches everything at once. With `tasks` off it stops at the project.
 */
export function ProjectPicker({ projects, recent = [], value, onChange, tasks = true, allowNew = false }: {
  projects: TrackableProject[]; recent?: Recent[]; value: Picked | null; onChange: (v: Picked | null) => void; tasks?: boolean; allowNew?: boolean;
}) {
  const chosen = value?.kind === "project" ? projects.find((p) => p.id === value.projectId) : undefined;
  const [client, setClient] = useState<string | null>(chosen?.clientId ?? null);
  const [group, setGroup] = useState<string | null>(chosen ? groupOf(chosen) : null);
  const [projectId, setProjectId] = useState<string | null>(chosen?.id ?? null);
  const [step, setStep] = useState<Step | null>(value ? null : "client");
  const [q, setQ] = useState("");

  const clients = useMemo(() => [...new Map(projects.map((p) => [p.clientId, p.clientName])).entries()], [projects]);
  const inClient = projects.filter((p) => p.clientId === client);
  const groupsIn = (list: TrackableProject[]) => (list.some((p) => p.groupName) ? [...new Set(list.map(groupOf))].sort((a, b) => Number(a === OTHER) - Number(b === OTHER) || a.localeCompare(b)) : []);
  const groups = groupsIn(inClient);
  const inGroup = groups.length ? inClient.filter((p) => groupOf(p) === group) : inClient;
  const project = projects.find((p) => p.id === projectId);
  const taskId = value?.kind === "project" ? value.taskId : "";

  const done = (p: TrackableProject, task: string) => {
    setClient(p.clientId); setGroup(groupOf(p)); setProjectId(p.id); setStep(null); setQ("");
    onChange({ kind: "project", projectId: p.id, taskId: task });
  };
  const chooseProject = (p: TrackableProject) => {
    if (!tasks || p.tasks.length === 1) return done(p, tasks ? p.tasks[0].id : "");
    setClient(p.clientId); setGroup(groupOf(p)); setProjectId(p.id); setStep("task"); setQ("");
    onChange(null);
  };
  const chooseGroup = (g: string, list = inClient) => {
    const rest = list.filter((p) => groupOf(p) === g);
    if (rest.length === 1) return chooseProject(rest[0]);
    setGroup(g); setProjectId(null); setStep("project"); onChange(null);
  };
  const chooseClient = (id: string) => {
    const rest = projects.filter((p) => p.clientId === id), g = groupsIn(rest);
    setClient(id); setGroup(null); setProjectId(null); onChange(null);
    if (rest.length === 1) chooseProject(rest[0]);
    else if (g.length === 1) chooseGroup(g[0], rest);
    else setStep(g.length ? "group" : "project");
  };

  // Every word has to match somewhere in the client, sub-client, code, project or task name.
  const terms = plain(q).split(/\s+/).filter(Boolean);
  const results: Option[] = [];
  if (terms.length) for (const p of projects) {
    const base = plain(`${p.clientName} ${p.groupName ?? ""} ${p.code ?? ""} ${p.name}`), detail = [p.clientName, p.groupName, p.code].filter(Boolean).join(" · ");
    if (terms.every((t) => base.includes(t))) results.push({ id: p.id, label: p.name, detail, pick: () => chooseProject(p) });
    else if (tasks) for (const t of p.tasks) if (terms.every((w) => `${base} ${plain(t.name)}`.includes(w))) results.push({ id: p.id + t.id, label: t.name, detail: `${p.name} · ${p.clientName}`, pick: () => done(p, t.id) });
  }

  const options: Record<Step, () => Option[]> = {
    recent: () => recent.flatMap((r) => {
      const p = projects.find((x) => x.id === r.projectId), t = p?.tasks.find((x) => x.id === r.taskId);
      return p && t ? [{ id: p.id + t.id, label: t.name, detail: `${p.name} · ${p.clientName}`, pick: () => done(p, t.id) }] : [];
    }),
    client: () => clients.map(([id, label]) => ({ id, label, pick: () => chooseClient(id) })),
    group: () => groups.map((g) => ({ id: g, label: g, pick: () => chooseGroup(g) })),
    project: () => inGroup.map((p) => ({ id: p.id, label: p.name, detail: p.code ?? undefined, pick: () => chooseProject(p) })),
    task: () => (project?.tasks ?? []).map((t) => ({ id: t.id, label: t.name, pick: () => done(project!, t.id) })),
  };
  const current: Partial<Record<Step, string | null>> = { client, group, project: projectId, task: taskId };

  if (value?.kind === "new") {
    return (
      <div className="flex items-center gap-3 rounded-md border border-slate-300 bg-surface px-3 py-2">
        <div className="min-w-0 flex-1"><div className="font-semibold">{value.name || "Project not listed"}</div><div className="text-sm text-slate-500">Not set up yet{value.client && ` · ${value.client}`}</div></div>
        <button type="button" className="text-sm font-medium text-brand-700 hover:underline" onClick={() => { onChange(null); setStep("client"); }}>Change</button>
      </div>
    );
  }

  const shown = terms.length ? results.slice(0, 30) : step ? options[step]() : [];
  const roomy = shown.length > 8 ? "sm:columns-3" : shown.length > 4 ? "sm:columns-2" : "";
  const field = (s: Step, label: string, text: string | undefined, enabled: boolean) => (
    <div key={s} className="min-w-0">
      <div className="mb-1 text-[13px] font-medium text-slate-600">{label}</div>
      <button type="button" disabled={!enabled} aria-label={`${label}: ${text ?? "choose"}`} aria-expanded={!q && step === s} title={text}
        className={`input flex items-center gap-2 text-left disabled:opacity-50 ${!q && step === s ? "border-brand-500 ring-1 ring-brand-500" : ""}`} onClick={() => { setQ(""); setStep(step === s && !q ? null : s); }}>
        <span className={`min-w-0 flex-1 truncate ${text ? "" : "text-slate-500"}`}>{text ?? "Choose"}</span>
        <svg aria-hidden="true" viewBox="0 0 12 12" className="h-3 w-3 shrink-0 text-slate-500"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
    </div>
  );

  return (
    <div className="space-y-2.5" onKeyDown={(e) => { if (e.key === "Escape" && (q || step)) { e.preventDefault(); e.stopPropagation(); setQ(""); setStep(null); } }}>
      <div className="flex gap-2">
        <input autoFocus={!value} type="search" aria-label={tasks ? "Search clients, projects and tasks" : "Search clients and projects"} placeholder={tasks ? "Search clients, projects, tasks or codes" : "Search clients, projects or codes"}
          className="input flex-1" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); results[0]?.pick(); } }} />
        {tasks && recent.length > 0 && <button type="button" aria-expanded={!q && step === "recent"} className="btn-secondary shrink-0" onClick={() => { setQ(""); setStep(step === "recent" ? null : "recent"); }}>Recent</button>}
      </div>
      <div className={`grid gap-2 sm:auto-cols-fr sm:grid-flow-col ${groups.length || tasks ? "grid-cols-2 sm:grid-cols-none" : "sm:grid-cols-none"}`}>
        {field("client", "Client", clients.find(([id]) => id === client)?.[1], true)}
        {groups.length > 0 && field("group", "Sub-client", group ?? undefined, true)}
        {field("project", "Project", project?.name, Boolean(client && (!groups.length || group)))}
        {tasks && field("task", "Task", project?.tasks.find((t) => t.id === taskId)?.name, Boolean(project))}
      </div>
      {(shown.length > 0 || q) && (
        <div className="max-h-[55vh] overflow-y-auto rounded-md border border-slate-300 bg-surface p-1.5 shadow-sm">
          {shown.length === 0 && <p className="px-2.5 py-2 text-slate-500">Nothing matches “{q}”.</p>}
          <div className={`gap-1 ${roomy}`}>
            {shown.map((o) => {
              const on = !q && step !== "recent" && step && current[step] === o.id;
              return (
                <button key={o.id} type="button" aria-pressed={Boolean(on)} className={`block w-full break-inside-avoid rounded px-2.5 py-1.5 text-left hover:bg-slate-100 focus-visible:bg-slate-100 ${on ? "bg-slate-100 font-semibold" : ""}`} onClick={o.pick}>
                  <span className="block leading-snug">{o.label}</span>{o.detail && <span className="block text-[13px] leading-snug text-slate-500">{o.detail}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {allowNew && (
        <button type="button" className="text-sm font-medium text-brand-700 hover:underline"
          onClick={() => { onChange({ kind: "new", name: q.trim(), client: clients.find(([id]) => id === client)?.[1] ?? "" }); setStep(null); setQ(""); }}>
          Project not listed
        </button>
      )}
    </div>
  );
}
