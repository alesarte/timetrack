"use client";
import type { Answers } from "@/lib/auto/core";
import type { DayQuestions } from "@/lib/auto/run";
import { clock } from "@/lib/display";
import { formatHours, parseHours } from "@/lib/time";

/** What someone has answered so far. Lengths stay as typed until they are sent. */
export type Filled = { meetings: Record<string, { happened: boolean; length: string }>; calls: Record<string, { projects: string[]; length: string }>; gaps: string[] };
const length = (minutes: number) => formatHours(minutes / 60, "hhmm");
const time = (t: string) => clock(Number(t.slice(0, 2)), Number(t.slice(3)));

export const blankAnswers = (q?: DayQuestions): Filled => ({
  meetings: Object.fromEntries((q?.meetings ?? []).map((m) => [m.key, { happened: true, length: length(m.minutes) }])),
  calls: Object.fromEntries((q?.calls ?? []).map((c) => [c.key, { projects: [], length: length(c.minutes) }])),
  gaps: (q?.gaps ?? []).map(() => ""),
});

const minutes = (typed: string, otherwise: number) => { const h = parseHours(typed); return typed.trim() === "" || h === null ? otherwise : Math.round(h * 60); };
export const toAnswers = (q: DayQuestions, f: Filled): Answers => ({
  meetings: q.meetings.map((m) => ({ key: m.key, happened: f.meetings[m.key].happened, minutes: minutes(f.meetings[m.key].length, m.minutes) })),
  calls: q.calls.map((c) => ({ key: c.key, projects: f.calls[c.key].projects, minutes: minutes(f.calls[c.key].length, c.minutes) })),
  gaps: q.gaps.map((g, i) => ({ ...g, text: f.gaps[i] })),
});

export function AutoQuestions({ asked, filled, onChange, disabled }: { asked: DayQuestions; filled: Filled; onChange: (f: Filled) => void; disabled: boolean }) {
  const meeting = (k: string, v: Partial<Filled["meetings"][string]>) => onChange({ ...filled, meetings: { ...filled.meetings, [k]: { ...filled.meetings[k], ...v } } });
  const call = (k: string, v: Partial<Filled["calls"][string]>) => onChange({ ...filled, calls: { ...filled.calls, [k]: { ...filled.calls[k], ...v } } });
  const none = !asked.meetings.length && !asked.calls.length && !asked.gaps.length;
  const small = "input !w-20 shrink-0 text-center tabular-nums";
  const project = (id: string) => asked.projects.find((p) => p.id === id);
  return (
    <fieldset disabled={disabled} className="mt-3 space-y-5 text-sm">
      {asked.missing.length > 0 && <p className="text-amber-800">{asked.missing.join(" and ")} couldn’t be read, so check for gaps.</p>}
      {none && <p className="text-slate-600">Nothing to ask about this day. Add anything Outlook and Teams wouldn’t show.</p>}
      {asked.meetings.length > 0 && (
        <section><h3 className="font-semibold">Did these happen, and for how long?</h3>
          <ul className="mt-2 divide-y divide-slate-100">{asked.meetings.map((m) => { const a = filled.meetings[m.key]; return (
            <li key={m.key} className="flex items-center gap-3 py-2">
              <label className="flex min-w-0 flex-1 items-start gap-2.5"><input type="checkbox" className="mt-1" checked={a.happened} onChange={(e) => meeting(m.key, { happened: e.target.checked })} />
                <span className={`min-w-0 ${a.happened ? "" : "text-slate-500 line-through"}`}><span className="block break-words font-medium">{m.title}</span>
                  <span className="text-slate-500">{time(m.start)}{m.minutes !== m.booked && `, booked for ${length(m.booked)}, the call lasted ${length(m.minutes)}`}{m.overlaps && ", overlaps something else"}</span></span></label>
              <input aria-label={`Length of ${m.title}`} className={small} disabled={!a.happened} value={a.length} onChange={(e) => meeting(m.key, { length: e.target.value })} />
            </li>); })}</ul></section>
      )}
      {asked.calls.length > 0 && (
        <section><h3 className="font-semibold">Which projects were these Teams calls for?</h3><p className="text-slate-500">Choose more than one to split a call. Any you skip won’t be added.</p>
          <ul className="mt-2 divide-y divide-slate-100">{asked.calls.map((c) => { const a = filled.calls[c.key], who = c.people.join(", ") || c.title; return (
            <li key={c.key} className="py-2">
              <div className="flex items-center gap-3"><span className="min-w-0 flex-1"><span className="block break-words font-medium">{who}</span><span className="text-slate-500">{time(c.start)}{c.overlaps && ", overlaps something else"}</span></span>
                <input aria-label={`Length of the call with ${who}`} className={small} value={a.length} onChange={(e) => call(c.key, { length: e.target.value })} /></div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {a.projects.map((id) => <button key={id} type="button" className="rounded-full bg-slate-100 px-3 py-1 font-medium hover:bg-slate-200" aria-label={`Remove ${project(id)?.name}`} onClick={() => call(c.key, { projects: a.projects.filter((x) => x !== id) })}>{project(id)?.name} ×</button>)}
                {a.projects.length < 8 && <select aria-label={`Project for the call with ${who}`} className="input !w-auto max-w-full" value="" onChange={(e) => e.target.value && call(c.key, { projects: [...a.projects, e.target.value] })}>
                  <option value="">{a.projects.length ? "Add another project" : "Choose a project"}</option>
                  {[...new Set(asked.projects.map((p) => p.client))].map((cl) => <optgroup key={cl} label={cl}>{asked.projects.filter((p) => p.client === cl && !a.projects.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}
                </select>}
              </div>
            </li>); })}</ul></section>
      )}
      {asked.gaps.length > 0 && (
        <section><h3 className="font-semibold">What were you working on here?</h3><p className="text-slate-500">Leave breaks blank. Name the project if you can.</p>
          {asked.gaps.map((g, i) => <label key={g.from} className="mt-2 block"><span className="text-slate-600">{time(g.from)} to {time(g.to)}</span>
            <input className="input mt-1" maxLength={1000} value={filled.gaps[i]} onChange={(e) => onChange({ ...filled, gaps: filled.gaps.map((x, n) => (n === i ? e.target.value : x)) })} /></label>)}</section>
      )}
    </fieldset>
  );
}
