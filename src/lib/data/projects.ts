import "server-only";
import { db } from "@/lib/db";
import { UNLISTED } from "@/lib/data/proposals";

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
      groupName: a.project.groupName,
      clientId: a.project.client.id,
      clientName: a.project.client.name,
      tasks: a.project.tasks.map((t) => ({ id: t.task.id, name: t.task.name, isBillable: t.isBillable })),
    }))
    .sort((a, b) => a.clientName.localeCompare(b.clientName) || a.name.localeCompare(b.name));
}

export type TrackableProject = Awaited<ReturnType<typeof trackableProjects>>[number];

export type Recent = { projectId: string; taskId: string };

/** The project and task pairs someone used lately, newest first, for one-click picking. */
export async function recentPicks(userId: string, projects: TrackableProject[]): Promise<Recent[]> {
  const rows = await db.timeEntry.groupBy({
    by: ["projectId", "taskId"], where: { userId, holidayId: null, proposalId: null, spentDate: { gte: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000) } },
    _max: { spentDate: true, createdAt: true }, orderBy: { _max: { spentDate: "desc" } }, take: 40,
  });
  return rows.filter((r) => projects.some((p) => p.id === r.projectId && p.tasks.some((t) => t.id === r.taskId))).slice(0, 6).map((r) => ({ projectId: r.projectId, taskId: r.taskId }));
}

/** Every active project with its tasks, for administrators choosing where time should go. */
export async function allProjects(): Promise<TrackableProject[]> {
  const rows = await db.project.findMany({
    where: { isActive: true, client: { isActive: true }, name: { not: UNLISTED } }, orderBy: [{ client: { name: "asc" } }, { name: "asc" }],
    include: { client: true, tasks: { where: { isActive: true, task: { isActive: true } }, include: { task: true }, orderBy: { task: { name: "asc" } } } },
  });
  return rows.map((p) => ({ id: p.id, name: p.name, code: p.code, groupName: p.groupName, clientId: p.clientId, clientName: p.client.name, tasks: p.tasks.map((t) => ({ id: t.taskId, name: t.task.name, isBillable: t.isBillable })) }));
}
