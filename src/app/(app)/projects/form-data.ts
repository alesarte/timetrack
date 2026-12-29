import "server-only";
import { db } from "@/lib/db";
import { toISODate } from "@/lib/time";
import { UNLISTED, pendingProposals } from "@/lib/data/proposals";
import { mostSimilar } from "@/lib/similar";
import { clientOptions, standardTasks } from "@/lib/data/clients";
import type { ProjectFormData, ProposalInfo } from "./project-form";

const s = (v: unknown) => (v === null || v === undefined ? "" : String(Number(v)));

/** Builds the project form's initial values, for a new or an existing project. */
export async function loadProjectForm(projectId: string | null) {
  const [clients, tasks, users, project, grouped, standard] = await Promise.all([
    clientOptions(),
    db.task.findMany({ where: { isActive: true, name: { not: UNLISTED } }, orderBy: { name: "asc" } }),
    db.user.findMany({ where: { isActive: true }, orderBy: { firstName: "asc" } }),
    projectId ? db.project.findUnique({ where: { id: projectId }, include: { tasks: true, users: true, stages: { orderBy: { sortOrder: "asc" } } } }) : null,
    db.project.findMany({ where: { groupName: { not: null } }, distinct: ["groupName"], select: { groupName: true }, orderBy: { groupName: "asc" } }),
    standardTasks(),
  ]);
  if (projectId && !project) return null;

  const pt = new Map(project?.tasks.filter((t) => t.isActive).map((t) => [t.taskId, t]));
  const pu = new Map(project?.users.filter((u) => u.isActive).map((u) => [u.userId, u]));

  const data: ProjectFormData = {
    id: project?.id ?? null,
    clientId: project?.clientId ?? "",
    name: project?.name ?? "",
    code: project?.code ?? "",
    groupName: project?.groupName ?? "",
    isGeneral: project?.isGeneral ?? false,
    costShare: s(project?.costShare),
    startsOn: project?.startsOn ? toISODate(project.startsOn) : "",
    endsOn: project?.endsOn ? toISODate(project.endsOn) : "",
    notes: project?.notes ?? "",
    type: project ? (project.isFixedFee ? "fixed" : project.isBillable ? "tm" : "nonbillable") : "tm",
    stages: project?.stages.length ? project.stages.map((x) => ({ id: x.id, name: x.name, value: s(x.value), percent: s(x.percentComplete) }))
      : project?.fee ? [{ id: null, name: "Fixed fee", value: s(project.fee), percent: "0" }] : [],
    billBy: project?.billBy ?? "PROJECT",
    hourlyRate: s(project?.hourlyRate),
    budgetBy: project?.budgetBy ?? "NONE",
    budget: s(project?.budget),
    budgetIsMonthly: project?.budgetIsMonthly ?? false,
    notifyWhenOverBudget: project?.notifyWhenOverBudget ?? false,
    overBudgetNotifyPercent: s(project?.overBudgetNotifyPercent ?? 80),
    showBudgetToAll: project?.showBudgetToAll ?? false,
    tasks: tasks.map((t) => {
      const a = pt.get(t.id);
      return { id: t.id, name: t.name, clientId: t.clientId, on: project ? Boolean(a) : t.isDefault, billable: a ? a.isBillable : t.defaultIsBillable, rate: s(a?.hourlyRate), budget: s(a?.budget) };
    }),
    users: users.map((u) => {
      const a = pu.get(u.id);
      return { id: u.id, name: `${u.firstName} ${u.lastName}`, on: Boolean(a), pm: a?.isProjectManager ?? false, rate: s(a?.hourlyRate), budget: s(a?.budget), defaultRate: s(u.defaultHourlyRate) };
    }),
  };
  // An archived client still shows on its own projects.
  if (project && !clients.some((c) => c.id === project.clientId)) clients.push(await db.client.findUniqueOrThrow({ where: { id: project.clientId }, select: { id: true, name: true, parentId: true, department: true } }));
  return { data, clients: clients.map((c) => ({ ...c, tasks: standard[c.id] ?? null })), groups: grouped.map((g) => g.groupName!) };
}

/** A new project form filled in from a waiting request, with the closest existing project's settings. */
export async function loadProposalForm(proposalId: string, fmt: (h: number) => string) {
  const proposal = (await pendingProposals()).find((x) => x.id === proposalId);
  if (!proposal) return null;
  const settings = await db.companySettings.findUnique({ where: { id: 1 } });
  const special = [settings?.unlistedProjectId, settings?.holidayProjectId].filter((x): x is string => Boolean(x));
  const all = await db.project.findMany({ where: { id: { notIn: special }, client: { isActive: true }, isActive: true }, include: { client: true } });
  const match = mostSimilar(proposal.name, proposal.clientName, all.map((x) => ({ id: x.id, name: x.name, clientId: x.clientId, clientName: x.client.name, groupName: x.groupName, createdAt: x.createdAt.getTime() })));
  const f = (await loadProjectForm(match?.project.id ?? null))!;
  const wanted = proposal.clientName?.trim().toLowerCase();
  const exact = f.clients.find((c) => c.name.toLowerCase() === wanted);
  const people = new Set((await db.timeEntry.findMany({ where: { proposalId }, distinct: ["userId"], select: { userId: true } })).map((x) => x.userId));
  const d = f.data;
  const data: ProjectFormData = {
    ...d, id: null, name: proposal.name, code: "", startsOn: "", endsOn: "", notes: "", budget: "", stages: [], isGeneral: false, costShare: "",
    clientId: exact?.id ?? (match?.sameClient ? match.project.clientId : ""),
    // A fixed fee is agreed job by job, so don't guess one.
    type: d.type === "fixed" ? "tm" : d.type, budgetBy: "NONE",
    tasks: d.tasks.map((t) => ({ ...t, budget: "" })),
    users: d.users.map((u) => ({ ...u, budget: "", on: u.on || people.has(u.id) })),
  };
  const info: ProposalInfo = { id: proposal.id, entries: proposal.entries, hours: `${fmt(proposal.hours)} hours`, requestedBy: proposal.requestedBy, notes: proposal.notes, similar: match?.project.name ?? null };
  return { data, clients: f.clients, groups: f.groups, info };
}
