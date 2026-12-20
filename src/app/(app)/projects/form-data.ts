import "server-only";
import { db } from "@/lib/db";
import { toISODate } from "@/lib/time";
import type { ProjectFormData } from "./project-form";

const s = (v: unknown) => (v === null || v === undefined ? "" : String(Number(v)));

/** Builds the project form's initial values, for a new or an existing project. */
export async function loadProjectForm(projectId: string | null) {
  const [clients, tasks, users, project] = await Promise.all([
    db.client.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.task.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.user.findMany({ where: { isActive: true }, orderBy: { firstName: "asc" } }),
    projectId ? db.project.findUnique({ where: { id: projectId }, include: { tasks: true, users: true } }) : null,
  ]);
  if (projectId && !project) return null;

  const pt = new Map(project?.tasks.filter((t) => t.isActive).map((t) => [t.taskId, t]));
  const pu = new Map(project?.users.filter((u) => u.isActive).map((u) => [u.userId, u]));

  const data: ProjectFormData = {
    id: project?.id ?? null,
    clientId: project?.clientId ?? "",
    name: project?.name ?? "",
    code: project?.code ?? "",
    startsOn: project?.startsOn ? toISODate(project.startsOn) : "",
    endsOn: project?.endsOn ? toISODate(project.endsOn) : "",
    notes: project?.notes ?? "",
    type: project ? (project.isFixedFee ? "fixed" : project.isBillable ? "tm" : "nonbillable") : "tm",
    fee: s(project?.fee),
    billBy: project?.billBy ?? "PROJECT",
    hourlyRate: s(project?.hourlyRate),
    budgetBy: project?.budgetBy ?? "NONE",
    budget: s(project?.budget),
    budgetIsMonthly: project?.budgetIsMonthly ?? false,
    notifyWhenOverBudget: project?.notifyWhenOverBudget ?? false,
    overBudgetNotifyPercent: s(project?.overBudgetNotifyPercent ?? 80),
    showBudgetToAll: project?.showBudgetToAll ?? false,
    isActive: project?.isActive ?? true,
    tasks: tasks.map((t) => {
      const a = pt.get(t.id);
      return { id: t.id, name: t.name, on: project ? Boolean(a) : t.isDefault, billable: a ? a.isBillable : t.defaultIsBillable, rate: s(a?.hourlyRate), budget: s(a?.budget) };
    }),
    users: users.map((u) => {
      const a = pu.get(u.id);
      return { id: u.id, name: `${u.firstName} ${u.lastName}`, on: Boolean(a), pm: a?.isProjectManager ?? false, rate: s(a?.hourlyRate), budget: s(a?.budget), defaultRate: s(u.defaultHourlyRate) };
    }),
  };
  return { data, clients };
}
