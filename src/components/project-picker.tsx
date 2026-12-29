"use client";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import { starProject } from "@/app/(app)/time/actions";
import type { Recent, TrackableProject } from "@/lib/data/projects";

export type Picked =
  | { kind: "project"; projectId: string; taskId: string }
  | { kind: "new"; name: string; client: string };

const OTHER = "Other projects";
const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const groupOf = (p: TrackableProject) => p.groupName || OTHER;
const groupsIn = (list: TrackableProject[]) => (list.some((p) => p.groupName) ? [...new Set(list.map(groupOf))].sort((a, b) => Number(a === OTHER) - Number(b === OTHER) || a.localeCompare(b)) : []);
const owner = (p: TrackableProject) => [p.clientName, p.groupName].filter(Boolean).join(" › ");

/** A small list that opens beside whatever was clicked: a client's sub-clients, or a project's tasks. */
type Menu = { title: string; anchor: HTMLElement; items: { id: string; label: string; count?: number; on: boolean; pick: () => void }[] };

function Flyout({ menu, onClose }: { menu: Menu; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current, box = el?.offsetParent?.getBoundingClientRect();
    if (!el || !box) return;
    const a = menu.anchor.getBoundingClientRect(), gap = 10;
    const beside = a.right - box.left + 6, room = box.width - el.offsetWidth - gap;
    const top = a.top - box.top, below = a.bottom - box.top + 6, tall = box.height - el.offsetHeight - gap;
    // Beside it when there is room. Otherwise under it, or over it when that would run off the bottom.
    const fits = beside <= room;
    el.style.left = `${Math.max(gap, fits ? beside : Math.min(room, a.right - box.left - el.offsetWidth))}px`;
    el.style.top = `${Math.max(gap, fits ? Math.min(top, tall) : below <= tall ? below : top - el.offsetHeight - 6 >= gap ? top - el.offsetHeight - 6 : tall)}px`;
    el.querySelector<HTMLElement>("button[aria-pressed=true], button")?.focus({ preventScroll: true });
    return () => menu.anchor.focus({ preventScroll: true });
  }, [menu]);
  const move = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); onClose(); }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = [...ref.current!.querySelectorAll("button")], i = all.indexOf(document.activeElement as HTMLButtonElement);
    all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length].focus();
  };
  return (
    <div ref={ref} role="group" aria-label={menu.title} onKeyDown={move}
      className={`absolute z-20 max-h-[min(420px,80%)] overflow-y-auto rounded-xl border border-slate-200 bg-surface p-2 shadow-2xl thin-scroll ${menu.items.length > 9 ? "w-[min(460px,90%)]" : "w-[min(270px,80%)]"}`}>
      <div className="px-2.5 pb-1.5 pt-1 text-[13px] font-medium text-slate-500">{menu.title}</div>
      <div className={menu.items.length > 9 ? "sm:columns-2 sm:gap-1" : ""}>
        {menu.items.map((o) => (
          <button key={o.id} type="button" aria-pressed={o.on} onClick={o.pick}
            className={`flex min-h-10 w-full break-inside-avoid items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left leading-snug hover:bg-brand-50 ${o.on ? "bg-brand-50 font-semibold" : ""}`}>
            {o.label}{o.count !== undefined && <span className="text-[13px] font-normal tabular-nums text-slate-500">{o.count}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The one window for choosing where time or an expense goes: clients down the side, the chosen client's
 * projects beside them, sub-clients and tasks in a small list next to whatever was clicked.
 * It only ever shows the projects it is given, which for tracking are the person's own active assignments.
 */
export function PickerWindow({ title, detail, projects, recent = [], value, onChange, onClose, tasks = true, allowNew = false, stars = true, children }: {
  title: string; detail?: string; projects: TrackableProject[]; recent?: Recent[]; value: Picked | null; onChange: (v: Picked | null) => void; onClose: () => void;
  tasks?: boolean; allowNew?: boolean; stars?: boolean;
  /** Shown along the bottom, such as the description and hours. */
  children?: ReactNode;
}) {
  const clients = useMemo(() => {
    const m = new Map<string, { id: string; name: string; count: number }>();
    for (const p of projects) m.set(p.clientId, { id: p.clientId, name: p.clientName, count: (m.get(p.clientId)?.count ?? 0) + 1 });
    return [...m.values()];
  }, [projects]);
  const recents = tasks ? recent.flatMap((r) => { const p = projects.find((x) => x.id === r.projectId), t = p?.tasks.find((x) => x.id === r.taskId); return p && t ? [{ p, t }] : []; }) : [];
  const chosen = value?.kind === "project" ? projects.find((p) => p.id === value.projectId) : undefined;

  const [starred, setStarred] = useState(() => new Set(projects.filter((p) => p.starred).map((p) => p.id)));
  const [at, setAt] = useState<string>(chosen?.clientId ?? (recents.length ? "recent" : starred.size ? "starred" : clients[0]?.id ?? "recent"));
  const [group, setGroup] = useState<string | null>(chosen?.groupName ?? null);
  const [half, setHalf] = useState<string | null>(null); // a project whose task hasn't been chosen yet
  const [menu, setMenu] = useState<Menu | null>(null);
  const [q, setQ] = useState("");

  const isNew = value?.kind === "new";
  const done = (p: TrackableProject, taskId: string) => { setHalf(null); setMenu(null); onChange({ kind: "project", projectId: p.id, taskId }); };
  const chooseProject = (p: TrackableProject, anchor: HTMLElement) => {
    if (!tasks || p.tasks.length === 1) return done(p, tasks ? p.tasks[0].id : "");
    const now = value?.kind === "project" && value.projectId === p.id ? value.taskId : null;
    if (!now) { onChange(null); setHalf(p.id); }
    setMenu({ title: "Task", anchor, items: p.tasks.map((t) => ({ id: t.id, label: t.name, on: t.id === now, pick: () => done(p, t.id) })) });
  };
  const open = (id: string, anchor?: HTMLElement) => {
    setAt(id); setGroup(null); setQ(""); setMenu(null);
    if (isNew) onChange(null);
    const mine = projects.filter((p) => p.clientId === id), groups = groupsIn(mine);
    if (!anchor || groups.length < 2) return;
    setMenu({ title: mine[0].clientName, anchor, items: [
      { id: "", label: "All projects", count: mine.length, on: false, pick: () => { setGroup(null); setMenu(null); } },
      ...groups.map((g) => ({ id: g, label: g, count: mine.filter((p) => groupOf(p) === g).length, on: false, pick: () => { setGroup(g); setMenu(null); } })),
    ] });
  };
  const star = (id: string) => {
    const on = !starred.has(id), next = new Set(starred);
    if (on) next.add(id); else next.delete(id);
    setStarred(next);
    starProject(id, on).then((r) => { if (!r.ok) setStarred(starred); }, () => setStarred(starred));
  };

  // Every word has to match somewhere in the client, sub-client, code, project or task name.
  const terms = plain(q).split(/\s+/).filter(Boolean);
  const hits: TrackableProject[] = [], taskHits: { p: TrackableProject; t: TrackableProject["tasks"][number] }[] = [];
  if (terms.length) for (const p of projects) {
    const base = plain(`${p.clientName} ${p.groupName ?? ""} ${p.code ?? ""} ${p.name}`);
    if (terms.every((t) => base.includes(t))) hits.push(p);
    else if (tasks) for (const t of p.tasks) if (terms.every((w) => `${base} ${plain(t.name)}`.includes(w))) taskHits.push({ p, t });
  }
  const found = new Set([...hits, ...taskHits.map((x) => x.p)].map((p) => p.clientId));

  const card = (p: TrackableProject, t?: { id: string; name: string }) => {
    const on = t ? value?.kind === "project" && value.projectId === p.id && value.taskId === t.id : (half ?? chosen?.id) === p.id;
    return (
      <div key={p.id + (t?.id ?? "")} className={`group relative rounded-xl border transition-colors ${on ? "border-glow bg-live ring-1 ring-glow" : "border-slate-200 bg-surface hover:border-brand-500 hover:bg-brand-50"}`}>
        <button type="button" data-card aria-pressed={Boolean(on)} className={`flex h-full min-h-14 w-full flex-col justify-center rounded-xl py-2.5 pl-3.5 text-left ${stars && !t ? "pr-11" : "pr-3.5"}`}
          onClick={(e) => (t ? done(p, t.id) : chooseProject(p, e.currentTarget))}>
          <span className="font-semibold leading-snug">{p.name}</span>
          {(t || p.code) && <span className="mt-0.5 text-[13px] leading-snug text-slate-600">{t ? `${t.name} · ${p.clientName}` : p.code}</span>}
        </button>
        {stars && !t && (
          <button type="button" aria-label={`Star ${p.name}`} aria-pressed={starred.has(p.id)} title={starred.has(p.id) ? "Take off your starred projects" : "Add to your starred projects"} onClick={() => star(p.id)}
            className={`absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg ${starred.has(p.id) ? "text-glow" : "text-slate-400 hover:text-glow"}`}>
            <Icon name="star" className={`h-[18px] w-[18px] ${starred.has(p.id) ? "!fill-current" : ""}`} />
          </button>
        )}
      </div>
    );
  };
  const section = (name: string, cards: ReactNode) => (
    <section key={name} className="mb-5 last:mb-0">
      {name && <h3 className="mb-2 text-sm font-semibold text-slate-600">{name}</h3>}
      <div className="grid gap-2 sm:grid-cols-2">{cards}</div>
    </section>
  );
  const grouped = (list: TrackableProject[], by: (p: TrackableProject) => string) => [...new Set(list.map(by))].sort((a, b) => Number(a === OTHER) - Number(b === OTHER) || a.localeCompare(b)).map((g) => section(g, list.filter((p) => by(p) === g).map((p) => card(p))));

  const inClient = projects.filter((p) => p.clientId === at), groups = groupsIn(inClient);
  const heading = terms.length ? "Search results" : isNew ? "Project not listed" : at === "recent" ? "Recent" : at === "starred" ? "Starred" : inClient[0]?.clientName;
  const body = () => {
    if (projects.length === 0) return <p className="text-slate-600">You aren&apos;t assigned to any active projects yet. Ask an administrator to add you.</p>;
    if (terms.length) return hits.length + taskHits.length === 0 ? <p className="text-slate-600">Nothing matches “{q}”.</p> : <>{grouped(hits.slice(0, 40), owner)}{taskHits.length > 0 && section("Tasks", taskHits.slice(0, 20).map(({ p, t }) => card(p, t)))}</>;
    if (value?.kind === "new") return (
      <div className="max-w-lg space-y-4">
        <p className="text-slate-600">Track your time now. An administrator will set the project up, and your time moves to it.</p>
        <div><label className="label" htmlFor="newProject">Project name</label><input id="newProject" autoFocus className="input" maxLength={200} value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} /></div>
        <div><label className="label" htmlFor="newClient">Client</label><input id="newClient" className="input" maxLength={200} list="client-names" value={value.client} onChange={(e) => onChange({ ...value, client: e.target.value })} /></div>
        <datalist id="client-names">{clients.map((c) => <option key={c.id} value={c.name} />)}</datalist>
      </div>
    );
    if (at === "recent") return recents.length ? section("", recents.map(({ p, t }) => card(p, t))) : <p className="text-slate-600">What you track will show here, ready to pick again.</p>;
    if (at === "starred") return starred.size ? grouped(projects.filter((p) => starred.has(p.id)), owner) : <p className="text-slate-600">Click the star on a project to keep it here.</p>;
    return grouped(group ? inClient.filter((p) => groupOf(p) === group) : inClient, (p) => (groups.length ? groupOf(p) : ""));
  };

  const side = (id: string, label: string, extra: ReactNode, onClick: (e: React.MouseEvent<HTMLButtonElement>) => void, icon?: "clock" | "star") => {
    const on = !terms.length && !isNew && at === id;
    return (
      <button key={id} type="button" aria-current={on || undefined} onClick={onClick}
        className={`flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm leading-snug max-sm:px-2 max-sm:text-[13px] ${on ? "bg-white/20 font-semibold text-white" : "text-white/90 hover:bg-white/10 hover:text-white"}`}>
        {icon && <Icon name={icon} className={`h-4 w-4 max-sm:hidden ${on ? "text-glow-hover" : ""}`} />}<span className="min-w-0 flex-1">{label}</span>{extra}
      </button>
    );
  };
  const count = (n: number) => <span className="text-[13px] font-normal tabular-nums text-white/70 max-sm:hidden">{n}</span>;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 p-2 sm:p-4 sm:pt-[5vh]" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); if (menu) setMenu(null); else onClose(); } }}
        onMouseDown={(e) => { e.stopPropagation(); if (menu && !(e.target as HTMLElement).closest("[role=group]")) setMenu(null); }}
        className="relative flex h-[min(760px,96dvh)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-surface shadow-2xl sm:h-[min(740px,90dvh)]">
        <div className="flex min-h-0 flex-1">
          <nav aria-label="Clients" style={{ background: "var(--nav, #244c5a)" }} className="flex w-[118px] shrink-0 flex-col text-white sm:w-60">
            <div className="px-4 pb-3 pt-4 max-sm:px-3"><h2 className="text-lg font-bold leading-tight max-sm:text-[15px]">{title}</h2>{detail && <p className="mt-0.5 text-sm text-white/80 max-sm:text-[13px]">{detail}</p>}</div>
            <div className="fade-scroll min-h-0 flex-1 px-2 pb-6">
              {!terms.length && (<>
                {tasks && side("recent", "Recent", null, () => open("recent"), "clock")}
                {stars && side("starred", "Starred", starred.size > 0 && count(starred.size), () => open("starred"), "star")}
                <div className="mx-2.5 mb-1 mt-3 border-t border-white/20 pt-3 text-[13px] text-white/70">Clients</div>
              </>)}
              {clients.filter((c) => !terms.length || found.has(c.id)).map((c) => side(c.id, c.name, groupsIn(projects.filter((p) => p.clientId === c.id)).length > 1 ? <Icon name="next" className="h-3.5 w-3.5 text-white/70" /> : count(c.count), (e) => open(c.id, e.currentTarget)))}
            </div>
            {allowNew && <button type="button" className="border-t border-white/20 px-4 py-3 text-left text-sm font-medium text-white hover:bg-white/10 max-sm:px-3 max-sm:text-[13px]"
              onClick={() => { onChange({ kind: "new", name: q.trim(), client: inClient[0]?.clientName ?? "" }); setHalf(null); setQ(""); setMenu(null); }}>Project not listed</button>}
          </nav>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-center gap-2 px-3 pt-3 sm:px-5 sm:pt-4">
              <div className="relative min-w-0 flex-1">
                <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-500" />
                <input autoFocus={!value} type="search" aria-label={tasks ? "Search clients, projects and tasks" : "Search clients and projects"} placeholder={tasks ? "Search clients, projects, tasks or codes" : "Search clients, projects or codes"}
                  className="input pl-10" value={q} onChange={(e) => { setQ(e.target.value); setMenu(null); }}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (terms.length) e.currentTarget.closest("[role=dialog]")?.querySelector<HTMLElement>("[data-card]")?.click(); } }} />
              </div>
              <button type="button" aria-label="Close" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100" onClick={onClose}><Icon name="close" /></button>
            </div>
            <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-5 pt-4 sm:px-5" onScroll={() => menu && setMenu(null)}>
              <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                <h3 className="text-lg font-bold">{heading}</h3>
                {!terms.length && !isNew && group && groups.length > 0 && <button type="button" className="text-sm font-medium text-brand-700 hover:underline" onClick={() => setGroup(null)}>Show all {inClient.length} projects</button>}
              </div>
              {body()}
            </div>
          </div>
        </div>
        {children && <div className="border-t border-slate-200 bg-slate-50 px-3 py-3 sm:px-5 sm:py-4">{children}</div>}
        {menu && <Flyout menu={menu} onClose={() => setMenu(null)} />}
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
