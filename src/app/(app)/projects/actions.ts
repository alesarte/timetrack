"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireRole, requireUser, canManageProject } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { type FormState, str, optStr, num, bool, oneOf, optDate, safeError } from "@/lib/form";
import { resolveBillableRate } from "@/lib/rates";
import { moveProposalTime } from "@/lib/data/proposals";
import { splitCode } from "@/lib/similar";

const BILL_BY = ["PROJECT", "TASKS", "PEOPLE", "NONE"] as const;
const BUDGET_BY = ["NONE", "PROJECT_HOURS", "PROJECT_FEES", "TASK_HOURS", "TASK_FEES", "PERSON_HOURS"] as const;

const money = z.string().transform((v) => Number(v.replace(/[$,\s]/g, "") || "0"));
const stagesSchema = z.array(z.object({
  id: z.string().max(40).nullable(),
  name: z.string().trim().min(1, "Every stage needs a name.").max(200),
  value: money.pipe(z.number("Stage values must be numbers.").min(0).max(1e9)),
  percent: money.pipe(z.number("Percent complete must be a number.").min(0, "Percent complete must be between 0 and 100.").max(100, "Percent complete must be between 0 and 100.")),
})).min(1).max(50);

export async function saveProject(projectId: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  let id = projectId;
  try {
    // Admins create projects; project managers can edit the ones they manage.
    const user = projectId ? await requireUser() : await requireRole("ADMIN");
    if (projectId && !(await canManageProject(user, projectId))) throw new Error("You don't manage this project.");

    const type = oneOf(fd, "type", ["tm", "fixed", "nonbillable"] as const, "tm");
    const parsed = type === "fixed" ? stagesSchema.safeParse(JSON.parse(str(fd, "stages", 20_000) || "[]")) : null;
    if (parsed && !parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the stages." };
    const stages = parsed?.data ?? [];
    const proposalId = projectId ? null : optStr(fd, "proposalId", 40);
    const proposalTaskId = str(fd, "proposalTaskId", 40);

    const data = {
      clientId: str(fd, "clientId", 40),
      name: str(fd, "name", 200),
      code: optStr(fd, "code", 30),
      groupName: optStr(fd, "groupName", 100),
      isGeneral: bool(fd, "isGeneral"),
      costShare: bool(fd, "isGeneral") ? null : num(fd, "costShare", { min: 0, max: 1e9 }) || null,
      keepSettings: true,
      startsOn: optDate(fd, "startsOn"),
      endsOn: optDate(fd, "endsOn"),
      ...(fd.has("notes") ? { notes: optStr(fd, "notes", 5000) } : {}),
      isBillable: type !== "nonbillable",
      isFixedFee: type === "fixed",
      fee: type === "fixed" ? Math.round(stages.reduce((sum, x) => sum + x.value, 0) * 100) / 100 : null,
      billBy: type === "nonbillable" ? ("NONE" as const) : oneOf(fd, "billBy", BILL_BY, "PROJECT"),
      hourlyRate: num(fd, "hourlyRate", { min: 0, max: 100000 }),
      budgetBy: oneOf(fd, "budgetBy", BUDGET_BY, "NONE"),
      budget: num(fd, "budget", { min: 0 }),
      budgetIsMonthly: bool(fd, "budgetIsMonthly"),
      notifyWhenOverBudget: bool(fd, "notifyWhenOverBudget"),
      overBudgetNotifyPercent: num(fd, "overBudgetNotifyPercent", { min: 1, max: 1000 }) ?? 80,
      showBudgetToAll: bool(fd, "showBudgetToAll"),
    };
    if (!data.name) return { error: "Project name is required." };
    if (!data.clientId || !(await db.client.findUnique({ where: { id: data.clientId } }))) return { error: "Choose a client." };
    if (data.startsOn && data.endsOn && data.endsOn < data.startsOn) return { error: "End date is before the start date." };
    if (data.isFixedFee && !data.fee) return { error: "Enter the fixed fee." };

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
    if (user.role !== "ADMIN" && !userRows.some((u) => u.userId === user.id && u.isProjectManager)) return { error: "Keep yourself as a project manager, or ask an administrator to make this change." };
    if (taskRows.length === 0) return { error: "Add at least one task." };

    const before = projectId ? await db.project.findUnique({ where: { id: projectId }, include: { tasks: true, users: true } }) : null;

    await db.$transaction(async (tx) => {
      const project = projectId
        ? await tx.project.update({ where: { id: projectId }, data })
        : await tx.project.create({ data });
      id = project.id;

      // Stages: ones already billed can't be removed, so their invoices keep their place.
      if (data.isFixedFee) {
        const keep = stages.map((x) => x.id).filter((x): x is string => Boolean(x));
        const gone = await tx.projectStage.findMany({ where: { projectId: project.id, id: { notIn: keep } }, include: { _count: { select: { invoiceLines: true } } } });
        const billed = gone.find((x) => x._count.invoiceLines > 0);
        if (billed) throw new Error(`“${billed.name}” has been invoiced, so it can't be removed.`);
        await tx.projectStage.deleteMany({ where: { id: { in: gone.map((x) => x.id) } } });
        for (const [i, x] of stages.entries()) {
          const row = { name: x.name, value: x.value, percentComplete: x.percent, sortOrder: i };
          if (x.id) await tx.projectStage.updateMany({ where: { id: x.id, projectId: project.id }, data: row });
          else await tx.projectStage.create({ data: { ...row, projectId: project.id } });
        }
      }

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
      if (proposalId) await moveProposalTime(tx, proposalId, project.id, proposalTaskId);
    });

    if (bool(fd, "applyRates")) await reapplyRates(id!);

    const after = await db.project.findUnique({ where: { id: id! }, include: { tasks: true, users: true } });
    await audit(user.id, projectId ? "update" : "create", "Project", id, before, after);
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/", "layout");
  redirect(`/projects/${id}`);
}

/** Hides a finished project and its history from everyone but administrators, or brings it back. */
export async function setArchived(projectId: string, archived: boolean): Promise<{ error?: string }> {
  try {
    const user = await requireRole("ADMIN");
    const p = await db.project.findUniqueOrThrow({ where: { id: z.string().max(40).parse(projectId) } });
    if (archived) {
      const s = await db.companySettings.findUnique({ where: { id: 1 } });
      if (p.id === s?.unlistedProjectId || p.id === s?.holidayProjectId) throw new Error("Timetrack uses this project itself, so it can't be archived.");
      if (await db.timeEntry.count({ where: { projectId: p.id, timerStartedAt: { not: null } } })) throw new Error("Someone has a timer running on this project. Stop it first.");
    }
    await db.project.update({ where: { id: p.id }, data: { isActive: !archived, keepSettings: true } });
    await audit(user.id, archived ? "archive" : "restore", "Project", p.id, { isActive: p.isActive }, { isActive: !archived });
  } catch (e) {
    return { error: safeError(e)?.error };
  }
  revalidatePath("/", "layout");
  return {};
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

/** Moves a request's time to a project that already exists. */
export async function useExistingProject(proposalId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  let projectId: string;
  try {
    const user = await requireRole("ADMIN");
    const [p, taskId] = str(fd, "target", 90).split(":");
    if (!p || !taskId) return { error: "Choose a project and a task." };
    projectId = p;
    const moved = await db.$transaction((tx) => moveProposalTime(tx, proposalId, projectId, taskId));
    await audit(user.id, "move_time", "Project", projectId, null, { proposalId, taskId, moved });
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Says which stage earlier invoice lines belong to, for invoices made before the fee was split up. */
export async function matchInvoiceLines(projectId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    const stages = new Set((await db.projectStage.findMany({ where: { projectId }, select: { id: true } })).map((x) => x.id));
    const lines = await db.invoiceLineItem.findMany({ where: { projectId, kind: "SERVICE", stageId: null }, select: { id: true } });
    const chosen: Record<string, string> = {};
    for (const l of lines) {
      const stage = str(fd, `line.${l.id}`, 40);
      if (stage && stages.has(stage)) chosen[l.id] = stage;
    }
    if (Object.keys(chosen).length === 0) return { error: "Choose a stage for at least one line." };
    await db.$transaction(Object.entries(chosen).map(([id, stageId]) => db.invoiceLineItem.update({ where: { id }, data: { stageId } })));
    await audit(user.id, "match_lines", "Project", projectId, null, chosen);
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Turns tasks that are really small projects into projects of their own, in a client or one of its departments.
 * Their time moves to the tasks chosen for each person. Invoices and their lines are never changed.
 */
export async function splitTasks(projectId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    const source = await db.project.findUniqueOrThrow({ where: { id: projectId }, include: { client: true, tasks: { include: { task: true } }, users: { where: { isActive: true } } } });
    const family = source.client.parentId ?? source.clientId, home = await db.client.findUnique({ where: { id: str(fd, "clientId", 40) } });
    if (!home || (home.id !== family && home.parentId !== family)) return { error: "Choose where the new projects go." };
    if (home.currency !== source.client.currency) return { error: `${home.name} is billed in ${home.currency}, and this project is billed in ${source.client.currency}.` };
    const active = await db.task.findMany({ where: { isActive: true } });
    const usual = active.filter((t) => bool(fd, `use.${t.id}`));
    if (!usual.length) return { error: "Choose at least one task for the new projects." };
    const chosen = source.tasks.filter((t) => bool(fd, `split.${t.taskId}`));
    if (!chosen.length) return { error: "Tick at least one task to turn into a project." };
    const clash = chosen.find((t) => usual.some((u) => u.id === t.taskId));
    if (clash) return { error: `“${clash.task.name}” is a task the new projects will use, so it can't become a project too.` };
    const invoiced = bool(fd, "invoiced"), tidy = bool(fd, "tidy"), general = bool(fd, "general");
    if (await db.timeEntry.count({ where: { projectId, timerStartedAt: { not: null } } })) return { error: "Someone has a timer running on this project. Stop it first." };

    // Whose time goes to which task.
    const which = { projectId, ...(invoiced ? {} : { invoiceId: null }) };
    const people = await db.timeEntry.groupBy({ by: ["userId"], where: which });
    const taskFor = new Map<string, string>();
    for (const { userId } of people) {
      const t = str(fd, `person.${userId}`, 40);
      taskFor.set(userId, usual.some((u) => u.id === t) ? t : usual[0].id);
    }
    // A project billed by task needs a rate for each one, or new time would be worth nothing.
    const byTask = source.isBillable && source.billBy === "TASKS", rate = (t: (typeof usual)[number]) => source.tasks.find((x) => x.taskId === t.id)?.hourlyRate ?? t.defaultHourlyRate;
    const bare = byTask ? usual.find((t) => t.defaultIsBillable && rate(t) === null) : null;
    if (bare) return { error: `This project is billed by task, and “${bare.name}” has no hourly rate. Give the task a default rate under Tasks, or bill this project by person or by project rate first.` };
    const tasks = usual.map((t) => ({ taskId: t.id, isBillable: source.tasks.find((x) => x.taskId === t.id)?.isBillable ?? t.defaultIsBillable, hourlyRate: byTask ? rate(t) : null }));

    const made: { task: string; project: string; moved: number }[] = [];
    await db.$transaction(async (tx) => {
      // Lets time on sent invoices change project and task for this transaction. The database still freezes the rest.
      if (invoiced) await tx.$executeRaw`SELECT set_config('timetrack.regroup', 'on', true)`;
      const move = async (from: string, to: string) => {
        let n = 0;
        for (const [userId, taskId] of taskFor) n += (await tx.timeEntry.updateMany({ where: { ...which, taskId: from, userId }, data: { projectId: to, taskId } })).count;
        return n;
      };
      for (const t of chosen) {
        const guess = splitCode(t.task.name);
        const project = await tx.project.create({
          data: {
            clientId: home.id, name: str(fd, `name.${t.taskId}`, 200) || guess.name, code: optStr(fd, `code.${t.taskId}`, 30), groupName: home.id === source.clientId ? source.groupName : null,
            isBillable: source.isBillable, billBy: source.billBy, hourlyRate: source.hourlyRate, keepSettings: true, costShare: num(fd, `value.${t.taskId}`, { min: 0, max: 1e9 }) || null,
            tasks: { create: tasks },
            users: { create: source.users.map((u) => ({ userId: u.userId, isProjectManager: u.isProjectManager, hourlyRate: u.hourlyRate })) },
          },
        });
        made.push({ task: t.task.name, project: project.id, moved: await move(t.taskId, project.id) });
      }
      const gone = chosen.map((t) => t.taskId);
      if (tidy) {
        // What's left becomes one project with the same tasks as the rest.
        for (const t of source.tasks.filter((x) => !gone.includes(x.taskId) && !usual.some((u) => u.id === x.taskId))) { await move(t.taskId, projectId); gone.push(t.taskId); }
        for (const t of tasks) await tx.projectTask.upsert({ where: { projectId_taskId: { projectId, taskId: t.taskId } }, update: { isActive: true }, create: { ...t, projectId } });
      }
      await tx.projectTask.updateMany({ where: { projectId, taskId: { in: gone } }, data: { isActive: false } });
      // A task nobody else uses is only clutter in the lists.
      for (const taskId of gone) if (!(await tx.projectTask.count({ where: { taskId, isActive: true } }))) await tx.task.update({ where: { id: taskId }, data: { isActive: false } });
      await tx.project.update({ where: { id: projectId }, data: { keepSettings: true, clientId: home.id, ...(general ? { isGeneral: true, costShare: null } : {}) } });
    }, { timeout: 120_000 });
    await audit(user.id, "split_tasks", "Project", projectId, { clientId: source.clientId }, { clientId: home.id, tasks: usual.map((t) => t.name), people: Object.fromEntries(taskFor), invoiced, tidy, general, made });
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/", "layout");
  redirect("/projects");
}
