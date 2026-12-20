import { notFound } from "next/navigation";
import Link from "next/link";
import { db } from "@/lib/db";
import { TaskForm } from "../task-form";

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await db.task.findUnique({ where: { id: (await params).id } });
  if (!t) notFound();
  return (
    <div className="max-w-md">
      <Link href="/manage/tasks" className="mb-3 inline-block text-sm text-brand-700 hover:underline">← All tasks</Link>
      <div className="card p-5">
        <TaskForm task={{ ...t, defaultHourlyRate: t.defaultHourlyRate ? Number(t.defaultHourlyRate) : null }} />
      </div>
    </div>
  );
}
