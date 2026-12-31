"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { newPerson, planYear, teamOnly, type PersonCost, type Plan } from "@/lib/costs";
import { money } from "@/lib/display";
import { deleteCostPlan, loadCostFile, saveCostPlan } from "./actions";

type Num = { [K in keyof PersonCost]: PersonCost[K] extends number ? K : never }[keyof PersonCost];
const ROWS: { title: string; rows: [Num, string, string?][] }[] = [
  { title: "Hours and entitlement", rows: [["weeklyHours", "Hours a week"], ["vacationDays", "Vacation days"], ["statDays", "Statutory holidays"], ["sickDays", "Sick days expected"], ["target", "Utilization target", "%"]] },
  { title: "Other yearly costs", rows: [["health", "Health spending account", "$"], ["software", "Software and hardware, a month", "$"]] },
  { title: "Billing", rows: [["billRate", "Bill rate", "$"], ["billOut", "Share of billable hours invoiced", "%"]] },
];
const box = "input h-9 w-36 px-2 py-1 text-right tabular-nums";

/** A number box that keeps what is typed, so "5." or an empty box doesn't jump while someone is typing. */
function NumberBox({ value, onChange, label, className = box }: { value: number; onChange: (n: number) => void; label: string; className?: string }) {
  const [text, setText] = useState(String(value));
  return <input aria-label={label} inputMode="decimal" className={className} value={text} onChange={(e) => { setText(e.target.value); onChange(Number(e.target.value.replace(/[$,%\s]/g, "") || 0)); }} />;
}

