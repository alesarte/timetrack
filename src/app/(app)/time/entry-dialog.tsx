"use client";
import { useMemo, useState, useTransition } from "react";
import type { TrackableProject } from "@/lib/data/projects";
import type { EntryDTO } from "./page";
import { createEntry, updateEntry, deleteEntry } from "./actions";
import { formatHours, formatDateLong } from "@/lib/time";

export function EntryDialog(props: {
  open: boolean;
  /** Opened from the timer button: no hours box, it just starts counting. */
  timer?: boolean;
  onClose: () => void;
  date: string;
  today: string;
  projects: TrackableProject[];
  entry?: EntryDTO | null;
  format: "hhmm" | "decimal";
}) {
  const { open, onClose, date, today, projects, entry, format } = props;
  const lastProject = typeof window !== "undefined" ? window.localStorage.getItem("tt:lastProject") : null;
  const initialProject = entry?.projectId ?? (projects.find((p) => p.id === lastProject)?.id || projects[0]?.id || "");
  const [projectId, setProjectId] = useState(initialProject);
  const project = projects.find((p) => p.id === projectId);
  const [taskId, setTaskId] = useState(entry?.taskId ?? project?.tasks[0]?.id ?? "");
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [hours, setHours] = useState(entry ? formatHours(entry.hours, format) : "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const grouped = useMemo(() => {
    const m = new Map<string, TrackableProject[]>();
    for (const p of projects) m.set(p.clientName, [...(m.get(p.clientName) ?? []), p]);
    return [...m.entries()];
  }, [projects]);

  if (!open) return null;
  const isToday = date === today;
  const willStartTimer = !entry && isToday && hours.trim() === "";

  const submit = () =>
    start(async () => {
      setError(null);
      const payload = { projectId, taskId, date: entry?.date ?? date, hours, notes };
      const res = entry ? await updateEntry(entry.id, payload) : await createEntry(payload);
      if (!res.ok) return setError(res.error);
      window.localStorage.setItem("tt:lastProject", projectId);
      onClose();
    });

  const remove = () =>
    start(async () => {
      if (!entry || !confirm("Delete this time entry?")) return;
      const res = await deleteEntry(entry.id);
      if (!res.ok) return setError(res.error);
      onClose();
    });

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-24" onMouseDown={onClose}>
      <div className="card w-full max-w-lg p-6" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <h2 className="mb-1 text-lg font-bold">{entry ? "Edit time entry" : props.timer ? "Start a timer" : "New time entry"}</h2>
        <p className="mb-5 text-sm text-slate-500">{formatDateLong(entry?.date ?? date)}</p>

        {projects.length === 0 ? (
          <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
            You are not assigned to any active projects. Ask a manager to add you to one.
          </p>
        ) : (
          <form
            onSubmit={(e) => { e.preventDefault(); submit(); }}
            className="space-y-4"
          >
            <div>
              <label className="label" htmlFor="project">Project / Task</label>
              <select id="project" className="input mb-2" value={projectId} autoFocus
                onChange={(e) => {
                  setProjectId(e.target.value);
                  setTaskId(projects.find((p) => p.id === e.target.value)?.tasks[0]?.id ?? "");
                }}>
                {grouped.map(([client, ps]) => (
                  <optgroup key={client} label={client}>
                    {ps.map((p) => <option key={p.id} value={p.id}>{p.code ? `[${p.code}] ` : ""}{p.name}</option>)}
                  </optgroup>
                ))}
              </select>
              <select aria-label="Task" className="input" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
                {project?.tasks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
            <div className="flex gap-3">
              <div className="flex-1">
                <label className="label" htmlFor="notes">Notes (optional)</label>
                <textarea id="notes" rows={3} className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
              <div className="w-28" hidden={props.timer}>
                <label className="label" htmlFor="hours">Hours</label>
                <input id="hours" className="input text-center text-lg font-semibold" placeholder={isToday && !entry ? "0:00" : ""}
                  value={hours} onChange={(e) => setHours(e.target.value)} disabled={entry?.locked} />
              </div>
            </div>
            {error && <p className="rounded-md bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
            <div className="flex items-center gap-2 pt-1">
              <button type="submit" disabled={pending || !taskId || entry?.locked} className={willStartTimer ? "btn-go" : "btn-primary"}>
                {willStartTimer ? "Start timer" : entry ? "Update entry" : "Save entry"}
              </button>
              <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
              {entry && !entry.locked && (
                <button type="button" onClick={remove} disabled={pending} className="btn-danger-link ml-auto">Delete</button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
