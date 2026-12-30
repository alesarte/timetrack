"use client";
import { Fragment, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ActionForm, Field } from "@/components/action-form";
import { money } from "@/components/ui";
import type { FeeStatus } from "@/lib/data/fees";
import { earned } from "@/lib/fees";
import { createInvoice } from "../actions";

type P = {
  id: string; name: string; department: string | null; code: string | null; isActive: boolean; amount: number; expenses: number; fee: FeeStatus | null; unapprovedHours: number; unapprovedExpenses: number;
  last: { id: string; number: string; date: string; amount: string; period: string | null } | null;
};
type Range = { key: string; label: string; from: string; to: string };

const Choice = (p: { name: string; value: string; on: boolean; pick: () => void; title: string; detail: string }) => (
  <label className={`cursor-pointer rounded-lg border p-4 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand-500 ${p.on ? "border-brand-600 bg-brand-50 ring-1 ring-brand-600" : "border-slate-300"}`}>
    <input type="radio" name={p.name} value={p.value} checked={p.on} onChange={p.pick} className="sr-only" /><span className="block font-semibold">{p.title}</span><span className="text-slate-600">{p.detail}</span>
  </label>
);

/** First step: who it's for, and whether it comes from tracked work. */
export function StartInvoice({ clients }: { clients: { id: string; name: string }[] }) {
  const [client, setClient] = useState(""), [source, setSource] = useState<"tracked" | "blank">("tracked"), router = useRouter();
  const body = (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-64 flex-1"><label className="label" htmlFor="client">Client</label>
          <select id="client" name="clientId" className="input" required value={client} onChange={(e) => setClient(e.target.value)}><option value="" disabled>Choose a client</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <span className="pb-2 text-sm text-slate-600">or <Link href="/manage/clients" className="font-medium text-brand-700 hover:underline">+ New client</Link></span>
      </div>
      <fieldset className="mt-5"><legend className="label">Type</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <Choice name="source" value="tracked" on={source === "tracked"} pick={() => setSource("tracked")} title="From tracked time and expenses" detail="Filled in from what hasn't been invoiced." />
          <Choice name="source" value="blank" on={source === "blank"} pick={() => setSource("blank")} title="From scratch" detail="Add your own lines." />
        </div></fieldset>
    </>
  );
  const cancel = <Link href="/invoices" className="btn-secondary">Cancel</Link>;
  if (source === "blank") return <ActionForm action={createInvoice} className="card p-5" submitLabel="Create invoice" extraButtons={cancel}>{body}</ActionForm>;
  return <form className="card p-5" onSubmit={(e) => { e.preventDefault(); router.push(`/invoices/new?client=${client}`); }}>{body}<div className="mt-5 flex gap-2"><button className="btn-primary">Choose projects</button>{cancel}</div></form>;
}

const owing = (x: P) => Boolean(x.amount || x.expenses || (x.fee && x.fee.stages.some((s) => earned(s.value, s.percent) > s.invoiced)));

