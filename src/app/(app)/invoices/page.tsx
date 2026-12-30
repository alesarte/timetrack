import { Icon } from "@/components/icons";
import Link from "next/link";
import { requireRole } from "@/lib/authz";
import { db } from "@/lib/db";
import { underClient } from "@/lib/data/clients";
import { listInvoices } from "@/lib/data/invoices";
import { getSettings } from "@/lib/data/settings";
import { displayStatus } from "@/lib/invoice-math";
import { todayIn, formatDate } from "@/lib/time";
import { PageHeader, Badge, Empty, money } from "@/components/ui";
import type { Prisma } from "@/generated/prisma/client";

export const metadata = { title: "Invoices" };

const TABS = [
  ["open", "Open"], ["draft", "Drafts"], ["paid", "Paid"], ["closed", "Written off"], ["all", "All"],
] as const;

type SP = { status?: string; client?: string };

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireRole("ADMIN");
  const sp = await searchParams;
  const today = todayIn(user.timezone);
  const settings = await getSettings();
  const tab = TABS.some(([k]) => k === sp.status) ? sp.status! : "open";
  const statusWhere: Record<string, Prisma.InvoiceWhereInput> = {
    open: { status: "OPEN" }, draft: { status: "DRAFT" }, paid: { status: "PAID" }, closed: { status: "CLOSED" }, all: {},
  };
  const clientFilter = sp.client ? { client: underClient(sp.client) } : {};
  const [rows, open, clients] = await Promise.all([
    listInvoices({ ...statusWhere[tab], ...clientFilter }),
    listInvoices({ status: "OPEN", ...clientFilter }),
    db.client.findMany({ where: { invoices: { some: {} } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const drafts = await db.invoice.count({ where: { status: "DRAFT", ...clientFilter } });

  // Summary in the company currency; invoices in other currencies are listed separately.
  const cur = settings.currency;
  const sameCur = open.filter((r) => r.currency === cur);
  const outstanding = sameCur.reduce((s, r) => s + r.total - r.paid, 0);
  const overdue = sameCur.filter((r) => r.dueDate < today).reduce((s, r) => s + r.total - r.paid, 0);
  const otherCur = open.length - sameCur.length;
  const q = (o: Partial<SP>) => {
    const p = new URLSearchParams(Object.entries({ ...sp, ...o }).filter(([, v]) => v) as [string, string][]);
    const s = p.toString();
    return s ? `?${s}` : "";
  };

  return (
    <div>
      <PageHeader title="Invoices" actions={<>
        <a href={`/api/invoices/export${q({ status: tab })}`} className="btn-secondary">Export CSV</a>
        <Link href="/manage/invoice-settings" className="btn-secondary">Configure</Link>
        {open.length > 0 && <Link href="/invoices/payment" className="btn-secondary">Record payment</Link>}
        <Link href="/invoices/new" className="btn-primary"><Icon name="plus" className="h-[18px] w-[18px]" />New invoice</Link>
      </>} />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="card p-4">
          <div className="text-sm text-slate-500">Outstanding</div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{money(outstanding, cur)}</div>
          <div className="text-xs text-slate-500">{open.length} open invoice{open.length === 1 ? "" : "s"}{otherCur ? ` (${otherCur} in other currencies not included)` : ""}</div>
        </div>
        <div className="card p-4">
          <div className="text-sm text-slate-500">Overdue</div>
          <div className={`mt-1 text-2xl font-bold tabular-nums ${overdue > 0 ? "text-red-600" : ""}`}>{money(overdue, cur)}</div>
          <div className="text-xs text-slate-500">Past the due date and not fully paid</div>
        </div>
        <div className="card p-4">
          <div className="text-sm text-slate-500">Drafts</div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{drafts}</div>
          <div className="text-xs text-slate-500">Not sent yet</div>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-3 border-b border-slate-200">
        <div className="flex gap-1">
          {TABS.map(([k, label]) => (
            <Link key={k} href={`/invoices${q({ status: k === "open" ? undefined : k })}`}
              className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${tab === k ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
              {label}
            </Link>
          ))}
        </div>
        <form className="mb-2 ml-auto flex items-center gap-2 text-sm">
          {tab !== "open" && <input type="hidden" name="status" value={tab} />}
          <select name="client" defaultValue={sp.client ?? ""} className="input py-1.5" aria-label="Client">
            <option value="">All clients</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button className="btn-secondary">Filter</button>
        </form>
      </div>

      {rows.length === 0 ? (
        <Empty>
          {tab === "open" ? "No open invoices." : "No invoices here."}{" "}
          <Link href="/invoices/new" className="text-brand-700 hover:underline">Create an invoice</Link>
        </Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="table-head text-left text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Number</th><th className="px-4 py-2.5">Client</th><th className="px-4 py-2.5">Issued</th>
                <th className="px-4 py-2.5">Due</th><th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Total</th><th className="px-4 py-2.5 text-right">Amount due</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const st = displayStatus(r, today);
                const due = r.status === "OPEN" ? r.total - r.paid : 0;
                return (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5"><Link href={`/invoices/${r.id}`} className="font-semibold text-brand-700 hover:underline">{r.number}</Link></td>
                    <td className="px-4 py-2.5">{r.client}{r.subject && <div className="text-xs text-slate-500">{r.subject}</div>}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">{formatDate(r.issueDate)}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">{formatDate(r.dueDate)}</td>
                    <td className="px-4 py-2.5"><Badge tone={st.tone}>{st.label}</Badge></td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{money(r.total, r.currency)}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{money(due, r.currency)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
