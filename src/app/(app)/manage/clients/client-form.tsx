"use client";
import { ActionForm, Field } from "@/components/action-form";
import { saveClient } from "../actions";

type Client = { id: string; name: string; currency: string; address: string | null; isActive: boolean; allowAi: boolean };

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
      <label className="flex gap-2 text-sm"><input type="checkbox" name="allowAi" defaultChecked={client?.allowAi ?? true} />
        <span>Auto can use this client&apos;s work<span className="block text-xs text-slate-500">Untick to keep this client out of AI. Emails, messages and meetings that name the client or its projects, or involve its contacts, are left out.</span></span></label>
      {client && (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={client.isActive} /> Active (untick to archive)</label>
      )}
    </ActionForm>
  );
}
