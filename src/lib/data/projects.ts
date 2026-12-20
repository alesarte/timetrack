import "server-only";
import { db } from "@/lib/db";

/** Active projects the user is assigned to, with their active tasks, for the time entry picker. */
export async function trackableProjects(userId: string) {
  const assignments = await db.projectUser.findMany({
    where: { userId, isActive: true, project: { isActive: true, client: { isActive: true } } },
    include: {
      project: {
        include: {
          client: { select: { id: true, name: true } },
          tasks: { where: { isActive: true, task: { isActive: true } }, include: { task: true }, orderBy: { task: { name: "asc" } } },
        },
      },
    },
  });
  return assignments
    .map((a) => ({
      id: a.project.id,
      name: a.project.name,
      code: a.project.code,
      clientName: a.project.client.name,
      tasks: a.project.tasks.map((t) => ({ id: t.task.id, name: t.task.name, isBillable: t.isBillable })),
    }))
    .sort((a, b) => a.clientName.localeCompare(b.clientName) || a.name.localeCompare(b.name));
}

export type TrackableProject = Awaited<ReturnType<typeof trackableProjects>>[number];
