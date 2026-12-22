"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireRole, canManageProject } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { type FormState, str, optStr, num, bool, oneOf, optDate, safeError } from "@/lib/form";
import { resolveBillableRate } from "@/lib/rates";

const BILL_BY = ["PROJECT", "TASKS", "PEOPLE", "NONE"] as const;
const BUDGET_BY = ["NONE", "PROJECT_HOURS", "PROJECT_FEES", "TASK_HOURS", "TASK_FEES", "PERSON_HOURS"] as const;

export async function saveProject(projectId: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  let id = projectId;
  try {
    // Admins create projects; project managers can edit the ones they manage.
    const user = projectId ? await requireRole("MANAGER") : await requireRole("ADMIN");
    if (projectId && !(await canManageProject(user, projectId))) throw new Error("You don't manage this project.");

    const type = oneOf(fd, "type", ["tm", "fixed", "nonbillable"] as const, "tm");
    const data = {
      clientId: str(fd, "clientId", 40),
      name: str(fd, "name", 200),
      code: optStr(fd, "code", 30),
      startsOn: optDate(fd, "startsOn"),
      endsOn: optDate(fd, "endsOn"),
      notes: optStr(fd, "notes", 5000),
      isBillable: type !== "nonbillable",
      isFixedFee: type === "fixed",
      fee: type === "fixed" ? num(fd, "fee", { min: 0 }) : null,
      billBy: type === "nonbillable" ? ("NONE" as const) : oneOf(fd, "billBy", BILL_BY, "PROJECT"),
      hourlyRate: num(fd, "hourlyRate", { min: 0, max: 100000 }),
      budgetBy: oneOf(fd, "budgetBy", BUDGET_BY, "NONE"),
      budget: num(fd, "budget", { min: 0 }),
      budgetIsMonthly: bool(fd, "budgetIsMonthly"),
      notifyWhenOverBudget: bool(fd, "notifyWhenOverBudget"),
      overBudgetNotifyPercent: num(fd, "overBudgetNotifyPercent", { min: 1, max: 1000 }) ?? 80,
      showBudgetToAll: bool(fd, "showBudgetToAll"),
      isActive: projectId ? bool(fd, "isActive") : true,
    };
    if (!data.name) return { error: "Project name is required." };
    if (!data.clientId || !(await db.client.findUnique({ where: { id: data.clientId } }))) return { error: "Choose a client." };
    if (data.startsOn && data.endsOn && data.endsOn < data.startsOn) return { error: "End date is before the start date." };
    if (data.isFixedFee && data.fee === null) return { error: "Enter the fixed fee." };

    const allTasks = await db.task.findMany({ select: { id: true } });
    const allUsers = await db.user.findMany({ select: { id: true } });
    const taskRows = allTasks.filter((t) => bool(fd, `task.${t.id}.on`)).map((t) => ({
      taskId: t.id, isBillable: bool(fd, `task.${t.id}.billable`),
      hourlyRate: num(fd, `task.${t.id}.rate`, { min: 0 }), budget: num(fd, `task.${t.id}.budget`, { min: 0 }),
    }));
    const userRows = allUsers.filter((u) => bool(fd, `user.${u.id}.on`)).map((u) => ({
      userId: u.id, isProjectManager: bool(fd, `user.${u.id}.pm`),
      hourlyRate: num(fd, `user.${u.id}.rate`, { min: 0 }), budget: num(fd, `user.${u.id}.budget`, { min: 0 }),
    }));
    if (taskRows.length === 0) return { error: "Add at least one task." };

    const before = projectId ? await db.project.findUnique({ where: { id: projectId }, include: { tasks: true, users: true } }) : null;

    await db.$transaction(async (tx) => {
      const project = projectId
        ? await tx.project.update({ where: { id: projectId }, data })
        : await tx.project.create({ data });
      id = project.id;

      // Tasks: upsert ticked ones; untick = deactivate if time exists, else remove.
      for (const t of taskRows) {
        await tx.projectTask.upsert({
          where: { projectId_taskId: { projectId: project.id, taskId: t.taskId } },
          update: { ...t, isActive: true }, create: { ...t, projectId: project.id },
        });
      }
      const keptTasks = taskRows.map((t) => t.taskId);
      for (const pt of await tx.projectTask.findMany({ where: { projectId: project.id, taskId: { notIn: keptTasks } } })) {
        const used = await tx.timeEntry.count({ where: { projectId: project.id, taskId: pt.taskId } });
        if (used) await tx.projectTask.update({ where: { id: pt.id }, data: { isActive: false } });
        else await tx.projectTask.delete({ where: { id: pt.id } });
      }

      for (const u of userRows) {
        await tx.projectUser.upsert({
          where: { projectId_userId: { projectId: project.id, userId: u.userId } },
          update: { ...u, isActive: true }, create: { ...u, projectId: project.id },
        });
      }
      const keptUsers = userRows.map((u) => u.userId);
      for (const pu of await tx.projectUser.findMany({ where: { projectId: project.id, userId: { notIn: keptUsers } } })) {
        const used = await tx.timeEntry.count({ where: { projectId: project.id, userId: pu.userId } });
        if (used) await tx.projectUser.update({ where: { id: pu.id }, data: { isActive: false, isProjectManager: false } });
        else await tx.projectUser.delete({ where: { id: pu.id } });
      }
    });

    if (bool(fd, "applyRates")) await reapplyRates(id!);

    const after = await db.project.findUnique({ where: { id: id! }, include: { tasks: true, users: true } });
    await audit(user.id, projectId ? "update" : "create", "Project", id, before, after);
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/projects");
  redirect(`/projects/${id}`);
}

/** Re-prices uninvoiced time on a project after its rates change. */
async function reapplyRates(projectId: string) {
  const project = await db.project.findUniqueOrThrow({ where: { id: projectId }, include: { tasks: { include: { task: true } }, users: { include: { user: true } } } });
  const entries = await db.timeEntry.findMany({ where: { projectId, invoiceId: null, holidayId: null } });
  for (const e of entries) {
    const pt = project.tasks.find((t) => t.taskId === e.taskId);
    const pu = project.users.find((u) => u.userId === e.userId);
    const { isBillable, rate } = resolveBillableRate({
      billBy: project.billBy, projectIsBillable: project.isBillable, taskIsBillable: pt?.isBillable ?? false,
      projectRate: project.hourlyRate, taskAssignmentRate: pt?.hourlyRate, taskDefaultRate: pt?.task.defaultHourlyRate,
      userAssignmentRate: pu?.hourlyRate, userDefaultRate: pu?.user.defaultHourlyRate,
    });
    await db.timeEntry.update({ where: { id: e.id }, data: { isBillable, billableRate: rate } });
  }
}
