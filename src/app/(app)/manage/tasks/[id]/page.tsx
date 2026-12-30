import { requireRole } from "@/lib/authz";
import { Icon } from "@/components/icons";
import { notFound } from "next/navigation";
import Link from "next/link";
import { db } from "@/lib/db";
import { TaskForm } from "../task-form";

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("ADMIN");
  const t = await db.task.findUnique({ where: { id: (await params).id } });
  if (!t) notFound();
  const clients = await db.client.findMany({ where: { OR: [{ isActive: true }, { id: t.clientId ?? "" }] }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  return (
    <div className="max-w-md">
      <Link href="/manage/tasks" className="mb-3 inline-flex items-center gap-1 text-sm text-brand-700 hover:underline"><Icon name="back" className="h-4 w-4" />All tasks</Link>
      <div className="card p-5">
        <TaskForm task={{ ...t, defaultHourlyRate: t.defaultHourlyRate ? Number(t.defaultHourlyRate) : null }} clients={clients} />
      </div>
    </div>
  );
}
