"use client";
import { useMemo, useState, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import { starProject } from "@/app/(app)/time/actions";
import type { Recent, TrackableProject } from "@/lib/data/projects";

export type Picked =
  | { kind: "project"; projectId: string; taskId: string }
  | { kind: "new"; name: string; client: string };

const NONE = "No department";
const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const groupOf = (p: TrackableProject) => p.groupName || NONE;
const groupsIn = (list: TrackableProject[]) => (list.some((p) => p.groupName) ? [...new Set(list.map(groupOf))].sort((a, b) => Number(a === NONE) - Number(b === NONE) || a.localeCompare(b)) : []);
const owner = (p: TrackableProject) => [p.clientName, p.groupName].filter(Boolean).join(" › ");

type Step = "client" | "department" | "project" | "task";
/** What has been chosen so far. A project carries its client and department with it. */
type Chosen = { clientId: string | null; group: string | null; projectId: string | null };
const placeOf = (p: TrackableProject, list: TrackableProject[]): Chosen => ({ clientId: p.clientId, group: groupsIn(list.filter((x) => x.clientId === p.clientId)).length ? groupOf(p) : null, projectId: p.id });

/**
 * The one window for choosing where time or an expense goes. The steps are stacked: client, department when the client
 * has them, project, then task. Each folds to one line once chosen, and the next opens under it.
 * It only ever shows the projects it is given, which for tracking are the person's own active assignments.
 */
export function PickerWindow({ title, detail, projects, recent = [], value, onChange, onClose, tasks = true, allowNew = false, stars = true, children }: {
  title: string; detail?: string; projects: TrackableProject[]; recent?: Recent[]; value: Picked | null; onChange: (v: Picked | null) => void; onClose: () => void;
  tasks?: boolean; allowNew?: boolean; stars?: boolean;
  /** Shown along the bottom, such as the description and hours. */
  children?: ReactNode;
}) {
  const clients = useMemo(() => [...new Map(projects.map((p) => [p.clientId, { id: p.clientId, name: p.clientName }])).values()], [projects]);
  const recents = tasks ? recent.flatMap((r) => { const p = projects.find((x) => x.id === r.projectId), t = p?.tasks.find((x) => x.id === r.taskId); return p && t ? [{ p, t }] : []; }) : [];
  const chosen = value?.kind === "project" ? projects.find((p) => p.id === value.projectId) : undefined;

  const [starred, setStarred] = useState(() => new Set(projects.filter((p) => p.starred).map((p) => p.id)));
  const [view, setView] = useState<"clients" | "recent" | "starred">("clients");
  const [at, setAt] = useState<Chosen>(chosen ? placeOf(chosen, projects) : { clientId: null, group: null, projectId: null });
  const [step, setStep] = useState<Step | null>(value ? null : "client");
  const [q, setQ] = useState("");
  const isNew = value?.kind === "new", terms = plain(q).split(/\s+/).filter(Boolean);

  const done = (p: TrackableProject, taskId: string) => { setAt(placeOf(p, projects)); setStep(null); setQ(""); setView("clients"); onChange({ kind: "project", projectId: p.id, taskId }); };
  const chooseProject = (p: TrackableProject) => {
    if (!tasks || p.tasks.length === 1) return done(p, tasks ? p.tasks[0].id : "");
    setAt(placeOf(p, projects)); setQ(""); setView("clients"); setStep("task");
    if (value?.kind !== "project" || value.projectId !== p.id) onChange(null);
  };
  // A step with only one answer is answered for them.
  const chooseGroup = (clientId: string, group: string | null) => {
    const inside = projects.filter((p) => p.clientId === clientId && (group === null || groupOf(p) === group));
    if (inside.length === 1) return chooseProject(inside[0]);
    setAt({ clientId, group, projectId: null }); setStep("project"); onChange(null);
  };
  const chooseClient = (clientId: string) => {
    const groups = groupsIn(projects.filter((p) => p.clientId === clientId));
    if (groups.length < 2) return chooseGroup(clientId, groups[0] ?? null);
    setAt({ clientId, group: null, projectId: null }); setStep("department"); onChange(null);
  };
  const star = (id: string) => {
    const on = !starred.has(id), next = new Set(starred);
    if (on) next.add(id); else next.delete(id);
    setStarred(next);
    starProject(id, on).then((r) => { if (!r.ok) setStarred(starred); }, () => setStarred(starred));
  };

  // Every word has to match somewhere in the client, department, code, project or task name.
  const hits: TrackableProject[] = [], taskHits: { p: TrackableProject; t: TrackableProject["tasks"][number] }[] = [];
  if (terms.length) for (const p of projects) {
    const base = plain(`${p.clientName} ${p.groupName ?? ""} ${p.code ?? ""} ${p.name}`);
    if (terms.every((t) => base.includes(t))) hits.push(p);
    else if (tasks) for (const t of p.tasks) if (terms.every((w) => `${base} ${plain(t.name)}`.includes(w))) taskHits.push({ p, t });
  }

  const project = projects.find((p) => p.id === at.projectId), inClient = projects.filter((p) => p.clientId === at.clientId), groups = groupsIn(inClient);
  const taskId = value?.kind === "project" ? value.taskId : null;

  const row = (key: string, label: string, on: boolean, pick: () => void, extra: { under?: string | null; star?: string; more?: boolean } = {}) => (
    <li key={key} className="relative">
      <button type="button" data-choice aria-pressed={on} onClick={pick} className={`flex min-h-11 w-full items-center gap-3 rounded-lg py-2 pl-3.5 text-left leading-snug hover:bg-brand-50 ${extra.star ? "pr-12" : "pr-3.5"} ${on ? "bg-brand-50 font-semibold" : ""}`}>
        <span className="min-w-0 flex-1">{label}{extra.under && <span className="block text-[13px] font-normal text-slate-600">{extra.under}</span>}</span>
        {extra.more && <Icon name="next" className="h-4 w-4 text-slate-400" />}
      </button>
      {extra.star && (
        <button type="button" aria-label={`Star ${label}`} aria-pressed={starred.has(extra.star)} title={starred.has(extra.star) ? "Take off your starred projects" : "Add to your starred projects"} onClick={() => star(extra.star!)}
          className={`absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg ${starred.has(extra.star) ? "text-glow" : "text-slate-400 hover:text-glow"}`}>
          <Icon name="star" className={`h-[18px] w-[18px] ${starred.has(extra.star) ? "!fill-current" : ""}`} />
        </button>
      )}
    </li>
  );
  const projectRow = (p: TrackableProject, full = false) => row(p.id, p.name, p.id === at.projectId, () => chooseProject(p), { under: [full ? owner(p) : null, p.code].filter(Boolean).join(" · ") || null, star: stars ? p.id : undefined });
  const pairRow = ({ p, t }: { p: TrackableProject; t: { id: string; name: string } }) => row(p.id + t.id, `${p.name} › ${t.name}`, value?.kind === "project" && value.projectId === p.id && taskId === t.id, () => done(p, t.id), { under: owner(p) });
  const list = (label: string, rows: ReactNode) => <ul aria-label={label} className="thin-scroll max-h-[min(46dvh,430px)] overflow-y-auto border-t border-slate-200 p-1.5">{rows}</ul>;
  const note = (text: string) => <p className="border-t border-slate-200 p-4 text-slate-600">{text}</p>;

  const steps: { id: Step; label: string; picked: string | null; rows: () => ReactNode }[] = [
    { id: "client", label: "Client", picked: clients.find((c) => c.id === at.clientId)?.name ?? null, rows: () => clients.map((c) => row(c.id, c.name, c.id === at.clientId, () => chooseClient(c.id), { more: true })) },
    ...(groups.length ? [{ id: "department" as const, label: "Department", picked: at.group, rows: () => groups.map((g) => row(g, g, g === at.group, () => chooseGroup(at.clientId!, g), { more: true })) }] : []),
    ...(at.clientId && (at.group || !groups.length) ? [{ id: "project" as const, label: "Project", picked: project?.name ?? null, rows: () => inClient.filter((p) => at.group === null || groupOf(p) === at.group).map((p) => projectRow(p)) }] : []),
    ...(tasks && project ? [{ id: "task" as const, label: "Task", picked: project.tasks.find((t) => t.id === taskId)?.name ?? null, rows: () => project.tasks.map((t) => row(t.id, t.name, t.id === taskId, () => done(project, t.id))) }] : []),
  ];

  const body = () => {
    if (projects.length === 0 && !isNew) return <p className="text-slate-600">You aren&apos;t assigned to any active projects yet. Ask an administrator to add you.</p>;
    if (terms.length) return <div className="overflow-hidden rounded-xl border border-slate-200 [&>*]:border-t-0">{hits.length + taskHits.length ? list("Search results", <>{hits.slice(0, 40).map((p) => projectRow(p, true))}{taskHits.slice(0, 20).map(pairRow)}</>) : note(`Nothing matches “${q}”.`)}</div>;
    if (value?.kind === "new") return (
      <div className="space-y-4">
        <p className="text-slate-600">Track your time now. An administrator will set the project up, and your time moves to it.</p>
        <div><label className="label" htmlFor="newClient">Client</label><input id="newClient" className="input" maxLength={200} list="client-names" value={value.client} onChange={(e) => onChange({ ...value, client: e.target.value })} /></div>
        <div><label className="label" htmlFor="newProject">Project name</label><input id="newProject" autoFocus className="input" maxLength={200} value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} /></div>
        <datalist id="client-names">{clients.map((c) => <option key={c.id} value={c.name} />)}</datalist>
        <button type="button" className="text-sm font-medium text-brand-700 hover:underline" onClick={() => { onChange(null); setStep("client"); }}>Choose from my projects instead</button>
      </div>
    );
    if (view !== "clients") return (
      <div className="overflow-hidden rounded-xl border border-slate-200 [&>*]:border-t-0">
        {view === "recent" ? (recents.length ? list("Recent", recents.map(pairRow)) : note("What you track will show here, ready to pick again."))
          : starred.size ? list("Starred", projects.filter((p) => starred.has(p.id)).map((p) => projectRow(p, true))) : note("Click the star on a project to keep it here.")}
      </div>
    );
    return (
      <div className="space-y-2">
        {steps.map((s) => {
          const open = step === s.id;
          return (
            <section key={s.id} className={`overflow-hidden rounded-xl border ${open ? "border-brand-500" : "border-slate-200"}`}>
              <button type="button" aria-expanded={open} aria-label={`${s.label}: ${s.picked ?? "choose"}`} onClick={() => setStep(open && s.picked ? null : s.id)} className="flex min-h-12 w-full items-center gap-3 px-3.5 py-2 text-left hover:bg-slate-50">
                <span className="w-24 shrink-0 text-sm text-slate-600 max-sm:w-[86px]">{s.label}</span>
                <span className={`min-w-0 flex-1 leading-snug ${s.picked ? "font-semibold" : "text-slate-600"}`}>{s.picked ?? "Choose one"}</span>
                <Icon name="next" className={`h-4 w-4 text-slate-500 transition-transform ${open ? "-rotate-90" : "rotate-90"}`} />
              </button>
              {open && list(s.label, s.rows())}
            </section>
          );
        })}
      </div>
    );
  };

  const tab = (id: typeof view, label: string) => <button key={id} type="button" aria-pressed={view === id && !isNew} className="switch-item" onClick={() => { setView(id); setQ(""); if (isNew) { onChange(null); setStep("client"); } }}>{label}</button>;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/55 p-2 sm:p-4 sm:pt-[7vh]" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }} onMouseDown={(e) => e.stopPropagation()}
        className="flex w-full max-w-2xl flex-col rounded-2xl bg-surface shadow-2xl">
        <div className="flex items-start gap-3 px-4 pt-4 sm:px-6 sm:pt-5">
          <div className="min-w-0 flex-1"><h2 className="text-lg font-bold leading-tight">{title}</h2>{detail && <p className="mt-0.5 text-sm text-slate-600">{detail}</p>}</div>
          <button type="button" aria-label="Close" className="-mr-2 -mt-1.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100" onClick={onClose}><Icon name="close" /></button>
        </div>
        <div className="space-y-3 px-4 pb-5 pt-4 sm:px-6">
          <div className="relative">
            <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-500" />
            <input autoFocus={!value} type="search" aria-label={tasks ? "Search clients, projects and tasks" : "Search clients and projects"} placeholder={tasks ? "Search clients, projects, tasks or codes" : "Search clients, projects or codes"}
              className="input pl-10" value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (terms.length) e.currentTarget.closest("[role=dialog]")?.querySelector<HTMLElement>("[data-choice]")?.click(); } }} />
          </div>
          {!terms.length && (tasks || stars || allowNew) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {(tasks || stars) && <div role="group" aria-label="Show" className="switch">{tab("clients", "Clients")}{tasks && tab("recent", "Recent")}{stars && tab("starred", "Starred")}</div>}
              {allowNew && !isNew && <button type="button" className="ml-auto text-sm font-medium text-brand-700 hover:underline" onClick={() => { onChange({ kind: "new", name: "", client: inClient[0]?.clientName ?? "" }); setView("clients"); }}>Project not listed</button>}
            </div>
          )}
          {body()}
        </div>
        {children && <div className="rounded-b-2xl border-t border-slate-200 bg-slate-50 px-4 py-4 sm:px-6">{children}</div>}
      </div>
    </div>
  );
}

