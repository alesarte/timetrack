"use client";
import Link from "next/link";
import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { ProjectField, type Picked } from "@/components/project-picker";
import type { TrackableProject } from "@/lib/data/projects";
import { useExistingProject as moveToExisting } from "./actions";

type Request = { id: string; name: string; clientName: string | null; requestedBy: string; entries: number; hours: string; people: number; notes: string[] };

/** Projects the team has logged time to that aren't set up yet. */
export function ProjectRequests({ requests, projects }: { requests: Request[]; projects: TrackableProject[] }) {
  const [moving, setMoving] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  return (
    <section className="card mb-6 border-amber-300" aria-label="Projects to set up">
      <h2 className="border-b border-slate-100 px-5 py-3 font-bold">Projects to set up</h2>
      <ul className="divide-y divide-slate-100">
        {requests.map((r) => (
          <li key={r.id} className="px-5 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0">
                <div className="font-semibold">{r.name}{r.clientName && <span className="font-normal text-slate-500"> ({r.clientName})</span>}</div>
                <div className="text-sm text-slate-500">{r.requestedBy}{r.people > 1 && ` and ${r.people - 1} other${r.people > 2 ? "s" : ""}`} · {r.hours} hours{r.notes.length > 0 && ` · ${r.notes.join("; ")}`}</div>
              </div>
              <div className="ml-auto flex gap-2">
                <Link className="btn-primary" href={`/projects/new?request=${r.id}`}>Set up project</Link>
                <button type="button" className="btn-secondary" onClick={() => { setPicked(null); setMoving(moving === r.id ? null : r.id); }}>It already exists</button>
              </div>
            </div>
            {moving === r.id && (
              <ActionForm action={moveToExisting.bind(null, r.id)} submitLabel="Move the time here" className="mt-3 max-w-lg">
                <input type="hidden" name="target" value={picked?.kind === "project" ? `${picked.projectId}:${picked.taskId}` : ""} />
                <ProjectField title="Move the time to" stars={false} startOpen projects={projects} value={picked} onChange={setPicked} />
              </ActionForm>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
