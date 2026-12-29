"use client";
import { holidayKind } from "@/lib/leave";
import { useMemo, useState, useTransition } from "react";
import type { Recent, TrackableProject } from "@/lib/data/projects";
import { ProjectPicker, type Picked } from "@/components/project-picker";
import type { EntryDTO } from "./page";
import { addDays, parseHours, formatHours, formatDateLong, weekdayShort, formatDateShort } from "@/lib/time";
import { saveWeekCell, copyPreviousRows } from "./actions";
import { AutoButton, AutoResults, useAutoMarks, type AutoInfo } from "./auto";
import { TimeHeader, SubmissionBanner, WeekStep } from "./time-header";
import { WeekSubmit } from "./day-view";

type Props = {
  auto: AutoInfo | null;
  date: string; today: string; weekStart: string; days: string[];
  entries: EntryDTO[]; projects: TrackableProject[]; recent: Recent[]; format: "hhmm" | "decimal"; requireNotes: boolean; through: string | null;
  submissionStatus: string | null; reviewNote: string | null; hasUnsubmitted: boolean;
  timeOff: { start: string; end: string; type: string }[];
  holidays: { date: string; name: string; statutory: boolean; hours: number }[];
};

/** A row is a project and task, or a project that isn't set up yet: waiting (proposalId) or just typed in (newProject). */
type Row = { projectId: string; taskId: string; proposalId?: string | null; newProject?: { name: string; client: string } };
const named = (n: string, c: string) => `new:${n.toLowerCase()}|${c.toLowerCase()}`;
const key = (r: Row) => (r.newProject ? named(r.newProject.name, r.newProject.client) : `${r.projectId}:${r.taskId}:${r.proposalId ?? ""}`);
const rowOf = (e: EntryDTO): Row => ({ projectId: e.projectId, taskId: e.taskId, proposalId: e.proposal?.id ?? null });

