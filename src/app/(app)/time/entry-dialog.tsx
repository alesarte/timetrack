"use client";
import { useState, useTransition } from "react";
import { ProjectPicker, type Picked } from "@/components/project-picker";
import type { Recent, TrackableProject } from "@/lib/data/projects";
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
  recent: Recent[];
  entry?: EntryDTO | null;
  format: "hhmm" | "decimal";
  requireNotes: boolean;
}) {
  const { open, onClose, date, today, projects, entry, format } = props;
  const [picked, setPicked] = useState<Picked | null>(
    entry?.proposal ? { kind: "new", name: entry.proposal.name, client: entry.proposal.client } : entry ? { kind: "project", projectId: entry.projectId, taskId: entry.taskId } : null,
  );
  const clientNames = [...new Set(projects.map((p) => p.clientName))];
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [hours, setHours] = useState(entry ? formatHours(entry.hours, format) : "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!open) return null;
  const isToday = date === today;
  const willStartTimer = !entry && isToday && hours.trim() === "";

  const submit = () =>
    start(async () => {
      setError(null);
      if (!picked) return setError("Choose a project and a task.");
      const payload = { ...(picked.kind === "new" ? { newProject: { name: picked.name, client: picked.client } } : { projectId: picked.projectId, taskId: picked.taskId }), date: entry?.date ?? date, hours, notes };
      const res = entry ? await updateEntry(entry.id, payload) : await createEntry(payload);
      if (!res.ok) return setError(res.error);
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
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 overflow-y-auto p-4 sm:pt-16" onMouseDown={onClose}>
      <div className="card w-full max-w-2xl p-6" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <h2 className="mb-1 text-lg font-bold">{entry ? "Edit time entry" : props.timer ? "Start a timer" : "New time entry"}</h2>
        <p className="mb-5 text-sm text-slate-500">{formatDateLong(entry?.date ?? date)}</p>

          <form
            onSubmit={(e) => { e.preventDefault(); submit(); }}
            className="space-y-4"
          >
            <div>
              <span className="label">Project and task</span>
              {entry?.locked
                ? <p>{entry.projectName} ({entry.clientName}) · {entry.taskName}</p>
                : <ProjectPicker projects={projects} recent={props.recent} value={picked} onChange={setPicked} allowNew />}
              {picked?.kind === "new" && !entry?.locked && (
                <div className="mt-3 grid gap-3 rounded-md bg-slate-50 p-3 sm:grid-cols-2">
                  <div><label className="label" htmlFor="newProject">New project name</label><input id="newProject" className="input" maxLength={200} value={picked.name} onChange={(e) => setPicked({ ...picked, name: e.target.value })} /></div>
                  <div><label className="label" htmlFor="newClient">Client</label><input id="newClient" className="input" maxLength={200} list="client-names" value={picked.client} onChange={(e) => setPicked({ ...picked, client: e.target.value })} /></div>
                  <datalist id="client-names">{clientNames.map((c) => <option key={c} value={c} />)}</datalist>
                  <p className="text-[13px] text-slate-600 sm:col-span-2">An administrator will set the project up, then your time moves to it.</p>
                </div>
              )}
            </div>
            <div className="flex gap-3">
              <div className="flex-1">
                <label className="label" htmlFor="notes">Description{!props.requireNotes && " (optional)"}</label>
                <textarea id="notes" rows={3} className="input" placeholder="What did you work on?" disabled={entry?.locked} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
              <div className="w-28" hidden={props.timer}>
                <label className="label" htmlFor="hours">Hours</label>
                <input id="hours" className="input text-center text-lg font-semibold" placeholder={isToday && !entry ? "0:00" : ""}
                  value={hours} onChange={(e) => setHours(e.target.value)} disabled={entry?.locked} />
              </div>
            </div>
            {error && <p className="rounded-md bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
            <div className="flex items-center gap-2 pt-1">
              <button type="submit" disabled={pending || !picked || (props.requireNotes && !notes.trim()) || (picked.kind === "new" && !picked.name.trim()) || entry?.locked} className={willStartTimer ? "btn-go" : "btn-primary"}>
                {willStartTimer ? "Start timer" : entry ? "Update entry" : "Save entry"}
              </button>
              <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
              {entry && !entry.locked && (
                <button type="button" onClick={remove} disabled={pending} className="btn-danger-link ml-auto">Delete</button>
              )}
            </div>
          </form>
      </div>
    </div>
  );
}
