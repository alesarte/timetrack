"use client";
import { ActionForm, Field } from "@/components/action-form";
import { saveClient } from "../actions";

type Client = { id: string; name: string; currency: string; address: string | null; isActive: boolean };

export function ClientForm({ client }: { client: Client | null }) {
  return (
    <ActionForm action={saveClient.bind(null, client?.id ?? null)} submitLabel={client ? "Save client" : "Add client"} className="space-y-4">
      <Field label="Name"><input name="name" required className="input" defaultValue={client?.name} /></Field>
      <Field label="Currency">
        <select name="currency" className="input" defaultValue={client?.currency ?? "CAD"}>
          {["CAD", "USD", "EUR", "GBP"].map((c) => <option key={c}>{c}</option>)}
        </select>
      </Field>
      <Field label="Address"><textarea name="address" rows={3} className="input" defaultValue={client?.address ?? ""} /></Field>
      {client && (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={client.isActive} /> Active (untick to archive)</label>
      )}
    </ActionForm>
  );
}
