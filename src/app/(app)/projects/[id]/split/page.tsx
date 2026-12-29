import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/authz";
import { standardTasks, underClient } from "@/lib/data/clients";
import { getSettings, hoursFormat } from "@/lib/data/settings";
import { splitCode } from "@/lib/similar";
import { formatHours } from "@/lib/time";
import { PageHeader } from "@/components/ui";
import { SplitForm } from "./split-form";

export const metadata = { title: "Turn tasks into projects" };

export default async function SplitPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("ADMIN");
  const { id } = await params;
  const project = await db.project.findUnique({ where: { id }, include: { client: true, tasks: { where: { isActive: true }, include: { task: true }, orderBy: { task: { name: "asc" } } } } });
  if (!project) notFound();
  const family = project.client.parentId ?? project.clientId;
  const [open, done, people, all, homes, standard, settings] = await Promise.all([
    db.timeEntry.groupBy({ by: ["taskId"], where: { projectId: id, invoiceId: null }, _sum: { hours: true } }),
    db.timeEntry.groupBy({ by: ["taskId"], where: { projectId: id, invoiceId: { not: null } }, _sum: { hours: true } }),
    db.user.findMany({ where: { timeEntries: { some: { projectId: id } } }, orderBy: { firstName: "asc" }, select: { id: true, firstName: true, lastName: true } }),
    db.task.findMany({ where: { isActive: true, OR: [{ clientId: null }, { clientId: family }] }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.client.findMany({ where: { isActive: true, AND: underClient(family) }, orderBy: { name: "asc" } }),
    standardTasks(), getSettings(),
  ]);
  const f = hoursFormat(settings), sum = (rows: typeof open, taskId: string) => Number(rows.find((o) => o.taskId === taskId)?._sum.hours ?? 0);
  // Plain task names suit any project; ones with a code are usually projects in disguise.
  const usual = all.filter((t) => !splitCode(t.name).code), set = standard[project.clientId] ?? [];
  const guess = usual.find((t) => /^general project management$/i.test(t.name)) ?? usual.find((t) => /project management/i.test(t.name));
  return (
    <div>
      <PageHeader back={{ href: `/projects/${id}`, label: project.name }} title="Turn tasks into projects" />
      <SplitForm projectId={id} project={project.name} client={project.clientId}
        homes={homes.map((h) => ({ id: h.id, name: h.department ?? h.name }))}
        rows={project.tasks.map((t) => ({ id: t.taskId, task: t.task.name, ...splitCode(t.task.name), open: formatHours(sum(open, t.taskId), f), invoiced: formatHours(sum(done, t.taskId), f) }))}
        tasks={usual} suggested={set.length ? set : guess ? [guess.id] : []} people={people.map((u) => ({ id: u.id, name: `${u.firstName} ${u.lastName}` }))} />
    </div>
  );
}
