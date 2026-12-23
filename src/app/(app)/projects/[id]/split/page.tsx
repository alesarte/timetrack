import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/authz";
import { getSettings, hoursFormat } from "@/lib/data/settings";
import { splitCode } from "@/lib/similar";
import { formatHours } from "@/lib/time";
import { PageHeader } from "@/components/ui";
import { SplitForm } from "./split-form";

export const metadata = { title: "Turn tasks into projects" };

export default async function SplitPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("ADMIN");
  const { id } = await params;
  const [project, open, all, settings] = await Promise.all([
    db.project.findUnique({ where: { id }, include: { tasks: { where: { isActive: true }, include: { task: true }, orderBy: { task: { name: "asc" } } } } }),
    db.timeEntry.groupBy({ by: ["taskId"], where: { projectId: id, invoiceId: null }, _sum: { hours: true } }),
    db.task.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    getSettings(),
  ]);
  if (!project) notFound();
  const f = hoursFormat(settings);
  const rows = project.tasks.map((t) => {
    const guess = splitCode(t.task.name);
    return { id: t.taskId, task: t.task.name, ...guess, hours: formatHours(Number(open.find((o) => o.taskId === t.taskId)?._sum.hours ?? 0), f) };
  });
  // Plain task names suit any project; ones with a code are usually projects in disguise.
  const usual = all.filter((t) => !splitCode(t.name).code);
  return (
    <div>
      <PageHeader back={{ href: `/projects/${id}`, label: project.name }} title="Turn tasks into projects" />
      <SplitForm projectId={id} group={project.groupName ?? project.name} rows={rows} tasks={usual} suggested={usual.find((t) => /^general project management$/i.test(t.name))?.id ?? usual.find((t) => /project management/i.test(t.name))?.id ?? ""} />
    </div>
  );
}
