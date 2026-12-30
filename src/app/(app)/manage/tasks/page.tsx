import { requireRole } from "@/lib/authz";
import Link from "next/link";
import { db } from "@/lib/db";
import { Badge, money } from "@/components/ui";
import { TaskForm } from "./task-form";

export const metadata = { title: "Tasks" };

export default async function TasksPage() {
  await requireRole("ADMIN");
  const clients = await db.client.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const tasks = await db.task.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }], include: { client: { select: { name: true } }, _count: { select: { projects: { where: { isActive: true } } } } } });
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="table-head text-left text-slate-500">
            <tr><th className="px-4 py-2.5">Task</th><th className="px-4 py-2.5">Billable by default</th><th className="px-4 py-2.5">Default rate</th><th className="px-4 py-2.5">Projects</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {tasks.map((t) => (
              <tr key={t.id} className={t.isActive ? "" : "text-slate-400"}>
                <td className="px-4 py-2.5">
                  <Link href={`/manage/tasks/${t.id}`} className="font-semibold text-brand-700 hover:underline">{t.name}</Link>{" "}
                  {t.isDefault && <Badge tone="brand">Added to new projects</Badge>} {t.client && <Badge>{t.client.name} only</Badge>} {!t.isActive && <Badge>Archived</Badge>}
                </td>
                <td className="px-4 py-2.5">{t.defaultIsBillable ? "Yes" : "No"}</td>
                <td className="px-4 py-2.5">{t.defaultHourlyRate ? money(Number(t.defaultHourlyRate)) : "–"}</td>
                <td className="px-4 py-2.5">{t._count.projects}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card h-fit p-5">
        <h2 className="mb-3 font-bold">New task</h2>
        <TaskForm task={null} clients={clients} />
      </div>
    </div>
  );
}
