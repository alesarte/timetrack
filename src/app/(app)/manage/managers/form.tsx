"use client";
import { ActionForm } from "@/components/action-form";
import { saveManagers } from "../settings/actions";

export function ManagersForm({ people }: { people: { id: string; name: string; managerId: string }[] }) {
  return (
    <ActionForm action={saveManagers} submitLabel="Save managers" savedMessage="Managers saved.">
      <table className="card w-full text-sm">
        <thead className="table-head text-left text-slate-500"><tr><th className="px-4 py-2.5">Person</th><th className="px-4 py-2.5">Timesheets approved by</th></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {people.map((p) => (
            <tr key={p.id}><td className="px-4 py-2.5 font-medium">{p.name}</td>
              <td className="px-4 py-2.5"><select name={`manager.${p.id}`} aria-label={`Manager for ${p.name}`} className="input" defaultValue={p.managerId}><option value="">Administrators</option>{people.filter((m) => m.id !== p.id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></td></tr>
          ))}
        </tbody>
      </table>
    </ActionForm>
  );
}
