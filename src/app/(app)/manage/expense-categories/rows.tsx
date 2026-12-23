"use client";
import { ActionForm } from "@/components/action-form";
import { formatDateShort } from "@/lib/time";
import type { DatedRate } from "@/lib/mileage";
import { addExpenseRate, checkCraRate, removeExpenseRate, saveExpenseCategory } from "../actions";

type C = { id: string; name: string; unitName: string | null; unitPrice: number | null; isActive: boolean; followsCra: boolean; rates: (DatedRate & { id: string; source: string | null })[] };

export function CategoryRow({ c }: { c: C | null }) {
  return (
    <div className={`card p-3 ${c && !c.isActive ? "opacity-60" : ""}`}>
      <ActionForm action={saveExpenseCategory.bind(null, c?.id ?? null)} successMessage={c ? "Saved." : "Added."} className="flex flex-wrap items-center gap-3">
        <input name="name" aria-label="Name" required placeholder="Name" className="input w-48" defaultValue={c?.name} />
        <input name="unitPrice" aria-label="Unit price" inputMode="decimal" placeholder="Unit price (optional)" className="input w-40" defaultValue={c?.unitPrice ?? ""} />
        <input name="unitName" aria-label="Unit name" placeholder="Unit, e.g. km" className="input w-32" defaultValue={c?.unitName ?? ""} />
        {c && <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="isActive" defaultChecked={c.isActive} /> Active</label>}
        {c?.unitPrice && <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="followsCra" defaultChecked={c.followsCra} /> Update from the CRA each year</label>}
        <button className="btn-secondary ml-auto">{c ? "Save" : "Add"}</button>
      </ActionForm>
      {c?.unitPrice && (
        <div className="mt-3 border-t border-slate-100 pt-3 text-sm">
          <h3 className="font-semibold">Rates by date</h3>
          <p className="text-slate-500">Each expense uses the rate for its own date.{c.followsCra && " When a new year has no rate yet, Timetrack looks for the CRA's once a day and uses the last one until it appears."}</p>
          <ul className="my-2 divide-y divide-slate-100">
            {c.rates.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 py-1.5">
                <span className="w-32">{formatDateShort(r.startsOn)}, {r.startsOn.slice(0, 4)}</span>
                <span className="tabular-nums">${r.unitPrice.toFixed(2)}{r.tierUnits !== null && r.priceAfter !== null && ` for a person's first ${r.tierUnits.toLocaleString("en-CA")} each year, then $${r.priceAfter.toFixed(2)}`}</span>
                {r.source && <span className="text-slate-500">{r.source}</span>}
                <form className="ml-auto" action={async () => { if (confirm("Remove this rate?")) await removeExpenseRate(r.id); }}><button className="btn-danger-link">Remove</button></form>
              </li>
            ))}
          </ul>
          <ActionForm action={addExpenseRate.bind(null, c.id)} successMessage="Rate saved." className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1">From<input type="date" name="startsOn" required className="input w-40" /></label>
            <label className="grid gap-1">Rate<input name="unitPrice" required inputMode="decimal" className="input w-24" /></label>
            <label className="grid gap-1">Yearly limit<input name="tierUnits" inputMode="decimal" placeholder="none" className="input w-28" /></label>
            <label className="grid gap-1">Rate after<input name="priceAfter" inputMode="decimal" placeholder="none" className="input w-24" /></label>
            <button className="btn-secondary">Add rate</button>
          </ActionForm>
          {c.followsCra && <ActionForm action={checkCraRate} successMessage="Rates are up to date." className="mt-3"><button className="btn-secondary">Check the CRA now</button></ActionForm>}
        </div>
      )}
    </div>
  );
}