/** Client, project and task in one line, for the bottom of the window and for form fields. */
export function PickedLine({ value, projects, empty }: { value: Picked | null; projects: TrackableProject[]; empty: string }) {
  const p = value?.kind === "project" ? projects.find((x) => x.id === value.projectId) : undefined;
  if (value?.kind === "new") return <span><b className="font-semibold">{value.name || "Project not listed"}</b>{value.client && <span className="text-slate-600"> · {value.client}</span>}</span>;
  if (!p || value?.kind !== "project") return <span className="text-slate-600">{empty}</span>;
  const task = p.tasks.find((t) => t.id === value.taskId)?.name;
  return <span><span className="text-slate-600">{owner(p)} › </span><b className="font-semibold">{p.name}</b>{task && <><span className="text-slate-600"> › </span><b className="font-semibold">{task}</b></>}</span>;
}

/** A form field that opens the window, and closes it once something is chosen. */
export function ProjectField({ projects, value, onChange, tasks = true, stars = true, startOpen = false, title = "Choose a project" }: {
  projects: TrackableProject[]; value: Picked | null; onChange: (v: Picked | null) => void; tasks?: boolean; stars?: boolean; startOpen?: boolean; title?: string;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <>
      <button type="button" aria-haspopup="dialog" className="input flex items-center gap-3 text-left" onClick={() => setOpen(true)}>
        <span className="min-w-0 flex-1"><PickedLine value={value} projects={projects} empty="Choose a project" /></span>
        <Icon name="next" className="h-4 w-4 rotate-90 text-slate-500" />
      </button>
      {open && <PickerWindow title={title} projects={projects} tasks={tasks} stars={stars} value={value} onClose={() => setOpen(false)} onChange={(v) => { if (v) { onChange(v); setOpen(false); } }} />}
    </>
  );
}
