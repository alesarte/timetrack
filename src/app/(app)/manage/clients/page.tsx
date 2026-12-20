import Link from "next/link";
import { db } from "@/lib/db";
import { Badge } from "@/components/ui";
import { ClientForm } from "./client-form";

export const metadata = { title: "Clients" };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ archived?: string }> }) {
  const showArchived = (await searchParams).archived === "1";
  const clients = await db.client.findMany({
    where: showArchived ? {} : { isActive: true },
    include: { _count: { select: { projects: { where: { isActive: true } }, contacts: true } } },
    orderBy: { name: "asc" },
  });
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="card divide-y divide-slate-100">
        {clients.map((c) => (
          <Link key={c.id} href={`/manage/clients/${c.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50">
            <span className="font-semibold text-slate-900">{c.name}</span>
            {!c.isActive && <Badge>Archived</Badge>}
            <span className="ml-auto text-sm text-slate-500">
              {c._count.projects} active project{c._count.projects === 1 ? "" : "s"} · {c._count.contacts} contact{c._count.contacts === 1 ? "" : "s"} · {c.currency}
            </span>
          </Link>
        ))}
        {clients.length === 0 && <p className="p-8 text-center text-slate-500">No clients yet.</p>}
        <div className="px-5 py-3 text-sm">
          <Link href={showArchived ? "/manage/clients" : "/manage/clients?archived=1"} className="text-brand-700 hover:underline">
            {showArchived ? "Hide archived clients" : "Show archived clients"}
          </Link>
        </div>
      </div>
      <div className="card h-fit p-5">
        <h2 className="mb-3 font-bold">New client</h2>
        <ClientForm client={null} />
      </div>
    </div>
  );
}
