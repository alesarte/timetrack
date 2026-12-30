"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ActionForm, Field } from "@/components/action-form";
import { money } from "@/components/ui";
import { computeTotals, disbursementsText, priceDisbursements } from "@/lib/invoice-math";
import { addDays } from "@/lib/time";
import { deleteInvoice, saveInvoice } from "../../actions";

type Line = { key: string; id?: string; kind: string; description: string; quantity: string; unitPrice: string; taxed: boolean; taxed2: boolean; linked: number; hours: boolean; projectId: string; fixed: boolean; /** Percent of labour, on a disbursements line. */ ofLabour: string | null };
type Inv = {
  number: string; poNumber: string; currency: string; showTotalHours: boolean; subject: string; notes: string; issueDate: string; dueDate: string; periodStart: string; periodEnd: string;
  taxName: string; taxPercent: number | null; tax2Name: string; tax2Percent: number | null; discountPercent: number | null;
};

const toNum = (s: string) => {
  const n = Number(s.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
let seq = 0;

export function InvoiceEditor(p: { id: string; isNew: boolean; clientName: string; disbursements: number | null; projects: { id: string; name: string }[]; lastNumber: string | null; invoice: Inv; lines: Omit<Line, "key">[] }) {
  const [lines, setLines] = useState<Line[]>(() => p.lines.map((l) => ({ ...l, key: l.id ?? `n${seq++}` })));
  const [tax, setTax] = useState({ name: p.invoice.taxName, pct: p.invoice.taxPercent?.toString() ?? "" });
  const [tax2, setTax2] = useState({ name: p.invoice.tax2Name, pct: p.invoice.tax2Percent?.toString() ?? "" });
  const [discount, setDiscount] = useState(p.invoice.discountPercent?.toString() ?? "");

  const [currency, setCurrency] = useState(p.invoice.currency), [showHours, setShowHours] = useState(p.invoice.showTotalHours);
  const [dates, setDates] = useState({ issue: p.invoice.issueDate, due: p.invoice.dueDate });
  const [error, setError] = useState<string | null>(null), [leaving, leave] = useTransition(), router = useRouter();
  const days = dates.issue && dates.due ? Math.round((Date.parse(dates.due) - Date.parse(dates.issue)) / 86_400_000) : -1;
  const setTerms = (n: number, issue = dates.issue) => issue && setDates({ issue, due: addDays(issue, n) });
  const terms = [...new Set([0, 15, 30, 45, 60, ...(days >= 0 ? [days] : [])])].sort((a, b) => a - b);
  const discard = () => confirm("Discard this invoice? Its time and expenses go back to uninvoiced.") && leave(async () => { const r = await deleteInvoice(p.id); if (r.ok) router.push("/invoices"); else setError(r.error ?? "Failed."); });

  const priced = priceDisbursements(lines.map((l) => ({ kind: l.kind, quantity: toNum(l.quantity), unitPrice: toNum(l.unitPrice), taxed: l.taxed, taxed2: l.taxed2, ofLabour: l.ofLabour === null ? null : Math.min(100, Math.max(0, toNum(l.ofLabour))) })));
  const totals = computeTotals({
    lines: priced,
    taxPercent: tax.name ? toNum(tax.pct) : null,
    tax2Percent: tax2.name ? toNum(tax2.pct) : null,
    discountPercent: toNum(discount) || null,
  });
  const cur = (n: number) => money(n, currency);
  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const move = (i: number, d: number) => setLines((ls) => {
    const j = i + d;
    if (j < 0 || j >= ls.length) return ls;
    const copy = [...ls];
    [copy[i], copy[j]] = [copy[j], copy[i]];
    return copy;
  });
  const add = (kind: string) => setLines((ls) => [...ls, { key: `n${seq++}`, kind, description: "", quantity: "1", unitPrice: "0", taxed: true, taxed2: Boolean(tax2.name), linked: 0, hours: false, projectId: "", fixed: false, ofLabour: null }]);
  const addPercent = () => setLines((ls) => {
    const at = ls.findLastIndex((l) => l.kind === "SERVICE") + 1, percent = p.disbursements ?? 5;
    return [...ls.slice(0, at), { key: `n${seq++}`, kind: "PRODUCT", description: disbursementsText(percent), quantity: "1", unitPrice: "0", taxed: true, taxed2: Boolean(tax2.name), linked: 0, hours: false, projectId: "", fixed: false, ofLabour: String(percent) }, ...ls.slice(at)];
  });
  const payload = JSON.stringify(lines.map((l, i) => ({
    ...(l.id ? { id: l.id } : {}), kind: l.kind, description: l.description,
    quantity: priced[i].quantity, unitPrice: priced[i].unitPrice, taxed: l.taxed, taxed2: l.taxed2, projectId: l.projectId || null, ofLabour: priced[i].ofLabour,
  })));

  return (
    <ActionForm action={saveInvoice.bind(null, p.id)} submitLabel="Save invoice"
      extraButtons={p.isNew ? <button type="button" className="btn-secondary" disabled={leaving} onClick={discard}>Discard</button> : <Link href={`/invoices/${p.id}`} className="btn-secondary">Cancel</Link>}>
      <input type="hidden" name="lines" value={payload} />
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="card grid gap-3 p-5 sm:grid-cols-4">
        <Field label="Invoice for"><div className="py-2 font-semibold">{p.clientName}</div></Field>
        <Field label="Invoice ID" hint={p.lastNumber ? `Last used: ${p.lastNumber}` : undefined}><input name="number" aria-label="Invoice ID" className="input" defaultValue={p.invoice.number} required maxLength={40} /></Field>
        <Field label="PO number"><input name="poNumber" aria-label="PO number" className="input" defaultValue={p.invoice.poNumber} maxLength={60} /></Field>
        <Field label="Currency"><select name="currency" aria-label="Currency" className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>{["CAD", "USD", "EUR", "GBP"].map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Issue date"><input type="date" name="issueDate" aria-label="Issue date" className="input" value={dates.issue} onChange={(e) => (days >= 0 && e.target.value ? setTerms(days, e.target.value) : setDates({ ...dates, issue: e.target.value }))} required /></Field>
        <Field label="Payment terms"><select aria-label="Payment terms" className="input" value={days} onChange={(e) => setTerms(Number(e.target.value))}>{days < 0 && <option value={days}>Choose</option>}{terms.map((t) => <option key={t} value={t}>{t ? `Net ${t}` : "Upon receipt"}</option>)}</select></Field>
        <Field label="Due date"><input type="date" name="dueDate" aria-label="Due date" className="input" value={dates.due} onChange={(e) => setDates({ ...dates, due: e.target.value })} required /></Field>
        <div className="hidden sm:block" />
        <Field label="Subject" className="sm:col-span-2"><input name="subject" aria-label="Subject" className="input" defaultValue={p.invoice.subject} maxLength={300} /></Field>
        <Field label="Service period from"><input type="date" name="periodStart" className="input" defaultValue={p.invoice.periodStart} /></Field>
        <Field label="Service period to"><input type="date" name="periodEnd" className="input" defaultValue={p.invoice.periodEnd} /></Field>
      </div>

      <div className="card mt-5 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="table-head text-left text-sm text-slate-500">
            <tr>
              <th className="px-3 py-2">Type</th><th className="px-3 py-2">Description</th>
              <th className="w-24 px-3 py-2 text-right">Qty</th><th className="w-32 px-3 py-2 text-right">Unit price</th>
              <th className="w-28 px-3 py-2 text-right">Amount</th>
              <th className="px-2 py-2 text-center" title="Apply the first tax">{tax.name || "Tax"}</th>
              {tax2.name && <th className="px-2 py-2 text-center" title="Apply the second tax">{tax2.name}</th>}
              <th className="px-2 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 align-top">
            {lines.map((l, i) => (
              <tr key={l.key}>
                <td className="px-3 py-2">
                  {l.ofLabour !== null ? <span className="block py-1.5">Disbursements</span> : <select aria-label="Item type" className="input py-1.5" value={l.kind} onChange={(e) => update(l.key, { kind: e.target.value })}>
                    <option value="SERVICE">Service</option><option value="PRODUCT">Product</option><option value="EXPENSE">Expense</option>
                  </select>}
                </td>
                <td className="px-3 py-2">
                  <textarea aria-label="Description" rows={Math.min(6, l.description.split("\n").reduce((n, s) => n + Math.max(1, Math.ceil(s.length / 55)), 0))} className="input min-w-64" value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} />
                  {l.linked > 0 && <div className="mt-1 text-xs text-slate-500">From {l.linked} tracked item{l.linked === 1 ? "" : "s"}. </div>}
                  {l.ofLabour !== null ? <p className="mt-1 text-[13px] text-slate-600">Worked out on the service lines. It keeps up as they change.</p> : <select aria-label="Linked project" className="input mt-1.5 py-1 text-[13px]" disabled={l.fixed} value={l.projectId} onChange={(e) => update(l.key, { projectId: e.target.value })}><option value="">No linked project</option>{p.projects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
                </td>
                {l.ofLabour !== null ? <td colSpan={2} className="px-3 py-2"><label className="flex items-center justify-end gap-2"><input aria-label="Disbursements percent" inputMode="decimal" className="input w-20 text-right" value={l.ofLabour} onChange={(e) => update(l.key, { ofLabour: e.target.value, ...(l.description === disbursementsText(toNum(l.ofLabour!)) ? { description: disbursementsText(toNum(e.target.value)) } : {}) })} /> % of labour</label></td> : <>
                <td className="px-3 py-2"><input aria-label="Quantity" inputMode="decimal" className="input text-right" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} /></td>
                <td className="px-3 py-2"><input aria-label="Unit price" inputMode="decimal" className="input text-right" value={l.unitPrice} onChange={(e) => update(l.key, { unitPrice: e.target.value })} /></td></>}
                <td className="px-3 py-2 pt-4 text-right tabular-nums">{cur(totals.lineAmounts[i] ?? 0)}</td>
                <td className="px-2 py-2 pt-4 text-center"><input type="checkbox" aria-label="Taxed" checked={l.taxed} onChange={(e) => update(l.key, { taxed: e.target.checked })} /></td>
                {tax2.name && <td className="px-2 py-2 pt-4 text-center"><input type="checkbox" aria-label="Second tax" checked={l.taxed2} onChange={(e) => update(l.key, { taxed2: e.target.checked })} /></td>}
                <td className="whitespace-nowrap px-2 py-2 pt-3 text-slate-400">
                  <button type="button" className="px-1 hover:text-slate-700" aria-label="Move up" onClick={() => move(i, -1)}>↑</button>
                  <button type="button" className="px-1 hover:text-slate-700" aria-label="Move down" onClick={() => move(i, 1)}>↓</button>
                  <button type="button" className="px-1 hover:text-red-600" aria-label="Remove line" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex gap-2 border-t border-slate-100 p-3">
          <button type="button" className="btn-secondary" onClick={() => add("SERVICE")}>+ Add item</button>
          <button type="button" className="btn-secondary" onClick={() => add("EXPENSE")}>+ Add expense</button>
          {!lines.some((l) => l.ofLabour !== null) && <button type="button" className="btn-secondary" onClick={addPercent}>+ Add disbursements</button>}
        </div>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <div className="card space-y-3 p-5">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tax name"><input name="taxName" className="input" value={tax.name} onChange={(e) => setTax({ ...tax, name: e.target.value })} maxLength={30} /></Field>
            <Field label="Tax %"><input name="taxPercent" inputMode="decimal" className="input" value={tax.pct} onChange={(e) => setTax({ ...tax, pct: e.target.value })} /></Field>
            <Field label="Second tax name"><input name="tax2Name" className="input" value={tax2.name} onChange={(e) => setTax2({ ...tax2, name: e.target.value })} maxLength={30} /></Field>
            <Field label="Second tax %"><input name="tax2Percent" inputMode="decimal" className="input" value={tax2.pct} onChange={(e) => setTax2({ ...tax2, pct: e.target.value })} /></Field>
            <Field label="Discount %"><input name="discountPercent" inputMode="decimal" className="input" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="showTotalHours" checked={showHours} onChange={(e) => setShowHours(e.target.checked)} /> Show total hours</label>
          <Field label="Notes (printed at the bottom)"><textarea name="notes" rows={4} className="input" defaultValue={p.invoice.notes} maxLength={5000} /></Field>
        </div>
        <dl className="card grid h-fit grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 p-5 text-sm">
          {showHours && <><dt className="text-slate-500">Total hours</dt><dd className="text-right tabular-nums">{lines.filter((l) => l.hours).reduce((n, l) => n + toNum(l.quantity), 0).toFixed(2)}</dd></>}
          <dt className="text-slate-500">Subtotal</dt><dd className="text-right tabular-nums">{cur(totals.subtotal)}</dd>
          {totals.discountAmount > 0 && <><dt className="text-slate-500">Discount</dt><dd className="text-right tabular-nums">-{cur(totals.discountAmount)}</dd></>}
          {tax.name && <><dt className="text-slate-500">{tax.name}</dt><dd className="text-right tabular-nums">{cur(totals.taxAmount)}</dd></>}
          {tax2.name && <><dt className="text-slate-500">{tax2.name}</dt><dd className="text-right tabular-nums">{cur(totals.tax2Amount)}</dd></>}
          <dt className="border-t border-slate-200 pt-1.5 font-bold">Total ({currency})</dt>
          <dd className={`border-t border-slate-200 pt-1.5 text-right font-bold tabular-nums ${totals.total < 0 ? "text-red-600" : ""}`}>{cur(totals.total)}</dd>
        </dl>
      </div>
    </ActionForm>
  );
}
