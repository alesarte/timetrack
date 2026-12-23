import Link from "next/link";
import { requireRole } from "@/lib/authz";
import { db } from "@/lib/db";
import { uninvoiced } from "@/lib/data/reports";
import { getSettings } from "@/lib/data/settings";
import { todayIn } from "@/lib/time";
import { PageHeader, money } from "@/components/ui";
import { feeStatus } from "@/lib/data/fees";
import { NewInvoiceForm } from "./new-form";

export const metadata = { title: "New invoice" };

export default async function NewInvoicePage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const user = await requireRole("ADMIN");
  const sp = await searchParams;
  const settings = await getSettings();
  const [clients, rows] = await Promise.all([
    db.client.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, currency: true } }),
    uninvoiced({ from: null, to: null }),
  ]);
  const client = sp.client ? await db.client.findUnique({ where: { id: sp.client } }) : null;

  // Uninvoiced totals per client, to help choose who to bill.
  const byClient = new Map<string, { name: string; currency: string; amount: number }>();
  for (const r of rows) {
    const c = byClient.get(r.clientId) ?? { name: r.client, currency: r.currency, amount: 0 };
    c.amount += r.amount + r.expenses + r.fee;
    byClient.set(r.clientId, c);
  }

  if (!client) {
    return (
      <div className="max-w-3xl">
        <PageHeader title="New invoice" back={{ href: "/invoices", label: "Invoices" }} />
        <form className="card mb-6 flex flex-wrap items-end gap-3 p-5">
          <div className="min-w-64 flex-1">
            <label className="label" htmlFor="client">Client</label>
            <select id="client" name="client" className="input" required defaultValue="">
              <option value="" disabled>Choose a client…</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <button className="btn-primary">Next</button>
        </form>
        {byClient.size > 0 && (
          <div className="card">
            <h2 className="border-b border-slate-100 px-5 py-3 font-bold">Clients with uninvoiced work</h2>
            <ul className="divide-y divide-slate-100 text-sm">
              {[...byClient.entries()].map(([id, c]) => (
                <li key={id} className="flex items-center gap-3 px-5 py-2.5">
                  <span className="font-medium">{c.name}</span>
                  <span className="ml-auto tabular-nums text-slate-600">{money(c.amount, c.currency)}</span>
                  <Link href={`/invoices/new?client=${id}`} className="btn-secondary">Invoice</Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  }

  const projects = await db.project.findMany({
    where: { clientId: client.id, isBillable: true },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: { id: true, name: true, code: true, isActive: true },
  });
  const fees = await feeStatus(projects.map((p) => p.id));
  const amounts = new Map(rows.filter((r) => r.clientId === client.id).map((r) => [r.projectId, r]));

  return (
    <div className="max-w-3xl">
      <PageHeader title={`New invoice for ${client.name}`} back={{ href: "/invoices/new", label: "Choose another client" }} />
      <NewInvoiceForm
        clientId={client.id}
        currency={client.currency}
        today={todayIn(user.timezone)}
        terms={settings.defaultPaymentTermDays}
        approvalOn={settings.requireTimesheetApproval}
        projects={projects
          .map((p) => {
            const a = amounts.get(p.id);
            return { id: p.id, name: p.code ? `[${p.code}] ${p.name}` : p.name, isActive: p.isActive, hours: a?.hours ?? 0, amount: a?.amount ?? 0, expenses: a?.expenses ?? 0, fee: fees.get(p.id) ?? null };
          })
          .filter((p) => p.isActive || p.amount || p.expenses || p.fee?.remaining)}
      />
    </div>
  );
}
