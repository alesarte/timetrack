"use client";
import { holidayKind } from "@/lib/leave";
import { useMemo, useState, useTransition } from "react";
import type { TrackableProject } from "@/lib/data/projects";
import type { EntryDTO } from "./page";
import { formatHours, weekdayShort, formatDateShort } from "@/lib/time";
import { saveWeekCell, copyPreviousRows } from "./actions";
import { TimeHeader, SubmissionBanner } from "./time-header";
import { WeekSubmit } from "./day-view";

type Props = {
  date: string; today: string; weekStart: string; days: string[];
  entries: EntryDTO[]; projects: TrackableProject[]; format: "hhmm" | "decimal";
  submissionStatus: string | null; reviewNote: string | null; hasUnsubmitted: boolean;
  timeOff: { start: string; end: string; type: string }[];
  holidays: { date: string; name: string; statutory: boolean; hours: number }[];
};

type Row = { projectId: string; taskId: string };
const key = (r: Row) => `${r.projectId}:${r.taskId}`;

export function WeekView(p: Props) {
  const fmt = (h: number) => formatHours(h, p.format);
  const [extraRows, setExtraRows] = useState<Row[]>([]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => { setError(null); const r = await fn(); if (!r.ok) setError(r.error ?? "Failed"); });

  const lookup = useMemo(() => {
    const projects = new Map(p.projects.map((x) => [x.id, x]));
    const fromEntries = new Map(p.entries.map((e) => [key(e), { project: e.projectName, client: e.clientName, task: e.taskName }]));
    return (r: Row) => {
      const known = fromEntries.get(key(r));
      if (known) return known;
      const proj = projects.get(r.projectId);
      return { project: proj?.name ?? "?", client: proj?.clientName ?? "", task: proj?.tasks.find((t) => t.id === r.taskId)?.name ?? "?" };
    };
  }, [p.entries, p.projects]);

  const rows = useMemo(() => {
    const seen = new Map<string, Row>();
    for (const e of p.entries) seen.set(key(e), { projectId: e.projectId, taskId: e.taskId });
    for (const r of extraRows) if (!seen.has(key(r))) seen.set(key(r), r);
    return [...seen.values()];
  }, [p.entries, extraRows]);

  const cell = (r: Row, d: string) => p.entries.filter((e) => e.date === d && key(e) === key(r));
  const holidayOn = (d: string) => p.holidays.find((h) => h.date === d);
  const holidayTotal = p.holidays.reduce((s, h) => s + h.hours, 0);
  const dayTotal = (d: string) => (holidayOn(d)?.hours ?? 0) + p.entries.filter((e) => e.date === d).reduce((s, e) => s + e.hours, 0);
  const rowTotal = (r: Row) => p.entries.filter((e) => key(e) === key(r)).reduce((s, e) => s + e.hours, 0);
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
      <TimeHeader view="week" date={p.date} today={p.today} weekStart={p.weekStart} />
      <SubmissionBanner status={p.submissionStatus} note={p.reviewNote} />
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
              <th className="px-4 py-2.5 text-left font-semibold">Project / Task</th>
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
                    const editable = es.length <= 1 && !es.some((e) => e.locked || e.timerStartedAt);
                    return (
                      <td key={d} className={`px-1 py-2 text-center ${holidayOn(d) ? "stat-pattern" : ""}`}>
                        <WeekCell
                          key={`${key(r)}:${d}:${total}`}
                          value={total ? fmt(total) : ""}
                          editable={editable}
                          running={es.some((e) => e.timerStartedAt)}
                          title={!editable ? (es.length > 1 ? "Several entries: edit in Day view" : "Locked") : undefined}
                          onSave={(v) => run(() => saveWeekCell({ ...r, date: d, hours: v }))}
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

      {adding && <AddRowDialog projects={p.projects} onClose={() => setAdding(false)} onAdd={(r) => { setExtraRows((x) => [...x, r]); setAdding(false); }} />}
    </div>
  );
}

function WeekCell(props: { value: string; editable: boolean; running: boolean; title?: string; onSave: (v: string) => void }) {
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
        props.running ? "border-glow bg-live font-semibold" : "border-slate-300"
      } disabled:bg-slate-100 disabled:text-slate-500`}
    />
  );
}

function AddRowDialog(props: { projects: TrackableProject[]; onClose: () => void; onAdd: (r: Row) => void }) {
  const [projectId, setProjectId] = useState(props.projects[0]?.id ?? "");
  const project = props.projects.find((x) => x.id === projectId);
  const [taskId, setTaskId] = useState(project?.tasks[0]?.id ?? "");
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-24" onMouseDown={props.onClose}>
      <div className="card w-full max-w-md p-6" onMouseDown={(e) => e.stopPropagation()}>
        <h2 className="mb-4 text-lg font-bold">Add row</h2>
        <label className="label">Project</label>
        <select className="input mb-3" value={projectId} onChange={(e) => { setProjectId(e.target.value); setTaskId(props.projects.find((x) => x.id === e.target.value)?.tasks[0]?.id ?? ""); }}>
          {props.projects.map((x) => <option key={x.id} value={x.id}>{x.clientName} – {x.name}</option>)}
        </select>
        <label className="label">Task</label>
        <select className="input mb-5" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
          {project?.tasks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <div className="flex gap-2">
          <button className="btn-primary" disabled={!taskId} onClick={() => props.onAdd({ projectId, taskId })}>Add row</button>
          <button className="btn-secondary" onClick={props.onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
