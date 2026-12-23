import "server-only";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { resolveBillableRate } from "@/lib/rates";

type Tx = Prisma.TransactionClient;
export const UNLISTED = "Project not listed";

/** The holding project for time whose project isn't set up yet. Made the first time it is needed. */
export async function unlistedProject(tx: Tx): Promise<{ projectId: string; taskId: string }> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(724002)`;
  const s = await tx.companySettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
  const task = await tx.task.upsert({ where: { name: UNLISTED }, update: {}, create: { name: UNLISTED, defaultIsBillable: false } });
  let project = s.unlistedProjectId ? await tx.project.findUnique({ where: { id: s.unlistedProjectId } }) : null;
  if (!project) {
    const client = (await tx.client.findFirst({ where: { name: { equals: s.companyName, mode: "insensitive" } } })) ?? (await tx.client.create({ data: { name: s.companyName } }));
    project = await tx.project.create({ data: { clientId: client.id, name: UNLISTED, isBillable: false, billBy: "NONE", notes: "Holds time until its project is set up. Time moves out on its own." } });
    await tx.companySettings.update({ where: { id: 1 }, data: { unlistedProjectId: project.id } });
  }
  await tx.projectTask.upsert({ where: { projectId_taskId: { projectId: project.id, taskId: task.id } }, update: { isActive: true }, create: { projectId: project.id, taskId: task.id, isBillable: false } });
  return { projectId: project.id, taskId: task.id };
}

/** Finds a waiting proposal with this name, or makes one, so a team logging to the same new project asks only once. */
export async function findOrPropose(tx: Tx, userId: string, name: string, clientName: string | null) {
  const same = { name: { equals: name, mode: "insensitive" as const }, clientName: clientName ? { equals: clientName, mode: "insensitive" as const } : null };
  return (await tx.projectProposal.findFirst({ where: { status: "PENDING", ...same } }))
    ?? tx.projectProposal.create({ data: { name, clientName, requestedById: userId } });
}

/** Proposals with time on them. One whose time was all deleted no longer needs an answer. */
export const waitingProposals = { status: "PENDING", timeEntries: { some: {} } } satisfies Prisma.ProjectProposalWhereInput;

export async function pendingProposals() {
  const rows = await db.projectProposal.findMany({
    where: waitingProposals, orderBy: { createdAt: "asc" },
    include: { requestedBy: true, timeEntries: { select: { hours: true, notes: true, userId: true } } },
  });
  return rows.map((p) => ({
    id: p.id, name: p.name, clientName: p.clientName, requestedBy: `${p.requestedBy.firstName} ${p.requestedBy.lastName}`,
    people: new Set(p.timeEntries.map((e) => e.userId)).size,
    entries: p.timeEntries.length, hours: p.timeEntries.reduce((s, e) => s + Number(e.hours), 0),
    notes: [...new Set(p.timeEntries.map((e) => e.notes).filter(Boolean))].slice(0, 3) as string[],
  }));
}

/** Moves a proposal's time to a real project, adds its people to that project and prices the time. */
export async function moveProposalTime(tx: Tx, proposalId: string, projectId: string, taskId: string): Promise<number> {
  const proposal = await tx.projectProposal.findUnique({ where: { id: proposalId }, include: { timeEntries: true } });
  if (!proposal || proposal.status !== "PENDING") throw new Error("That request has already been handled.");
  const project = await tx.project.findUniqueOrThrow({ where: { id: projectId } });
  const pt = await tx.projectTask.findUnique({ where: { projectId_taskId: { projectId, taskId } }, include: { task: true } });
  if (!pt?.isActive) throw new Error("Choose which of the project's tasks the time goes under.");
  for (const userId of new Set([proposal.requestedById, ...proposal.timeEntries.map((e) => e.userId)])) {
    const pu = await tx.projectUser.upsert({
      where: { projectId_userId: { projectId, userId } }, update: { isActive: true }, create: { projectId, userId }, include: { user: true },
    });
    const { isBillable, rate } = resolveBillableRate({
      billBy: project.billBy, projectIsBillable: project.isBillable, taskIsBillable: pt.isBillable, projectRate: project.hourlyRate,
      taskAssignmentRate: pt.hourlyRate, taskDefaultRate: pt.task.defaultHourlyRate, userAssignmentRate: pu.hourlyRate, userDefaultRate: pu.user.defaultHourlyRate,
    });
    await tx.timeEntry.updateMany({ where: { proposalId, userId }, data: { projectId, taskId, isBillable, billableRate: rate, proposalId: null } });
  }
  await tx.projectProposal.update({ where: { id: proposalId }, data: { status: "DONE", projectId } });
  return proposal.timeEntries.length;
}
