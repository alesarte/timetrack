"use client";
import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { AutoResult } from "@/lib/auto/run";
import { Icon } from "@/components/icons";
import { formatDateLong } from "@/lib/time";
import { autoFill, autoUndo } from "./auto-actions";

export type AutoInfo = { microsoft: "connected" | "ready" | "off"; learned: { own: number; team: number }; said: string | null };

// What Auto last did. It lives in the page, not the database, so the shading survives moving
// between days and views and is gone at the next refresh.
type Mark = "added" | "changed";
type State = { marks: Map<string, Mark>; results: AutoResult[]; said: string | null };
let state: State = { marks: new Map(), results: [], said: null };
const listeners = new Set<() => void>();
const set = (next: State) => { state = next; listeners.forEach((l) => l()); };
const empty = state;
const useStore = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state, () => empty);
export const useAutoMarks = () => useStore().marks;

const TIPS = [
  "Name the client or project for each item. “Budget review for Riverside” beats “budget review”.",
  "Add what isn’t in Outlook or Teams: phone calls, travel, site visits, and reading or writing time.",
  "Give a rough length or time, such as “call with the architect, 30 minutes” or “drove to site 8 to 9:15”.",
  "Say when a meeting ran short, ran long or didn’t happen.",
  "Correct a draft instead of deleting it and starting again. Auto learns from what you change.",
];