export function NewInvoiceForm(p: { clientId: string; disbursements: number | null; currency: string; approvalOn: boolean; warn: boolean; projects: P[]; ranges: Range[] }) {
  const [picked, setPicked] = useState(() => new Set(p.projects.filter(owing).map((x) => x.id)));
  const [hours, setHours] = useState("all"), [expenses, setExpenses] = useState("all");
  const flip = (id: string, on: boolean) => setPicked((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  const unapproved = p.projects.filter((x) => picked.has(x.id) && (x.unapprovedHours || x.unapprovedExpenses)), warned = p.warn && p.approvalOn && unapproved.length > 0;
  const radio = (name: string, value: string, now: string, set: (v: string) => void, label: string) => <label className="flex items-center gap-2 text-sm"><input type="radio" name={name} value={value} checked={now === value} onChange={() => set(value)} /> {label}</label>;

  return (
    <ActionForm action={createInvoice} submitLabel="Review invoice" className="space-y-5" extraButtons={<Link href="/invoices" className="btn-secondary">Cancel</Link>}>
      <input type="hidden" name="clientId" value={p.clientId} />
      <section className="card p-5">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 className="font-bold">Which projects would you like to invoice?</h2>
          <span className="ml-auto text-sm text-slate-500">{picked.size} of {p.projects.length} selected</span>
        </div>
        {p.projects.length === 0 ? <p className="text-sm text-slate-500">This client has no billable projects.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="table-head text-left text-slate-500"><tr><th className="w-8 pb-2 text-left"><input type="checkbox" id="all-projects" aria-label="Select all projects" className="align-middle" checked={picked.size === p.projects.length} ref={(el) => { if (el) el.indeterminate = picked.size > 0 && picked.size < p.projects.length; }} onChange={(e) => setPicked(new Set(e.target.checked ? p.projects.map((x) => x.id) : []))} /></th><th className="pb-2"><label htmlFor="all-projects">Project</label></th><th className="px-3 pb-2 text-right">Uninvoiced hours</th><th className="px-3 pb-2 text-right">Uninvoiced expenses</th><th className="pb-2 pl-3">Last invoice</th></tr></thead>
            <tbody className="divide-y divide-slate-100 align-top">
              {p.projects.map((x) => (
                <Fragment key={x.id}><tr>
                  <td className="w-8 py-2.5"><input type="checkbox" name="projectIds" id={`p-${x.id}`} value={x.id} checked={picked.has(x.id)} onChange={(e) => flip(x.id, e.target.checked)} /></td>
                  <td className="py-2.5"><label htmlFor={`p-${x.id}`} className="font-medium">{x.department && <span className="font-normal text-slate-600">{x.department} › </span>}{x.name}</label>
                    <span className="ml-2 inline-flex flex-wrap gap-1 align-middle text-xs text-slate-600">
                      {x.code && <span className="rounded bg-slate-100 px-1.5 py-0.5">{x.code}</span>}<span className="rounded bg-slate-100 px-1.5 py-0.5">{x.fee ? "Fixed fee" : "Time and materials"}</span>
                      {!x.isActive && <span className="rounded bg-slate-200 px-1.5 py-0.5">Archived</span>}
                      {p.warn && p.approvalOn && (x.unapprovedHours > 0 || x.unapprovedExpenses > 0) && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">⚠ Not all approved</span>}
                    </span></td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{x.fee ? "By stage" : money(x.amount, p.currency)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{money(x.expenses, p.currency)}</td>
                  <td className="py-2.5 pl-3 text-slate-600">{x.last ? <>{x.last.date}, {x.last.amount} (<Link href={`/invoices/${x.last.id}`} target="_blank" className="text-brand-700 hover:underline">{x.last.number}</Link>){x.last.period && <span className="block text-[13px] text-slate-500">{x.last.period}</span>}</> : "None"}</td>
                </tr>
                {x.fee && <tr><td /><td colSpan={4} className="pb-4"><Stages fee={x.fee} currency={p.currency} onEdit={() => flip(x.id, true)} /></td></tr>}
                </Fragment>
              ))}
            </tbody>
          </table></div>
        )}
      </section>

      {warned ? (
        <details className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <summary className="font-medium">Some selected projects have hours or expenses that aren&apos;t approved</summary>
          <ul className="mt-2 space-y-1">{unapproved.map((x) => <li key={x.id}>{x.name}: {[x.unapprovedHours > 0 && `${x.unapprovedHours.toFixed(2)} hours`, x.unapprovedExpenses > 0 && `${money(x.unapprovedExpenses, p.currency)} in expenses`].filter(Boolean).join(" and ")}</li>)}</ul>
          <Link href="/approvals" target="_blank" className="mt-2 inline-block font-semibold underline">Review approvals</Link>
        </details>
      ) : null}

      <div className="grid gap-5 md:grid-cols-2">
        <section className="card space-y-3 p-5">
          <h2 className="font-bold">Billable hours</h2>
          {radio("hours", "all", hours, setHours, "All uninvoiced hours")}{radio("hours", "range", hours, setHours, "Uninvoiced hours from")}
          {hours === "range" && <Dates name="hours" ranges={p.ranges} />}
          {radio("hours", "none", hours, setHours, "Don't include hours")}
          {hours !== "none" && <Field label="Show hours"><select name="timeMode" aria-label="Show hours" className="input" defaultValue="task"><option value="task">Summarized by task</option><option value="person">Summarized by person</option><option value="project">Summarized by project</option><option value="detailed">Detailed, one line for each entry</option></select></Field>}
        </section>
        <section className="card space-y-3 p-5">
          <h2 className="font-bold">Billable expenses</h2>
          {radio("expenses", "all", expenses, setExpenses, "All uninvoiced expenses")}{radio("expenses", "range", expenses, setExpenses, "Uninvoiced expenses from")}
          {expenses === "range" && <Dates name="expenses" ranges={p.ranges} />}
          {radio("expenses", "none", expenses, setExpenses, "Don't include expenses")}
          {expenses !== "none" && <Field label="Show expenses"><select name="expenseMode" aria-label="Show expenses" className="input" defaultValue="category"><option value="category">Summarized by category</option><option value="project">Summarized by project</option><option value="detailed">Detailed, one line for each expense</option></select></Field>}
        </section>
      </div>
      {p.disbursements !== null && (
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="addDisbursements" defaultChecked className="mt-0.5" />
          <span>Add disbursements at {p.disbursements}%<span className="block text-slate-500">One line, worked out on billable hours and fees. Expenses aren&apos;t counted.</span></span>
          <input type="hidden" name="disbursements" value={p.disbursements} /></label>
      )}
      {p.approvalOn && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="approvedOnly" defaultChecked /> Leave out hours and expenses that aren&apos;t approved</label>}
    </ActionForm>
  );
}

function Dates({ name, ranges }: { name: string; ranges: Range[] }) {
  const first = ranges.find((r) => r.key === "last-month") ?? ranges[0];
  const [d, setD] = useState({ key: first.key, from: first.from, to: first.to });
  return (
    <div className="ml-6 grid grid-cols-2 gap-2">
      <select aria-label="Period" className="input col-span-2" value={d.key} onChange={(e) => setD({ ...d, ...(ranges.find((r) => r.key === e.target.value) ?? {}), key: e.target.value })}>{ranges.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}<option value="custom">Custom</option></select>
      <input type="date" name={`${name}From`} aria-label="From" className="input" required value={d.from} onChange={(e) => setD({ ...d, key: "custom", from: e.target.value })} />
      <input type="date" name={`${name}To`} aria-label="To" className="input" required value={d.to} onChange={(e) => setD({ ...d, key: "custom", to: e.target.value })} />
    </div>
  );
}

/** Percent complete for each stage, showing what this invoice would bill. */
function Stages({ fee, currency, onEdit }: { fee: FeeStatus; currency: string; onEdit: () => void }) {
  const [percents, setPercents] = useState(() => fee.stages.map((s) => String(s.percent)));
  const bill = (i: number) => earned(fee.stages[i].value, Number(percents[i]) || 0) - fee.stages[i].invoiced;
  const total = fee.stages.reduce((sum, _, i) => sum + Math.max(0, bill(i)), 0);
  const cell = "px-2 py-1.5 text-right tabular-nums";
  return (
    <div className="overflow-x-auto rounded-lg bg-slate-50 p-3">
      {fee.unmatched !== 0 && <p className="mb-2 text-amber-800">{money(fee.unmatched, currency)} was invoiced earlier without a stage. Match it on the project&apos;s page first, or it will be billed twice.</p>}
      <table className="w-full">
        <thead className="text-slate-500"><tr><th className="px-2 text-left font-medium">Stage</th><th className="px-2 text-right font-medium">Value</th><th className="px-2 text-right font-medium">% complete</th><th className="px-2 text-right font-medium">Invoiced before</th><th className="px-2 text-right font-medium">This invoice</th></tr></thead>
        <tbody>
          {fee.stages.map((s, i) => (
            <tr key={s.id}>
              <td className="px-2 py-1.5">{s.name}</td>
              <td className={cell}>{money(s.value, currency)}</td>
              <td className="px-2 py-1.5 text-right"><input name={`stage.${s.id}`} aria-label={`${s.name} percent complete`} inputMode="decimal" className="input ml-auto w-20 py-1 text-right" value={percents[i]} onChange={(e) => { onEdit(); setPercents(percents.map((x, j) => (j === i ? e.target.value : x))); }} /></td>
              <td className={cell}>{money(s.invoiced, currency)}</td>
              <td className={`${cell} font-semibold ${bill(i) < 0 ? "text-red-600" : ""}`}>{bill(i) < 0 ? "Over-billed" : money(bill(i), currency)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr className="font-semibold"><td className="px-2 pt-1.5" colSpan={4}>Left to bill after this invoice: {money(fee.remaining - total, currency)}</td><td className={`${cell} pt-1.5`}>{money(total, currency)}</td></tr></tfoot>
      </table>
    </div>
  );
}