export function PlanEditor(props: { start: string; plan: Plan; team: PersonCost[]; currency: string; saved: boolean }) {
  const router = useRouter(), [plan, setPlan] = useState(props.plan), [from, setFrom] = useState(props.start), [message, setMessage] = useState<{ error?: string; ok?: boolean }>({}), [pending, go] = useTransition();
  const [roles, setRoles] = useState(false), planned = plan.people.filter((p) => !p.userId);
  // Positions in the whole plan are kept, so hiding planned roles never changes who an edit or a save applies to.
  const shown = plan.people.map((p, i) => ({ p, i })).filter(({ p }) => roles || p.userId);
  const a = plan.assumptions, valid = plan.people.every((p) => Object.values(p).every((v) => typeof v !== "number" || Number.isFinite(v))), y = valid ? planYear(roles ? plan : teamOnly(plan)) : null;
  const $ = (n: number) => money(n, props.currency);
  const person = (i: number, change: Partial<PersonCost>) => { setMessage({}); setPlan((p) => ({ ...p, people: p.people.map((x, j) => (j === i ? { ...x, ...change } : x)) })); };
  const assume = (change: Partial<Plan["assumptions"]>) => { setMessage({}); setPlan((p) => ({ ...p, assumptions: { ...p.assumptions, ...change } })); };
  const save = () => go(async () => { const r = await saveCostPlan(from, plan); if ("error" in r) setMessage({ error: r.error }); else { setMessage({ ok: true }); if (from !== props.start) router.push(`/costs/setup?from=${from}`); else router.refresh(); } });
  const free = props.team.filter((t) => !plan.people.some((p) => p.userId === t.userId));
  const add = (key: string) => {
    const known = free.find((t) => t.key === key); if (!known) setRoles(true);
    const n = Math.max(0, ...plan.people.map((p) => Number(p.key.match(/^role-(\d+)$/)?.[1] ?? 0))) + 1;
    setPlan({ ...plan, people: [...plan.people, known ?? newPerson({ key: `role-${n}`, userId: null, name: "New role", weeklyHours: 35, billRate: 0, province: "AB" })] });
  };
  const th = "sticky left-0 z-10 bg-surface px-3 py-1.5 text-left font-normal whitespace-nowrap max-sm:whitespace-normal max-sm:max-w-36", td = "px-2 py-1 text-right", head = "sticky left-0 bg-slate-50 px-3 py-1.5 text-left text-[13px] font-semibold text-slate-700";
  const result = (label: string, f: (p: NonNullable<typeof y>["people"][number]) => string, bold = false) => <tr key={label} className={bold ? "font-semibold" : ""}><th scope="row" className={`${th} ${bold ? "!font-semibold" : ""}`}>{label}</th>{y?.people.map((p) => <td key={p.key} className={`${td} px-4 py-1.5 tabular-nums`}>{f(p)}</td>)}</tr>;
  const setting = (label: string, value: number, set: (n: number) => void) => <label key={label} className="text-sm"><span className="label">{label}</span><NumberBox label={label} value={value} onChange={set} className="input text-right tabular-nums" /></label>;
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="text-sm"><span className="label">These costs start on</span><input type="date" className="input w-auto" value={from} disabled={props.saved} onChange={(e) => setFrom(e.target.value)} /></label>
        <p className="max-w-xl pb-2 text-sm text-slate-600">{props.saved ? "To change pay from a later date, copy this for a new date so earlier months keep their own costs." : "They apply until the next set starts."}</p>
      </div>
      <div className="card overflow-x-auto">
        <table className="text-sm">
          <thead><tr className="border-b border-slate-200"><th className={th}><span className="sr-only">Item</span></th>
            {shown.map(({ p, i }) => (
              <th key={p.key} className="px-2 py-2.5 text-right align-bottom font-semibold"><div className="ml-auto flex w-36 flex-col gap-1.5">
                <input aria-label="Name" className="input h-9 px-2 py-1 font-semibold" value={p.name} onChange={(e) => person(i, { name: e.target.value })} />
                <select aria-label={`${p.name} in Timetrack`} className="input h-9 px-2 py-1 text-[13px] font-normal" value={p.userId ?? ""} onChange={(e) => { if (!e.target.value) setRoles(true); person(i, { userId: e.target.value || null }); }}>
                  <option value="">Planned role</option>
                  {p.userId && !props.team.some((t) => t.userId === p.userId) && <option value={p.userId}>Former team member</option>}
                  {props.team.map((t) => <option key={t.key} value={t.userId!}>{t.name}</option>)}
                </select>
                <button type="button" className="btn-danger-link self-end text-[13px] font-normal" onClick={() => { if (confirm(`Take ${p.name} out of these costs?`)) setPlan({ ...plan, people: plan.people.filter((_, j) => j !== i) }); }}>Remove</button></div>
              </th>
            ))}</tr></thead>
          <tbody>
            <tr><th scope="rowgroup" className={head}>Pay</th><td colSpan={shown.length} className="bg-slate-50" /></tr>
            <tr><th scope="row" className={th}>Paid</th>{shown.map(({ p, i }) => <td key={p.key} className={td}><select aria-label={`${p.name} paid`} className="input h-9 w-36 px-2 py-1" value={p.pay} onChange={(e) => person(i, { pay: e.target.value as PersonCost["pay"] })}><option value="SALARY">By salary</option><option value="HOURLY">By the hour</option></select></td>)}</tr>
            <tr><th scope="row" className={th}>Salary a year, or rate an hour</th>{shown.map(({ p, i }) => <td key={p.key} className={td}><NumberBox label={`${p.name} pay`} value={p.amount} onChange={(n) => person(i, { amount: n })} /></td>)}</tr>
            <tr><th scope="row" className={th}>WCB</th>{shown.map(({ p, i }) => <td key={p.key} className={td}><select aria-label={`${p.name} WCB`} className="input h-9 w-36 px-2 py-1" value={p.wcb} onChange={(e) => person(i, { wcb: e.target.value as "AB" | "BC" })}><option value="AB">Alberta</option><option value="BC">BC</option></select></td>)}</tr>
            {(["start", "end"] as const).map((k) => <tr key={k}><th scope="row" className={th}>{k === "start" ? "First day, if part way through" : "Last day, if leaving"}</th>{shown.map(({ p, i }) => <td key={p.key} className={td}><input type="date" aria-label={`${p.name} ${k === "start" ? "first" : "last"} day`} className="input h-9 w-32 px-1.5 py-1 text-[13px]" value={p[k] ?? ""} onChange={(e) => person(i, { [k]: e.target.value || null })} /></td>)}</tr>)}
            {ROWS.map((g) => [
              <tr key={g.title}><th scope="rowgroup" className={head}>{g.title}</th><td colSpan={shown.length} className="bg-slate-50" /></tr>,
              ...g.rows.map(([k, label, unit]) => <tr key={k}><th scope="row" className={th}>{label}{unit && ` (${unit})`}</th>{shown.map(({ p, i }) => <td key={p.key} className={td}><NumberBox label={`${p.name} ${label}`} value={p[k]} onChange={(n) => person(i, { [k]: n })} /></td>)}</tr>),
            ])}
            <tr><th scope="rowgroup" className={head}>Bonus</th><td colSpan={shown.length} className="bg-slate-50" /></tr>
            <tr><th scope="row" className={th}>Can earn a bonus</th>{shown.map(({ p, i }) => <td key={p.key} className={`${td} px-4`}><input type="checkbox" aria-label={`${p.name} can earn a bonus`} checked={p.bonus} onChange={(e) => person(i, { bonus: e.target.checked })} /></td>)}</tr>
            {([["bonusRound", "Round the rate up to the next ($)"], ["bonusCap", "Cap, share of base pay (%)"]] as const).map(([k, label]) => <tr key={k}><th scope="row" className={th}>{label}</th>{shown.map(({ p, i }) => <td key={p.key} className={td}><NumberBox label={`${p.name} ${label}`} value={p[k]} onChange={(n) => person(i, { [k]: n })} /></td>)}</tr>)}
            <tr><th scope="rowgroup" className={head}>What that means for a year</th><td colSpan={shown.length} className="bg-slate-50" /></tr>
            {result("Base pay", (p) => $(p.base))}
            {result("CPP, EI and WCB", (p) => $(p.payroll))}
            {result("Benefits, software and shared costs", (p) => $(p.fixed))}
            {result("Total cost", (p) => $(p.loaded), true)}
            {result("Added on top of pay", (p) => `${(p.loading * 100).toFixed(1)}%`)}
            {result("Threshold hours", (p) => p.threshold.toFixed(1))}
            {result("Billable target hours", (p) => p.targetHours.toFixed(1))}
            {result("Hours a week not billed", (p) => (p.nonBillable / a.weeks).toFixed(1))}
            {result("Cost per billable hour", (p) => $(p.breakeven), true)}
            {result("Revenue at target", (p) => $(p.revenue))}
            {result("Profit", (p) => $(p.profit))}
            {result("Margin", (p) => `${(p.margin * 100).toFixed(1)}%`, true)}
            {result("Revenue for each $1 of cost", (p) => $(p.multiplier))}
            {result("Bill rate against hourly pay", (p) => `${p.rateMultiplier.toFixed(2)}×`)}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <select aria-label="Add someone" className="input w-auto" value="" onChange={(e) => add(e.target.value)}>
          <option value="">Add someone…</option>{free.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}<option value="role">A planned role</option>
        </select>
        {planned.length > 0 && <label className="flex items-center gap-2"><input type="checkbox" checked={roles} onChange={(e) => setRoles(e.target.checked)} />Show planned roles here ({planned.map((p) => p.name).join(", ")})</label>}
      </div>
      <div className="text-sm text-slate-600">
        {planned.length > 0 && <p className="mt-2 max-w-2xl">Planned roles aren&apos;t linked to a team member. They are saved, but left out of People, Projects and Bonus. Showing them here includes them in the figures on this page.</p>}
      </div>
      {y && (
        <dl className="card mt-6 grid gap-x-8 gap-y-3 p-5 text-sm sm:grid-cols-3">
          {([["Team cost", $(y.firm.loaded)], ["Revenue at target", $(y.firm.revenue)], ["Margin", `${(y.firm.margin * 100).toFixed(1)}%`], ["Average rate billed", $(y.firm.blendedRate)], ["Average rate to break even", $(y.firm.breakeven)], [`Average rate for a ${a.targetMargin}% margin`, $(y.firm.neededRate)]] as const).map(([k, v]) => <div key={k}><dt className="text-slate-600">{k}</dt><dd className="text-lg font-semibold tabular-nums">{v}</dd></div>)}
        </dl>
      )}
      <details className="card mt-6 p-5" open={!props.saved}>
        <summary className="cursor-pointer font-semibold">Payroll rates and shared costs</summary>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {setting("Employer CPP rate (%)", a.cppRate, (n) => assume({ cppRate: n }))}{setting("CPP basic exemption ($)", a.cppExemption, (n) => assume({ cppExemption: n }))}{setting("CPP earnings limit ($)", a.ympe, (n) => assume({ ympe: n }))}{setting("CPP2 rate (%)", a.cpp2Rate, (n) => assume({ cpp2Rate: n }))}
          {setting("CPP2 earnings limit ($)", a.yampe, (n) => assume({ yampe: n }))}{setting("Employee EI rate (%)", a.eiRate, (n) => assume({ eiRate: n }))}{setting("Employer EI multiple", a.eiMultiplier, (n) => assume({ eiMultiplier: n }))}{setting("EI earnings limit ($)", a.eiMax, (n) => assume({ eiMax: n }))}
          {(["AB", "BC"] as const).flatMap((k) => [setting(`${k === "AB" ? "Alberta WCB" : "WorkSafeBC"} rate (%)`, a.wcb[k].rate, (n) => assume({ wcb: { ...a.wcb, [k]: { ...a.wcb[k], rate: n } } })), setting(`${k === "AB" ? "Alberta WCB" : "WorkSafeBC"} earnings limit ($)`, a.wcb[k].max, (n) => assume({ wcb: { ...a.wcb, [k]: { ...a.wcb[k], max: n } } }))])}
          {setting("Insurance and other shared costs, a year ($)", a.shared, (n) => assume({ shared: n }))}{setting("Target margin (%)", a.targetMargin, (n) => assume({ targetMargin: n }))}{setting("Weeks a year", a.weeks, (n) => assume({ weeks: n }))}
        </div>
      </details>
      {message.error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{message.error}</p>}
      {message.ok && <p role="status" className="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-700">Costs saved.</p>}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" disabled={pending || !from} onClick={save}>{pending ? "Saving…" : "Save costs"}</button>
        {props.saved && <button type="button" className="btn-danger-link text-sm" disabled={pending} onClick={() => { if (confirm("Delete this set of costs? Download a copy first if you may need it.")) go(async () => { await deleteCostPlan(props.start); router.push("/costs/setup"); }); }}>Delete this set</button>}
      </div>
    </div>
  );
}

export function CostFile({ hasPlans }: { hasPlans: boolean }) {
  const router = useRouter(), ref = useRef<HTMLInputElement>(null), [error, setError] = useState(""), [pending, go] = useTransition();
  return (
    <span className="flex flex-wrap items-center gap-2">
      <input ref={ref} type="file" accept=".json,application/json" aria-label="Cost setup file" className="sr-only" tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; e.target.value = ""; if (hasPlans && !confirm("Costs in the file replace any saved for the same start dates. Continue?")) return; go(async () => { setError(""); const r = await loadCostFile(await f.text()); if ("error" in r) setError(r.error); else router.push("/costs"); }); }} />
      <button type="button" className="btn-secondary" disabled={pending} onClick={() => ref.current?.click()}>{pending ? "Loading…" : "Load a file"}</button>
      {hasPlans && <a className="btn-secondary" href="/api/costs">Download a copy</a>}
      {error && <span role="alert" className="text-sm text-red-700">{error}</span>}
    </span>
  );
}
