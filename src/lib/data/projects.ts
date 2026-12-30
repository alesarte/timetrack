import "server-only";
import { db } from "@/lib/db";
import { UNLISTED } from "@/lib/data/proposals";

const WHO = { id: true, name: true, department: true, parent: { select: { id: true, name: true } } } as const;
const OPEN = { isActive: true, OR: [{ parentId: null }, { parent: { isActive: true } }] };

/** Where a project sits: its client, then the department or group inside it. */
export function place(p: { groupName: string | null; client: { id: string; name: string; department: string | null; parent: { id: string; name: string } | null } }) {
  const top = p.client.parent ?? p.client;
  return { clientId: top.id, clientName: top.name, groupName: p.client.parent ? p.client.department ?? p.client.name : p.groupName };
}

/** Active projects the user is assigned to, with their active tasks, for the time entry picker. */
export async function trackableProjects(userId: string) {
  const assignments = await db.projectUser.findMany({
    where: { userId, isActive: true, project: { isActive: true, client: OPEN } },
    include: {
      project: {
        include: {
          client: { select: WHO },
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
      starred: a.isStarred,
      isBillable: a.project.isBillable,
      ...place(a.project),
      tasks: a.project.tasks.map((t) => ({ id: t.task.id, name: t.task.name, isBillable: t.isBillable })),
    }))
    .sort((a, b) => a.clientName.localeCompare(b.clientName) || a.name.localeCompare(b.name));
}

export type TrackableProject = Awaited<ReturnType<typeof trackableProjects>>[number];

export type Recent = { projectId: string; taskId: string };

/** The project and task pairs someone used lately, newest first, for one-click picking. */
export async function recentPicks(userId: string, projects: TrackableProject[]): Promise<Recent[]> {
  const rows = await db.timeEntry.groupBy({
    by: ["projectId", "taskId"], where: { userId, draftFrom: null, holidayId: null, proposalId: null, spentDate: { gte: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000) } },
    _max: { spentDate: true, createdAt: true }, orderBy: [{ _max: { spentDate: "desc" } }, { _max: { createdAt: "desc" } }], take: 40,
  });
  // Time entered ahead counts as today, so it doesn't sit above what was just tracked.
  const at = (r: (typeof rows)[number]) => Math.min(r._max.spentDate?.getTime() ?? 0, Date.now()), made = (r: (typeof rows)[number]) => r._max.createdAt?.getTime() ?? 0;
  const day = (r: (typeof rows)[number]) => Math.floor(at(r) / 86_400_000);
  rows.sort((a, b) => day(b) - day(a) || made(b) - made(a));
  return rows.filter((r) => projects.some((p) => p.id === r.projectId && p.tasks.some((t) => t.id === r.taskId))).slice(0, 10).map((r) => ({ projectId: r.projectId, taskId: r.taskId }));
}

/** Every active project with its tasks, for administrators choosing where time should go. */
export async function allProjects(): Promise<TrackableProject[]> {
  const rows = await db.project.findMany({
    where: { isActive: true, client: OPEN, name: { not: UNLISTED } }, orderBy: [{ client: { name: "asc" } }, { name: "asc" }],
    include: { client: { select: WHO }, tasks: { where: { isActive: true, task: { isActive: true } }, include: { task: true }, orderBy: { task: { name: "asc" } } } },
  });
  return rows.map((p) => ({ id: p.id, name: p.name, code: p.code, starred: false, isBillable: p.isBillable, ...place(p), tasks: p.tasks.map((t) => ({ id: t.taskId, name: t.task.name, isBillable: t.isBillable })) }));
}
