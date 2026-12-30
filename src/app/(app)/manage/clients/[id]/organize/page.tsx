import { notFound, redirect } from "next/navigation";
import { requireRole } from "@/lib/authz";
import { db } from "@/lib/db";
import { PageHeader } from "@/components/ui";
import { Organizer } from "./organizer";

export const metadata = { title: "Organize departments" };

export default async function OrganizePage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("ADMIN");
  const { id } = await params;
  const client = await db.client.findUnique({ where: { id }, include: { departments: { orderBy: { name: "asc" } } } });
  if (!client) notFound();
  if (client.parentId) redirect(`/manage/clients/${client.parentId}/organize`);
  const [projects, others] = await Promise.all([
    db.project.findMany({ where: { client: { OR: [{ id }, { parentId: id }] } }, orderBy: [{ isActive: "desc" }, { name: "asc" }], select: { id: true, name: true, code: true, isActive: true, clientId: true } }),
    db.client.findMany({ where: { parentId: null, id: { not: id }, departments: { none: {} } }, orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
  ]);
  return (
    <div className="max-w-4xl">
      <PageHeader title={`Organize ${client.name}`} back={{ href: `/manage/clients/${id}`, label: client.name }} />
      <Organizer key={client.departments.length} clientId={id} name={client.name} departments={client.departments.map((d) => ({ id: d.id, name: d.department ?? d.name }))} projects={projects}
        others={others.map((c) => ({ id: c.id, name: c.isActive ? c.name : `${c.name} (archived)`, short: c.name.toLowerCase().startsWith(client.name.toLowerCase()) ? c.name.slice(client.name.length).replace(/^[\s:–-]+/, "") : c.name }))} />
    </div>
  );
}
