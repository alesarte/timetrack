import { requireRole } from "@/lib/authz";
import { db } from "@/lib/db";
import { formatDate, toISODate } from "@/lib/time";
import { ActionForm, Field } from "@/components/action-form";
import { Badge } from "@/components/ui";
import { addAccountant, setAccountantActive } from "./actions";

export const metadata = { title: "Accountants" };

export default async function AccountantsPage() {
  await requireRole("ADMIN");
  const rows = await db.accountant.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }] });
  return (
    <div className="max-w-2xl">
      <h2 className="text-lg font-bold">Accountants</h2>
      <p className="mb-4 mt-1 text-sm text-slate-600">An accountant signs in to run and export every report: time, expenses with receipts, uninvoiced work, invoices, time off with vacation earned, and payroll. They can&apos;t track time, change anything or open other pages, and they don&apos;t appear in the team.</p>
      {rows.length > 0 && (
        <ul className="card mb-6 divide-y divide-slate-100">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
              <span className="min-w-0"><span className="font-semibold">{r.name}</span> {!r.isActive && <Badge>No access</Badge>}<span className="block text-slate-600">{r.email}</span></span>
              <span className="ml-auto text-slate-500">{r.lastLoginAt ? `Last signed in ${formatDate(toISODate(r.lastLoginAt))}` : "Hasn't signed in yet"}</span>
              <form action={setAccountantActive.bind(null, r.id, !r.isActive)}><button className={r.isActive ? "btn-danger-link" : "btn-secondary"}>{r.isActive ? "Remove access" : "Give access back"}</button></form>
            </li>
          ))}
        </ul>
      )}
      <ActionForm action={addAccountant} className="card p-5" submitLabel="Add accountant" successMessage="Added. They can sign in now.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name"><input name="name" required className="input" /></Field>
          <Field label="Microsoft 365 sign-in" hint="It has to be an account in your own Microsoft 365."><input name="email" type="email" required className="input" /></Field>
        </div>
      </ActionForm>
    </div>
  );
}
