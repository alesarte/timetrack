import { requireRole } from "@/lib/authz";
import { Icon } from "@/components/icons";
import { notFound } from "next/navigation";
import Link from "next/link";
import { db } from "@/lib/db";
import { Badge } from "@/components/ui";
import { ClientForm } from "../client-form";
import { ContactForm, DeleteContactButton } from "./contacts";
import { DepartmentForm, MoveProjects, StandardTasks } from "./departments";

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("ADMIN");
  const { id } = await params;
  const client = await db.client.findUnique({
    where: { id },
    include: {
      contacts: { orderBy: { firstName: "asc" } }, projects: { orderBy: [{ isActive: "desc" }, { name: "asc" }] }, parent: { include: { contacts: { orderBy: { firstName: "asc" } } } },
      standardTasks: { include: { task: true }, orderBy: { task: { name: "asc" } } },
      departments: { orderBy: { name: "asc" }, include: { _count: { select: { contacts: true } } } },
    },
  });
  if (!client) notFound();
  const family = client.parentId ?? client.id;
  const [free, near] = await Promise.all([
    // Clients on their own: any of them can become a department or take one.
    db.client.findMany({ where: { parentId: null, id: { not: id } }, orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true, _count: { select: { departments: true } } } }),
    db.project.findMany({ where: { clientId: { not: id }, client: { OR: [{ id: family }, { parentId: family }] } }, orderBy: { name: "asc" }, include: { client: true } }),
  ]);
  const isParent = client.departments.length > 0;
  return (
    <div>
      <Link href={client.parent ? `/manage/clients/${client.parent.id}` : "/manage/clients"} className="mb-3 inline-flex items-center gap-1 text-sm text-brand-700 hover:underline"><Icon name="back" className="h-4 w-4" />{client.parent?.name ?? "All clients"}</Link>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="page-title">{client.department ?? client.name}</h1>
        {client.parent && <span className="text-slate-500">Department of {client.parent.name}</span>}
        {client.isActive && <span className="ml-auto flex flex-wrap gap-2">{isParent && <Link href={`/invoices/new?client=${id}&whole=1`} className="btn-secondary">Invoice the whole client</Link>}<Link href={`/invoices/new?client=${id}`} className="btn-primary">New invoice</Link></span>}
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <div className="card p-5">
            <h3 className="mb-3 font-bold">Details</h3>
            <ClientForm key={client.updatedAt.toISOString()} client={{ id, name: client.name, currency: client.currency, address: client.address, isActive: client.isActive, allowAi: client.allowAi, parentId: client.parentId, department: client.department, disbursementPercent: client.disbursementPercent === null ? null : Number(client.disbursementPercent) }} parents={isParent ? [] : free.filter((c) => c.isActive || c.id === client.parentId)} />
          </div>
          <div className="card p-5">
            <h3 className="font-bold">Standard tasks</h3>
            <p className="mb-3 mt-1 text-sm text-slate-600">{client.parent ? `New projects in ${client.department} start with these. Leave this empty to use the ones for ${client.parent.name}.` : isParent ? "New projects start with these, unless their department has its own list." : "New projects for this client start with these."}</p>
            <StandardTasks clientId={id} tasks={client.standardTasks.map((t) => t.task.name)} where={client.parent ? "this department's active projects" : isParent ? "this client's active projects, except in departments with their own list" : "this client's active projects"} />
          </div>
        </div>
        <div className="space-y-6">
          {!client.parent && (
            <div className="card p-5">
              <div className="flex items-center gap-3"><h3 className="font-bold">Departments</h3><Link href={`/manage/clients/${id}/organize`} className="btn-secondary ml-auto">Organize projects</Link></div>
              <p className="mb-3 mt-1 text-sm text-slate-600">For a client you invoice by department. Each has its own contacts, address and invoices.</p>
              {isParent && <ul className="mb-4 divide-y divide-slate-100 border-y border-slate-100 text-sm">
                {client.departments.map((d) => (
                  <li key={d.id}><Link href={`/manage/clients/${d.id}`} className="flex items-center gap-2 py-2.5 hover:bg-slate-50"><span className="font-semibold text-brand-700">{d.department}</span>{!d.isActive && <Badge>Archived</Badge>}<span className="ml-auto text-slate-500">{d._count.contacts} contact{d._count.contacts === 1 ? "" : "s"}</span></Link></li>
                ))}
              </ul>}
              <DepartmentForm clientId={id} others={free.filter((c) => !c._count.departments)} />
            </div>
          )}
          <div className="card p-5">
            <h3 className="mb-3 font-bold">Contacts</h3>
            <ul className="mb-4 divide-y divide-slate-100">
              {client.contacts.map((c) => (
                <li key={c.id} className="flex items-center gap-2 py-2 text-sm">
                  <div>
                    <div className="font-medium">{c.firstName} {c.lastName} {c.title && <span className="text-slate-500">· {c.title}</span>}</div>
                    <div className="text-slate-500">{[c.email, c.phone].filter(Boolean).join(" · ")}</div>
                  </div>
                  <DeleteContactButton id={c.id} />
                </li>
              ))}
              {client.contacts.length === 0 && <li className="py-2 text-sm text-slate-500">No contacts{client.department ? ` for ${client.department}` : ""}. Contacts are offered first when you send an invoice.</li>}
            </ul>
            {client.parent && client.parent.contacts.length > 0 && <p className="mb-4 text-sm text-slate-600">Also offered, from {client.parent.name}: {client.parent.contacts.map((c) => [c.firstName, c.lastName].filter(Boolean).join(" ")).join(", ")}.</p>}
            <ContactForm clientId={client.id} />
          </div>
          <div className="card p-5">
            <h3 className="mb-3 font-bold">Projects</h3>
            <ul className="space-y-1 text-sm">
              {client.projects.map((p) => (
                <li key={p.id}><Link className="text-brand-700 hover:underline" href={`/projects/${p.id}`}>{p.name}</Link>{!p.isActive && " (archived)"}</li>
              ))}
              {client.projects.length === 0 && <li className="text-slate-500">{isParent ? "None outside its departments." : "No projects yet."}</li>}
            </ul>
            {near.length > 0 && <MoveProjects clientId={id} projects={near.map((p) => ({ id: p.id, name: p.isActive ? p.name : `${p.name} (archived)`, from: p.client.department ?? p.client.name }))} />}
          </div>
        </div>
      </div>
    </div>
  );
}
