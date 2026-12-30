import Link from "next/link";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/authz";
import { db } from "@/lib/db";
import { uninvoiced } from "@/lib/data/reports";
import { getSettings } from "@/lib/data/settings";
import { PRESETS, resolveRange } from "@/lib/ranges";
import { formatDate, toISODate, todayIn } from "@/lib/time";
import { PageHeader, money } from "@/components/ui";
import { disbursementRate, underClient } from "@/lib/data/clients";
import { feeStatus } from "@/lib/data/fees";
import { NewInvoiceForm, StartInvoice } from "./new-form";

export const metadata = { title: "New invoice" };

export default async function NewInvoicePage({ searchParams }: { searchParams: Promise<{ client?: string; whole?: string }> }) {
  const user = await requireRole("ADMIN"), { client: clientId, whole: all } = await searchParams, settings = await getSettings();
  const rows = await uninvoiced({ from: null, to: null });

  if (!clientId) {
    const clients = await db.client.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
    const waiting = new Map<string, { name: string; currency: string; amount: number }>();
    for (const r of rows) {
      const c = waiting.get(r.clientId) ?? { name: r.client, currency: r.currency, amount: 0 };
      c.amount += r.amount + r.expenses + r.fee;
      waiting.set(r.clientId, c);
    }
    return (
      <div className="max-w-2xl">
        <PageHeader title="New invoice" back={{ href: "/invoices", label: "Invoices" }} />
        <StartInvoice clients={clients} />
        {waiting.size > 0 && (
          <div className="card mt-6">
            <h2 className="border-b border-slate-100 px-5 py-3 font-bold">Clients with uninvoiced work</h2>
            <ul className="divide-y divide-slate-100 text-sm">
              {[...waiting.entries()].map(([id, c]) => (
                <li key={id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-2.5">
                  <span className="font-medium">{c.name}</span><span className="ml-auto tabular-nums text-slate-600">{money(c.amount, c.currency)}</span>
                  <Link href={`/invoices/new?client=${id}`} className="btn-secondary">Choose projects</Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  }

  const client = await db.client.findUnique({ where: { id: clientId }, include: { parent: true, departments: { where: { isActive: true }, orderBy: { name: "asc" } } } });
  if (!client) redirect("/invoices/new");
  const whole = all === "1" && client.departments.length > 0;
  // By department unless the whole client is asked for.
  const owner = whole ? { client: underClient(client.id) } : { clientId: client.id };
  const pending = { project: owner, isBillable: true, invoiceId: null, status: { not: "APPROVED" as const } };
  const [projects, lines, time, expenses] = await Promise.all([
    db.project.findMany({ where: { ...owner, isBillable: true }, orderBy: [{ client: { name: "asc" } }, { isActive: "desc" }, { name: "asc" }], select: { id: true, name: true, code: true, isActive: true, client: { select: { department: true } } } }),
    db.invoiceLineItem.findMany({
      where: { project: owner }, orderBy: [{ invoice: { issueDate: "desc" } }, { invoice: { createdAt: "desc" } }], distinct: ["projectId"],
      select: { projectId: true, invoice: { select: { id: true, number: true, issueDate: true, total: true, currency: true, periodStart: true, periodEnd: true } } },
    }),
    db.timeEntry.groupBy({ by: ["projectId"], where: { ...pending, draftFrom: null, project: { ...owner, isFixedFee: false } }, _sum: { hours: true } }),
    db.expense.groupBy({ by: ["projectId"], where: pending, _sum: { totalCost: true } }),
  ]);
  const fees = await feeStatus(projects.map((p) => p.id)), today = todayIn(user.timezone);
  const amounts = new Map(rows.map((r) => [r.projectId, r]));

  return (
    <div className="max-w-5xl">
      <PageHeader title={`New invoice for ${client.name}`} back={{ href: "/invoices/new", label: "Choose another client" }} />
      {client.departments.length > 0 && (
        <nav aria-label="Departments" className="card mb-5 flex flex-wrap items-center gap-2 p-4 text-sm"><span className="mr-2 text-slate-600">{whole ? "One invoice for every department. To bill them separately, choose one:" : "Which department is this for?"}</span>
          {client.departments.map((d) => <Link key={d.id} href={`/invoices/new?client=${d.id}`} className="btn-secondary">{d.department}</Link>)}
          {whole ? null : <Link href={`/invoices/new?client=${client.id}&whole=1`} className="btn-secondary">Whole client, on one invoice</Link>}</nav>
      )}
      {client.departments.length > 0 && !whole && projects.length === 0 ? null : <NewInvoiceForm
        key={`${client.id} ${whole}`} clientId={client.id} disbursements={disbursementRate(client)} currency={client.currency} approvalOn={settings.requireTimesheetApproval} warn={settings.invoiceApprovalWarnings}
        ranges={PRESETS.filter(([k]) => k !== "all" && k !== "custom").map(([key, label]) => { const r = resolveRange(key, today, settings.weekStartsOn, undefined, undefined, settings.fiscalYearStartMonth); return { key, label, from: r.from!, to: r.to! }; })}
        projects={projects.map((p) => {
          const a = amounts.get(p.id), last = lines.find((l) => l.projectId === p.id)?.invoice;
          return {
            id: p.id, name: p.name, department: whole ? p.client.department : null, code: p.code, isActive: p.isActive, amount: a?.amount ?? 0, expenses: a?.expenses ?? 0, fee: fees.get(p.id) ?? null,
            unapprovedHours: Number(time.find((t) => t.projectId === p.id)?._sum.hours ?? 0), unapprovedExpenses: Number(expenses.find((t) => t.projectId === p.id)?._sum.totalCost ?? 0),
            last: last ? { id: last.id, number: last.number, date: formatDate(toISODate(last.issueDate)), amount: money(Number(last.total), last.currency), period: last.periodStart && last.periodEnd ? `${formatDate(toISODate(last.periodStart))} – ${formatDate(toISODate(last.periodEnd))}` : null } : null,
          };
        }).filter((p) => p.isActive || p.amount || p.expenses || p.fee?.remaining)}
      />}
    </div>
  );
}