export function AutoButton({ info, view, date, today }: { info: AutoInfo; view: "day" | "week"; date: string; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(info.said !== null);
  const close = () => { setOpen(false); sessionStorage.removeItem(KEEP); if (info.said) router.replace(`/time?date=${date}&view=${view}`, { scroll: false }); };
  return (
    <>
      <button className="btn-secondary" onClick={() => setOpen(true)} title="Fill in time from your calendar, email and Teams"><Icon name="sparkle" className="h-[18px] w-[18px]" />Auto</button>
      {open && <AutoDialog info={info} view={view} date={date} today={today} onClose={close} />}
    </>
  );
}

const SAID: Record<string, string> = {
  denied: "Microsoft didn’t give Timetrack permission. An administrator may need to approve it first.",
  other: "That was a different Microsoft account. Choose the one you use for Timetrack.",
  retry: "Connecting to Microsoft didn’t finish. Try again.",
  unavailable: "Microsoft 365 isn’t set up on this copy of Timetrack.",
};
const KEEP = "tt-auto-details";

function AutoDialog({ info, view, date, today, onClose }: { info: AutoInfo; view: "day" | "week"; date: string; today: string; onClose: () => void }) {
  const [scope, setScope] = useState(view);
  const [details, setDetails] = useState("");
  const [error, setError] = useState<string | null>(info.said ? SAID[info.said] ?? null : null);
  const [pending, start] = useTransition();
  // Kept as it's typed, so a trip to Microsoft and back doesn't lose it. Cleared when the window closes.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { const t = sessionStorage.getItem(KEEP); if (t) setDetails(t); }, []);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !pending) onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose, pending]);
  const future = view === "day" && date > today;
  const go = () => start(async () => {
    setError(null);
    const r = await autoFill({ scope, date, details });
    if (!r.result) return setError(r.error ?? "Something went wrong. Please try again.");
    const marks = new Map(state.marks);
    r.result.added.forEach((id) => marks.set(id, "added")); r.result.changed.forEach((id) => { if (!marks.has(id)) marks.set(id, "changed"); });
    set({ marks, results: [r.result], said: null });
    onClose();
  });
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 pt-10 sm:pt-16" onMouseDown={() => !pending && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Fill in time with Auto" className="card w-full max-w-xl p-6" onMouseDown={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-bold">Fill in time with Auto</h2>
        <p className="mt-1 text-sm text-slate-600">Auto reads your own calendar, email and Teams, then adds time entries with descriptions. Check them before you submit your week.</p>
        <div className="mt-4 flex overflow-hidden rounded-md border border-slate-300 text-sm font-medium" role="group" aria-label="What to fill in">
          {([["day", formatDateLong(date)], ["week", "The whole week"]] as const).map(([v, l]) => (
            <button key={v} type="button" aria-pressed={scope === v} disabled={pending} onClick={() => setScope(v)} className={`flex-1 px-3 py-2 ${v === "week" ? "border-l border-slate-300" : ""} ${scope === v ? "bg-tarn text-white" : "text-slate-600 hover:bg-slate-100"}`}>{l}</button>
          ))}
        </div>
        <label className="label mt-4" htmlFor="auto-details">Anything to add? (optional)</label>
        <textarea id="auto-details" rows={4} maxLength={4000} className="input" disabled={pending} value={details} onChange={(e) => { setDetails(e.target.value); sessionStorage.setItem(KEEP, e.target.value); }} placeholder="Phone call with the contractor, 30 minutes. Drove to site and back, 1.5 hours." />
        <details className="mt-3 rounded-md bg-slate-50 px-4 py-3 text-sm" open>
          <summary className="cursor-pointer font-semibold">Tips for better results</summary>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-slate-600">{TIPS.map((t) => <li key={t}>{t}</li>)}</ul>
        </details>
        {info.learned.team > 0 && <p className="mt-3 text-sm text-slate-600">Learning from {info.learned.own} of your corrections and {info.learned.team - info.learned.own} from the rest of the team.</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          {info.microsoft === "connected" && <span className="flex items-center gap-1.5 text-green-700"><Icon name="check" className="h-4 w-4" />Microsoft 365 is connected</span>}
          {/* Leaves the app for Microsoft, so it needs a full page load. */}
          {/* eslint-disable-next-line @next/next/no-location-assign-relative-destination */}
          {info.microsoft === "ready" && <><button type="button" className="btn-secondary" disabled={pending} onClick={() => { window.location.assign(`/api/auto/connect?date=${date}&view=${view}`); }}>Connect Microsoft 365</button><span className="text-slate-500">Or carry on with only what you typed.</span></>}
          {info.microsoft === "off" && <span className="text-slate-500">Microsoft 365 isn’t set up here, so Auto will use only what you type.</span>}
        </div>
        {error && <p role="alert" className="mt-4 rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {future && scope === "day" && <p className="mt-4 text-sm text-slate-600">This day hasn’t happened yet, so there’s nothing to read.</p>}
        <div className="mt-5 flex items-center gap-2">
          <button className="btn-primary" disabled={pending || (future && scope === "day") || (info.microsoft !== "connected" && !details.trim())} onClick={go}>{pending ? "Working on it…" : "Fill in my time"}</button>
          <button className="btn-secondary" disabled={pending} onClick={onClose}>Cancel</button>
          {pending && <span role="status" className="text-sm text-slate-500">This can take a minute.</span>}
        </div>
      </div>
    </div>
  );
}

/** What Auto did, with anything it couldn't place and a way back. */
export function AutoResults() {
  const { results, said } = useStore();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (said) return <p role="status" className="mb-4 rounded-md border border-slate-200 bg-surface px-4 py-2.5 text-sm">{said}</p>;
  const r = results[0];
  if (!r) return null;
  const n = (x: number, w: string) => `${x} ${x === 1 ? w : w.replace(/y$/, "ies")}`;
  const what = [r.added.length && `added ${n(r.added.length, "entry")}`, r.changed.length && `changed ${n(r.changed.length, "entry")}`].filter(Boolean).join(" and ");
  const undo = () => start(async () => {
    const u = await autoUndo(r.runId);
    if (u.error) return setError(u.error);
    const marks = new Map(state.marks); [...r.added, ...r.changed].forEach((id) => marks.delete(id));
    set({ marks, results: [], said: u.said ?? "Undone." });
  });
  return (
    <div role="status" className="mb-4 rounded-md border border-slate-200 bg-surface px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-semibold">{what ? `Auto ${what}.` : "Auto found nothing new to add."}</span>
        {what && <span className="text-slate-500">New and changed time is shaded until you refresh.</span>}
        <span className="ml-auto flex gap-2">
          {what && <button className="btn-secondary" disabled={pending} onClick={undo}>Undo</button>}
          <button className="btn-secondary" onClick={() => set({ ...state, results: [] })}>Close</button>
        </span>
      </div>
      {error && <p className="mt-2 text-red-700">{error}</p>}
      {r.missing.length > 0 && <p className="mt-2 text-amber-800">{r.missing.join(" and ")} couldn’t be read, so check for gaps.</p>}
      {r.keptOut > 0 && <p className="mt-2 text-slate-500">{r.keptOut} {r.keptOut === 1 ? "item was" : "items were"} left out because the client is kept out of AI. Add that time yourself.</p>}
      {r.leftOut.length > 0 && (
        <div className="mt-2"><p className="font-medium">Not added, because Auto wasn’t sure:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-slate-600">{r.leftOut.map((x, i) => <li key={i}>{x.what}: {x.why}</li>)}</ul></div>
      )}
    </div>
  );
}
