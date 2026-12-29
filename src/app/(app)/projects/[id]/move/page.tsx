import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/authz";
import { sameClient, underClient } from "@/lib/data/clients";
import { getSettings, hoursFormat } from "@/lib/data/settings";
import { formatHours } from "@/lib/time";
import { PageHeader } from "@/components/ui";
import { MoveForm } from "./move-form";

export const metadata = { title: "Move tasks" };

export default async function MovePage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("ADMIN");
  const { id } = await params;
  const project = await db.project.findUnique({ where: { id }, include: { client: true, tasks: { where: { isActive: true }, include: { task: true }, orderBy: { task: { name: "asc" } } } } });
  if (!project || project.isFixedFee) notFound();
  const [open, done, others, homes, settings] = await Promise.all([
    db.timeEntry.groupBy({ by: ["taskId"], where: { projectId: id, invoiceId: null }, _sum: { hours: true } }),
    db.timeEntry.groupBy({ by: ["taskId"], where: { projectId: id, invoiceId: { not: null } }, _sum: { hours: true } }),
    db.project.findMany({ where: { ...sameClient(project.client), id: { not: id }, isActive: true, isFixedFee: false }, orderBy: { name: "asc" }, select: { id: true, name: true, client: { select: { department: true } } } }),
    db.client.findMany({ where: { isActive: true, AND: underClient(project.client.parentId ?? project.clientId) }, orderBy: { name: "asc" } }),
    getSettings(),
  ]);
  const f = hoursFormat(settings), sum = (rows: typeof open, taskId: string) => formatHours(Number(rows.find((o) => o.taskId === taskId)?._sum.hours ?? 0), f);
  return (
    <div>
      <PageHeader back={{ href: `/projects/${id}`, label: project.name }} title="Move tasks to another project" />
      <MoveForm projectId={id} project={project.name} client={project.clientId}
        homes={homes.map((h) => ({ id: h.id, name: h.department ?? h.name }))}
        others={others.map((o) => ({ id: o.id, name: o.client.department ? `${o.name} (${o.client.department})` : o.name }))}
        rows={project.tasks.map((t) => ({ id: t.taskId, task: t.task.name, open: sum(open, t.taskId), invoiced: sum(done, t.taskId) }))} />
    </div>
  );
}
