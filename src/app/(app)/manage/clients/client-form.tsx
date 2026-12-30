"use client";
import { useState } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { saveClient } from "../actions";

type Client = { id: string; name: string; currency: string; address: string | null; isActive: boolean; allowAi: boolean; parentId: string | null; department: string | null; disbursementPercent: number | null };

export function ClientForm({ client, parents = [] }: { client: Client | null; /** Clients this one could be a department of. */ parents?: { id: string; name: string }[] }) {
  const [parent, setParent] = useState(client?.parentId ?? "");
  return (
    <ActionForm action={saveClient.bind(null, client?.id ?? null)} submitLabel={client ? "Save client" : "Add client"} className="space-y-4">
      {parent
        ? <Field label="Department"><input name="department" aria-label="Department" required className="input" maxLength={100} defaultValue={client?.department ?? client?.name} /></Field>
        : <Field label="Name"><input name="name" aria-label="Name" required className="input" defaultValue={client?.name} /></Field>}
      {parents.length > 0 && (
        <Field label="Part of"><select name="parentId" aria-label="Part of" className="input" value={parent} onChange={(e) => setParent(e.target.value)}><option value="">Nothing, it&apos;s a client</option>{parents.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      )}
      <Field label="Currency">
        <select name="currency" className="input" defaultValue={client?.currency ?? "CAD"}>
          {["CAD", "USD", "EUR", "GBP"].map((c) => <option key={c}>{c}</option>)}
        </select>
      </Field>
      <Field label="Address" hint={parent ? "Printed on this department's invoices. Leave it empty to use the client's address." : "Printed on invoices."}><textarea name="address" rows={3} className="input" defaultValue={client?.address ?? ""} /></Field>
      <Field label="Disbursements %" hint={parent ? "Leave it empty to use the client's. Enter 0 for none." : "Added to invoices as its own line, worked out on billable hours and fees only. Leave it empty for none."}><input name="disbursementPercent" aria-label="Disbursements percent" inputMode="decimal" className="input w-28" defaultValue={client?.disbursementPercent ?? ""} /></Field>
      <label className="flex gap-2 text-sm"><input type="checkbox" name="allowAi" defaultChecked={client?.allowAi ?? true} />
        <span>Claude can use this client&apos;s work<span className="block text-xs text-slate-500">Untick to keep this client out of AI. Emails, messages and meetings that name the client or its projects, or involve its contacts, are left out of Auto and Ask Claude.</span></span></label>
      {client && (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={client.isActive} /> Active (untick to archive)</label>
      )}
    </ActionForm>
  );
}
