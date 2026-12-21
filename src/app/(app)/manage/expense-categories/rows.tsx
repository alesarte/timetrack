"use client";
import { ActionForm } from "@/components/action-form";
import { saveExpenseCategory } from "../actions";

type C = { id: string; name: string; unitName: string | null; unitPrice: number | null; isActive: boolean };

export function CategoryRow({ c }: { c: C | null }) {
  return (
    <ActionForm action={saveExpenseCategory.bind(null, c?.id ?? null)} successMessage={c ? "Saved." : "Added."}
      className={`card flex flex-wrap items-center gap-3 p-3 ${c && !c.isActive ? "opacity-60" : ""}`}>
      <input name="name" aria-label="Name" required placeholder="Name" className="input w-48" defaultValue={c?.name} />
      <input name="unitPrice" aria-label="Unit price" inputMode="decimal" placeholder="Unit price (optional)" className="input w-40" defaultValue={c?.unitPrice ?? ""} />
      <input name="unitName" aria-label="Unit name" placeholder="Unit, e.g. km" className="input w-32" defaultValue={c?.unitName ?? ""} />
      {c && <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="isActive" defaultChecked={c.isActive} /> Active</label>}
      <button className="btn-secondary ml-auto">{c ? "Save" : "Add"}</button>
    </ActionForm>
  );
}
