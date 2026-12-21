"use client";
import { ActionForm } from "@/components/action-form";
import { saveTimeOffType } from "../actions";

type T = { id: string; name: string; isPaid: boolean; requiresApproval: boolean; defaultAnnualHours: number; isActive: boolean };

export function TypeRow({ t }: { t: T | null }) {
  return (
    <ActionForm action={saveTimeOffType.bind(null, t?.id ?? null)} successMessage={t ? "Saved." : "Added."}
      className={`card flex flex-wrap items-center gap-3 p-3 ${t && !t.isActive ? "opacity-60" : ""}`}>
      <input name="name" aria-label="Name" required placeholder="Name" className="input w-48" defaultValue={t?.name} />
      <label className="flex items-center gap-1.5 text-sm">
        <input name="defaultAnnualHours" aria-label="Annual hours" inputMode="decimal" className="input w-20" defaultValue={t?.defaultAnnualHours ?? 0} /> hours / year
      </label>
      <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="isPaid" defaultChecked={t?.isPaid ?? true} /> Paid</label>
      <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="requiresApproval" defaultChecked={t?.requiresApproval ?? true} /> Needs approval</label>
      {t && <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="isActive" defaultChecked={t.isActive} /> Active</label>}
      <button className="btn-secondary ml-auto">{t ? "Save" : "Add"}</button>
    </ActionForm>
  );
}
