"use client";
import { ActionForm } from "@/components/action-form";
import { setAllowance } from "../../time-off/actions";

export function Allowances(p: { userId: string; year: number; rows: { typeId: string; name: string; override: number | null; standard: number; used: number }[] }) {
  return (
    <ActionForm action={setAllowance.bind(null, p.userId)} submitLabel="Save allowances" successMessage="Saved." className="space-y-2 text-sm">
      <input type="hidden" name="year" value={p.year} />
      {p.rows.map((r) => (
        <label key={r.typeId} className="flex items-center gap-2">
          <span className="flex-1">{r.name}<span className="block text-xs text-slate-500">{r.used}h taken · standard {r.standard}h</span></span>
          <input name={`allow.${r.typeId}`} inputMode="decimal" placeholder={String(r.standard)} defaultValue={r.override ?? ""} className="input w-20 py-1" aria-label={`${r.name} hours`} />
        </label>
      ))}
      <p className="text-xs text-slate-500">Leave blank to use the standard allowance.</p>
    </ActionForm>
  );
}
