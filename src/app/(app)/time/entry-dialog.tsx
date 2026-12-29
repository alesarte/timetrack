"use client";
import { useRef, useState, useTransition } from "react";
import { Icon } from "@/components/icons";
import { PickedLine, PickerWindow, type Picked } from "@/components/project-picker";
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
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [hours, setHours] = useState(entry ? formatHours(entry.hours, format) : "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!open) return null;
  const isToday = date === today;
  const willStartTimer = !entry && isToday && hours.trim() === "";
  const ready = Boolean(picked) && (!props.requireNotes || notes.trim() !== "") && (picked?.kind !== "new" || picked.name.trim() !== "");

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

  const day = formatDateLong(entry?.date ?? date);
  if (entry?.locked) {
    return (
      <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/55 p-4 sm:pt-16" onMouseDown={onClose} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
        <div className="card w-full max-w-lg p-6" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Time entry">
          <h2 className="text-lg font-bold">{day}</h2>
          <p className="mt-3 font-semibold">{entry.projectName}</p>
          <p className="text-slate-600">{entry.clientName} · {entry.taskName}</p>
          {entry.notes && <p className="mt-3 whitespace-pre-wrap">{entry.notes}</p>}
          <p className="mt-3 text-2xl font-semibold tabular-nums">{formatHours(entry.hours, format)}</p>
          <button type="button" autoFocus className="btn-secondary mt-5" onClick={onClose}>Close</button>
        </div>
      </div>
    );
  }

  const choose = (v: Picked | null) => {
    setPicked(v);
    // Straight on to the description once there is somewhere for the time to go.
    if (v?.kind === "project") requestAnimationFrame(() => notesRef.current?.focus());
  };
  const known = picked?.kind !== "project" || projects.some((p) => p.id === picked.projectId);

  return (
    <PickerWindow title={entry ? "Edit entry" : props.timer ? "Start a timer" : "Track time"} detail={day} projects={projects} recent={props.recent} value={picked} onChange={choose} onClose={onClose} allowNew>
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="mb-2.5 flex items-start justify-between gap-4">
          <div className="min-w-0 leading-snug" aria-live="polite">{known ? <PickedLine value={picked} projects={projects} empty="Choose a project and task" /> : <span><span className="text-slate-600">{entry?.clientName} › </span><b className="font-semibold">{entry?.projectName} › {entry?.taskName}</b></span>}</div>
          {entry && <button type="button" onClick={remove} disabled={pending} className="btn-danger-link shrink-0">Delete entry</button>}
        </div>
        <div className="flex flex-wrap items-start gap-2.5">
          <textarea id="notes" ref={notesRef} rows={1} aria-label={props.requireNotes ? "Description" : "Description (optional)"} className="input field-sizing-content max-h-36 min-h-12 min-w-0 resize-none py-3 max-sm:basis-full sm:flex-1" placeholder={props.requireNotes ? "What did you work on?" : "What did you work on? (optional)"}
            value={notes} onChange={(e) => setNotes(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (ready) submit(); } }} />
          {!props.timer && <input id="hours" aria-label="Hours" autoComplete="off" className="input h-12 !w-24 text-center text-xl font-semibold tabular-nums max-sm:flex-1" placeholder={isToday && !entry ? "0:00" : "Hours"} value={hours} onChange={(e) => setHours(e.target.value)} />}
          <button type="submit" disabled={pending || !ready} className={`h-12 min-w-32 max-sm:flex-1 ${willStartTimer ? "btn-go" : "btn-primary"}`}>{willStartTimer && <Icon name="stopwatch" className="h-[18px] w-[18px]" />}{willStartTimer ? "Start timer" : entry ? "Save changes" : "Save entry"}</button>
        </div>
        {error && <p role="alert" className="mt-2.5 rounded-md bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
      </form>
    </PickerWindow>
  );
}