export function WeekView(p: Props) {
  const fmt = (h: number) => formatHours(h, p.format);
  const marks = useAutoMarks();
  const [extraRows, setExtraRows] = useState<Row[]>([]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  /** Hours typed into a cell with no description yet. They save once one is entered. */
  const [asking, setAsking] = useState<{ row: Row; date: string; hours: string; name: string } | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => { setError(null); const r = await fn(); if (!r.ok) setError(r.error ?? "Failed"); });

  const lookup = useMemo(() => {
    const projects = new Map(p.projects.map((x) => [x.id, x]));
    const fromEntries = new Map(p.entries.map((e) => [key(rowOf(e)), { project: e.projectName, client: e.clientName, task: e.taskName }]));
    return (r: Row) => {
      const known = fromEntries.get(key(r));
      if (known) return known;
      if (r.newProject) return { project: r.newProject.name, client: r.newProject.client || "client not given", task: "Not set up yet" };
      const proj = projects.get(r.projectId);
      return { project: proj?.name ?? "?", client: proj?.clientName ?? "", task: proj?.tasks.find((t) => t.id === r.taskId)?.name ?? "?" };
    };
  }, [p.entries, p.projects]);

  const rows = useMemo(() => {
    const seen = new Map<string, Row>();
    const waiting = new Set<string>();
    for (const e of p.entries) { seen.set(key(rowOf(e)), rowOf(e)); if (e.proposal) waiting.add(named(e.proposal.name, e.proposal.client)); }
    for (const r of extraRows) if (!waiting.has(key(r)) && !seen.has(key(r))) seen.set(key(r), r);
    return [...seen.values()];
  }, [p.entries, extraRows]);

  const cell = (r: Row, d: string) => p.entries.filter((e) => e.date === d && key(rowOf(e)) === key(r));
  const holidayOn = (d: string) => p.holidays.find((h) => h.date === d);
  const holidayTotal = p.holidays.reduce((s, h) => s + h.hours, 0);
  const dayTotal = (d: string) => (holidayOn(d)?.hours ?? 0) + p.entries.filter((e) => e.date === d).reduce((s, e) => s + e.hours, 0);
  const rowTotal = (r: Row) => p.entries.filter((e) => key(rowOf(e)) === key(r)).reduce((s, e) => s + e.hours, 0);
  const weekTotal = holidayTotal + p.entries.reduce((s, e) => s + e.hours, 0);

  const copyRows = () =>
    start(async () => {
      const res = await copyPreviousRows(p.weekStart);
      if (!res.ok) return setError(res.error);
      if (res.rows.length === 0) return setError("No earlier timesheet to copy from.");
      setExtraRows((x) => [...x, ...res.rows]);
    });

  return (
    <div>
      <TimeHeader view="week" date={p.date} today={p.today} weekStart={p.weekStart} auto={p.auto && <AutoButton info={p.auto} view="week" date={p.date} today={p.today} />} />
      <SubmissionBanner status={p.submissionStatus} note={p.reviewNote} />
      <AutoResults />
      {p.timeOff.length > 0 && (
        <div className="mb-4 rounded-md border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm text-sky-800">
          Time off this week: {p.timeOff.map((t) => `${t.type} ${formatDateShort(t.start)}${t.end !== t.start ? `–${formatDateShort(t.end)}` : ""}`).join(", ")}
        </div>
      )}
      {error && <p className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <th className="px-4 py-2 text-left font-semibold"><div className="flex items-center justify-between gap-2">Project / Task<span className="flex h-8"><WeekStep back view="week" to={addDays(p.date, -7)} /><WeekStep view="week" to={addDays(p.date, 7)} /></span></div></th>
              {p.days.map((d) => (
                <th key={d} className={`w-20 px-1 py-2.5 text-center font-semibold ${d === p.today ? "text-brand-700" : ""} ${holidayOn(d) ? "stat-pattern" : ""}`}>
                  {weekdayShort(d)}<div className="text-xs font-normal text-slate-400">{formatDateShort(d)}</div>
                </th>
              ))}
              <th className="w-20 px-3 py-2.5 text-right font-semibold">Total</th>
            </tr>
          </thead>
          <tbody>
            {p.holidays.length > 0 && (
              <tr className="border-b border-slate-100">
                <td className="px-4 py-2">
                  <div className="font-semibold text-slate-900">Holidays</div>
                  <div className="text-slate-600">{p.holidays.map((h) => <div key={h.date}>{h.name}: {holidayKind(h.statutory).toLowerCase().replace("aurora", "Aurora")}</div>)}</div>
                </td>
                {p.days.map((d) => {
                  const h = holidayOn(d);
                  return (
                    <td key={d} title={h && `${h.name}: ${holidayKind(h.statutory)}`} className={`px-1 py-2 text-center ${h ? "stat-pattern" : ""}`}>
                      {h && h.hours > 0 && <span className="inline-block w-16 rounded-md bg-surface py-1.5 font-semibold tabular-nums">{fmt(h.hours)}</span>}
                    </td>
                  );
                })}
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{holidayTotal > 0 && fmt(holidayTotal)}</td>
              </tr>
            )}
            {rows.length === 0 && (
              <tr><td colSpan={9} className="p-10 text-center text-slate-500">No time this week. Add a row to start filling in your timesheet.</td></tr>
            )}
            {rows.map((r) => {
              const info = lookup(r);
              return (
                <tr key={key(r)} className="border-b border-slate-100">
                  <td className="px-4 py-2">
                    <div className="font-semibold text-slate-900">{info.project} <span className="font-normal text-slate-500">({info.client})</span></div>
                    <div className="text-slate-600">{info.task}</div>
                  </td>
                  {p.days.map((d) => {
                    const es = cell(r, d);
                    const total = es.reduce((s, e) => s + e.hours, 0);
                    const editable = es.length <= 1 && !es.some((e) => e.locked || e.timerStartedAt) && !(p.through && d <= p.through);
                    return (
                      <td key={d} className={`px-1 py-2 text-center ${holidayOn(d) ? "stat-pattern" : ""}`}>
                        <WeekCell
                          key={`${key(r)}:${d}:${total}:${asking?.date === d && key(asking.row) === key(r)}`}
                          value={total ? fmt(total) : ""}
                          editable={editable}
                          auto={es.some((e) => marks.has(e.id))}
                          running={es.some((e) => e.timerStartedAt)}
                          title={!editable ? (es.length > 1 ? "Several entries: edit in Day view" : "Locked") : es[0]?.notes ?? undefined}
                          onSave={(v) => {
                            if (p.requireNotes && !es[0]?.notes && (parseHours(v) ?? 1) > 0) setAsking({ row: r, date: d, hours: v, name: `${info.project}, ${formatDateLong(d)}` });
                            else run(() => saveWeekCell({ ...r, date: d, hours: v }));
                          }}
                        />
                      </td>
                    );
                  })}
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{fmt(rowTotal(r))}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="bg-slate-50">
              <td className="px-4 py-3">
                <div className="flex flex-wrap gap-2">
                  <button className="btn-secondary" onClick={() => setAdding(true)}>+ Add row</button>
                  {rows.length === 0 && <button className="btn-secondary" disabled={pending} onClick={copyRows}>Copy rows from last timesheet</button>}
                </div>
              </td>
              {p.days.map((d) => <td key={d} className="px-1 py-3 text-center font-semibold tabular-nums">{fmt(dayTotal(d))}</td>)}
              <td className="px-3 py-3 text-right text-base font-bold tabular-nums">{fmt(weekTotal)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <WeekSubmit weekStart={p.weekStart} status={p.submissionStatus} hasUnsubmitted={p.hasUnsubmitted} pending={pending} run={run} />

      {adding && <AddRowDialog projects={p.projects} recent={p.recent} onClose={() => setAdding(false)} onAdd={(r) => { setExtraRows((x) => [...x, r]); setAdding(false); }} />}
      {asking && (
        <DescribeDialog title={asking.name} hours={asking.hours} pending={pending} onClose={() => setAsking(null)}
          onSave={(notes) => start(async () => {
            const res = await saveWeekCell({ ...asking.row, date: asking.date, hours: asking.hours, notes });
            setError(res.ok ? null : res.error); setAsking(null);
          })} />
      )}
    </div>
  );
}

function WeekCell(props: { value: string; editable: boolean; running: boolean; auto: boolean; title?: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(props.value);
  return (
    <input
      aria-label="Hours"
      title={props.title}
      disabled={!props.editable}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v.trim() !== props.value && props.onSave(v)}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className={`w-16 rounded-md border px-1 py-1.5 text-center tabular-nums outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 ${
        props.running ? "border-glow bg-live font-semibold" : props.auto ? "auto-mark border-brand-500 font-semibold" : "border-slate-300"
      } disabled:bg-slate-100 disabled:text-slate-500`}
    />
  );
}

function DescribeDialog(props: { title: string; hours: string; pending: boolean; onClose: () => void; onSave: (notes: string) => void }) {
  const [notes, setNotes] = useState("");
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-24" onMouseDown={props.onClose}>
      <form role="dialog" aria-modal="true" aria-label="Describe the work" className="card w-full max-w-2xl p-6" onMouseDown={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); if (notes.trim()) props.onSave(notes); }}>
        <h2 className="text-lg font-bold">What did you work on?</h2>
        <p className="mb-4 text-sm text-slate-500">{props.title} · {props.hours}</p>
        <label className="label" htmlFor="describe">Description</label>
        <textarea id="describe" autoFocus rows={3} className="input mb-5" value={notes} onChange={(e) => setNotes(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (notes.trim()) props.onSave(notes); } }} />
        <div className="flex gap-2">
          <button className="btn-primary" disabled={props.pending || !notes.trim()}>Save</button>
          <button type="button" className="btn-secondary" onClick={props.onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

function AddRowDialog(props: { projects: TrackableProject[]; recent: Recent[]; onClose: () => void; onAdd: (r: Row) => void }) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const isNew = picked?.kind === "new";
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 pt-24" onMouseDown={props.onClose}>
      <div role="dialog" aria-modal="true" aria-label="Add row" className="card w-full max-w-2xl p-6" onMouseDown={(e) => e.stopPropagation()}>
        <h2 className="mb-4 text-lg font-bold">Add row</h2>
        <ProjectPicker projects={props.projects} recent={props.recent} value={picked} onChange={setPicked} allowNew />
        {isNew && (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div><label className="label" htmlFor="rowProject">New project name</label><input id="rowProject" className="input" maxLength={200} value={picked.name} onChange={(e) => setPicked({ ...picked, name: e.target.value })} /></div>
            <div><label className="label" htmlFor="rowClient">Client</label><input id="rowClient" className="input" maxLength={200} value={picked.client} onChange={(e) => setPicked({ ...picked, client: e.target.value })} /></div>
          </div>
        )}
        <div className="mt-5 flex gap-2">
          <button className="btn-primary" disabled={!picked || (isNew && !picked.name.trim())}
            onClick={() => picked && props.onAdd(picked.kind === "new" ? { projectId: "", taskId: "", newProject: { name: picked.name.trim(), client: picked.client.trim() } } : { projectId: picked.projectId, taskId: picked.taskId })}>Add row</button>
          <button className="btn-secondary" onClick={props.onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
