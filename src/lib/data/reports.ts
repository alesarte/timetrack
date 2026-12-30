import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { underClient } from "@/lib/data/clients";
import { getSettings } from "@/lib/data/settings";
import { roundedHours } from "@/lib/data/stats";
import { feeStatus } from "@/lib/data/fees";
import { managedProjectIds } from "@/lib/authz";
import { parseISODate, toISODate } from "@/lib/time";
import type { Role } from "@/generated/prisma/enums";

export type GroupBy = "client" | "project" | "task" | "person";
export const GROUPS: [GroupBy, string][] = [["client", "Clients"], ["project", "Projects"], ["task", "Tasks"], ["person", "Team"]];

export type ReportFilters = {
  from: string | null; to: string | null;
  clientId?: string; projectId?: string; taskId?: string; userId?: string;
  billable?: "yes" | "no"; approvedOnly?: boolean; reimbursableOnly?: boolean;
  /** Holidays after this date are left out, because they are filled in before they happen. */
  holidaysUntil?: string;
};

export type ReportRow = { key: string; label: string; sub: string | null; hours: number; billableHours: number; billableAmount: number; uninvoicedAmount: number };

const id = (v?: string) => (v && /^[a-z0-9]{1,40}$/i.test(v) ? v : undefined);

/** Reads report filters from the URL. Unknown values are dropped. */
export function parseFilters(sp: Record<string, string | undefined>, range: { from: string | null; to: string | null }): ReportFilters {
  return {
    ...range,
    clientId: id(sp.client), projectId: id(sp.project), taskId: id(sp.task), userId: id(sp.person),
    billable: sp.billable === "yes" || sp.billable === "no" ? sp.billable : undefined,
    approvedOnly: sp.approved === "1",
    reimbursableOnly: sp.reimburse === "1", // expenses only
  };
}

/** SQL conditions on "TimeEntry" e / "Project" p for the filters and the viewer's scope. */
async function timeWhere(viewer: { id: string; role: Role }, f: ReportFilters) {
  const w: Prisma.Sql[] = [Prisma.sql`e."draftFrom" IS NULL`]; // unchecked drafts don't count yet
  const scope = await managedProjectIds(viewer);
  if (scope) w.push(scope.length ? Prisma.sql`e."projectId" IN (${Prisma.join(scope)})` : Prisma.sql`FALSE`);
  if (f.from) w.push(Prisma.sql`e."spentDate" >= ${f.from}::date`);
  if (f.to) w.push(Prisma.sql`e."spentDate" <= ${f.to}::date`);
  if (f.clientId) w.push(Prisma.sql`p."clientId" IN (SELECT id FROM "Client" WHERE id = ${f.clientId} OR "parentId" = ${f.clientId})`);
  if (f.projectId) w.push(Prisma.sql`e."projectId" = ${f.projectId}`);
  if (f.taskId) w.push(Prisma.sql`e."taskId" = ${f.taskId}`);
  if (f.userId) w.push(Prisma.sql`e."userId" = ${f.userId}`);
  if (f.billable) w.push(Prisma.sql`e."isBillable" = ${f.billable === "yes"}`);
  if (f.approvedOnly) w.push(Prisma.sql`e.status = 'APPROVED'`);
  if (f.holidaysUntil) w.push(Prisma.sql`(e."holidayId" IS NULL OR e."spentDate" <= ${f.holidaysUntil}::date)`);
  return Prisma.join(w, " AND ");
}

const GROUP_SQL: Record<GroupBy, { key: Prisma.Sql; label: Prisma.Sql; sub: Prisma.Sql }> = {
  client: { key: Prisma.sql`c.id`, label: Prisma.sql`c.name`, sub: Prisma.sql`NULL` },
  project: { key: Prisma.sql`p.id`, label: Prisma.sql`p.name`, sub: Prisma.sql`c.name` },
  task: { key: Prisma.sql`t.id`, label: Prisma.sql`t.name`, sub: Prisma.sql`NULL` },
  person: { key: Prisma.sql`u.id`, label: Prisma.sql`u."firstName" || ' ' || u."lastName"`, sub: Prisma.sql`NULL` },
};

export async function timeSummary(viewer: { id: string; role: Role }, groupBy: GroupBy, f: ReportFilters): Promise<ReportRow[]> {
  const g = GROUP_SQL[groupBy], hours = roundedHours(await getSettings(), Prisma.sql`e.hours`);
  const rows = await db.$queryRaw<{ key: string; label: string; sub: string | null; hours: number; billable_hours: number; billable_amount: number; uninvoiced: number }[]>`
    SELECT ${g.key} AS key, ${g.label} AS label, ${g.sub} AS sub,
      COALESCE(SUM(${hours}), 0)::float AS hours,
      COALESCE(SUM(${hours}) FILTER (WHERE e."isBillable"), 0)::float AS billable_hours,
      COALESCE(SUM(${hours} * COALESCE(e."billableRate", 0)) FILTER (WHERE e."isBillable"), 0)::float AS billable_amount,
      COALESCE(SUM(${hours} * COALESCE(e."billableRate", 0)) FILTER (WHERE e."isBillable" AND e."invoiceId" IS NULL AND NOT p."isFixedFee"), 0)::float AS uninvoiced
    FROM "TimeEntry" e
    JOIN "Project" p ON p.id = e."projectId"
    JOIN "Client" c ON c.id = p."clientId"
    JOIN "Task" t ON t.id = e."taskId"
    JOIN "User" u ON u.id = e."userId"
    WHERE ${await timeWhere(viewer, f)}
    GROUP BY 1, 2, 3
    ORDER BY hours DESC, label`;
  return rows.map((r) => ({
    key: r.key, label: r.label, sub: r.sub, hours: r.hours, billableHours: r.billable_hours,
    billableAmount: r.billable_amount, uninvoicedAmount: r.uninvoiced,
  }));
}

/** Individual time entries for the detailed report and CSV export. */
export async function timeEntries(viewer: { id: string; role: Role }, f: ReportFilters, limit: number) {
  const scope = await managedProjectIds(viewer);
  const projectFilter: Prisma.TimeEntryWhereInput["projectId"] = f.projectId
    ? (scope && !scope.includes(f.projectId) ? { in: [] } : f.projectId)
    : scope ? { in: scope } : undefined;
  return db.timeEntry.findMany({
    where: {
      draftFrom: null,
      projectId: projectFilter,
      spentDate: { ...(f.from ? { gte: new Date(`${f.from}T00:00:00Z`) } : {}), ...(f.to ? { lte: new Date(`${f.to}T00:00:00Z`) } : {}) },
      ...(f.clientId ? { project: { client: underClient(f.clientId) } } : {}),
      ...(f.taskId ? { taskId: f.taskId } : {}),
      ...(f.userId ? { userId: f.userId } : {}),
      ...(f.billable ? { isBillable: f.billable === "yes" } : {}),
      ...(f.approvedOnly ? { status: "APPROVED" as const } : {}),
      ...(f.holidaysUntil ? { OR: [{ holidayId: null }, { spentDate: { lte: new Date(`${f.holidaysUntil}T00:00:00Z`) } }] } : {}),
    },
    include: { user: true, task: true, project: { include: { client: true } }, invoice: { select: { number: true } } },
    orderBy: [{ spentDate: "asc" }, { createdAt: "asc" }],
    take: limit,
  });
}

export async function expenseEntries(viewer: { id: string; role: Role }, f: ReportFilters, limit: number) {
  const scope = await managedProjectIds(viewer);
  return db.expense.findMany({
    where: {
      ...(scope ? { projectId: { in: f.projectId ? scope.filter((x) => x === f.projectId) : scope } } : f.projectId ? { projectId: f.projectId } : {}),
      spentDate: { ...(f.from ? { gte: new Date(`${f.from}T00:00:00Z`) } : {}), ...(f.to ? { lte: new Date(`${f.to}T00:00:00Z`) } : {}) },
      ...(f.clientId ? { project: { client: underClient(f.clientId) } } : {}),
      ...(f.userId ? { userId: f.userId } : {}),
      ...(f.billable ? { isBillable: f.billable === "yes" } : {}),
      ...(f.reimbursableOnly ? { isReimbursable: true } : {}),
      ...(f.approvedOnly ? { status: "APPROVED" as const } : {}),
    },
    include: { user: true, category: true, project: { include: { client: true } }, invoice: { select: { number: true } } },
    orderBy: [{ spentDate: "asc" }, { createdAt: "asc" }],
    take: limit,
  });
}

/** Names for the filter chips shown above a report. */
export async function filterLabels(f: ReportFilters) {
  const [client, project, task, person] = await Promise.all([
    f.clientId ? db.client.findUnique({ where: { id: f.clientId }, select: { name: true } }) : null,
    f.projectId ? db.project.findUnique({ where: { id: f.projectId }, select: { name: true } }) : null,
    f.taskId ? db.task.findUnique({ where: { id: f.taskId }, select: { name: true } }) : null,
    f.userId ? db.user.findUnique({ where: { id: f.userId }, select: { firstName: true, lastName: true } }) : null,
  ]);
  return {
    client: client?.name, project: project?.name, task: task?.name,
    person: person ? `${person.firstName} ${person.lastName}` : undefined,
  };
}

export type UninvoicedRow = { clientId: string; client: string; currency: string; projectId: string; project: string; hours: number; amount: number; expenses: number; /** Unbilled part of a fixed fee. */ fee: number; fixed: boolean };

/** Billable time and expenses not yet on an invoice, per project (admins). */
export async function uninvoiced(f: ReportFilters): Promise<UninvoicedRow[]> {
  const hours = roundedHours(await getSettings(), Prisma.sql`e.hours`);
  const dateT: Prisma.Sql[] = [Prisma.sql`e."draftFrom" IS NULL`];
  const dateX: Prisma.Sql[] = [Prisma.sql`TRUE`];
  if (f.from) { dateT.push(Prisma.sql`e."spentDate" >= ${f.from}::date`); dateX.push(Prisma.sql`x."spentDate" >= ${f.from}::date`); }
  if (f.to) { dateT.push(Prisma.sql`e."spentDate" <= ${f.to}::date`); dateX.push(Prisma.sql`x."spentDate" <= ${f.to}::date`); }
  if (f.approvedOnly) { dateT.push(Prisma.sql`e.status = 'APPROVED'`); dateX.push(Prisma.sql`x.status = 'APPROVED'`); }
  const rows = await db.$queryRaw<{ client_id: string; client: string; currency: string; project_id: string; project: string; hours: number; amount: number; expenses: number }[]>`
    WITH t AS (
      SELECT e."projectId", SUM(${hours})::float AS hours, SUM(${hours} * COALESCE(e."billableRate", 0))::float AS amount
      FROM "TimeEntry" e JOIN "Project" fp ON fp.id = e."projectId" AND NOT fp."isFixedFee" WHERE e."isBillable" AND e."invoiceId" IS NULL AND ${Prisma.join(dateT, " AND ")}
      GROUP BY 1
    ), x AS (
      SELECT x."projectId", SUM(x."totalCost")::float AS expenses
      FROM "Expense" x WHERE x."isBillable" AND x."invoiceId" IS NULL AND ${Prisma.join(dateX, " AND ")}
      GROUP BY 1
    )
    SELECT c.id AS client_id, c.name AS client, c.currency, p.id AS project_id, p.name AS project,
      COALESCE(t.hours, 0) AS hours, COALESCE(t.amount, 0) AS amount, COALESCE(x.expenses, 0) AS expenses
    FROM "Project" p JOIN "Client" c ON c.id = p."clientId"
    LEFT JOIN t ON t."projectId" = p.id LEFT JOIN x ON x."projectId" = p.id
    WHERE (t."projectId" IS NOT NULL OR x."projectId" IS NOT NULL)
      ${f.clientId ? Prisma.sql`AND (c.id = ${f.clientId} OR c."parentId" = ${f.clientId})` : Prisma.empty}
    ORDER BY c.name, p.name`;
  const out: UninvoicedRow[] = rows.map((r) => ({ clientId: r.client_id, client: r.client, currency: r.currency, projectId: r.project_id, project: r.project, hours: r.hours, amount: r.amount, expenses: r.expenses, fee: 0, fixed: false }));

  // Fixed fees: what's left to bill, whatever the hours. It isn't tied to dates, so it shows in every range.
  const fixed = await db.project.findMany({ where: { isFixedFee: true, isActive: true, ...(f.clientId ? { client: underClient(f.clientId) } : {}) }, include: { client: true } });
  const status = await feeStatus(fixed.map((x) => x.id));
  for (const x of fixed) {
    const fee = status.get(x.id)?.remaining ?? 0, row = out.find((r) => r.projectId === x.id);
    if (row) Object.assign(row, { fee, fixed: true });
    else if (fee !== 0) out.push({ clientId: x.clientId, client: x.client.name, currency: x.client.currency, projectId: x.id, project: x.name, hours: 0, amount: 0, expenses: 0, fee, fixed: true });
  }
  return out.sort((a, b) => a.client.localeCompare(b.client) || a.project.localeCompare(b.project));
}

/** Time off requests starting in the range (approved, plus pending if asked). */
export async function timeOffInRange(f: ReportFilters, includePending: boolean) {
  return db.timeOffRequest.findMany({
    where: {
      status: { in: includePending ? ["APPROVED", "PENDING"] : ["APPROVED"] },
      startDate: { ...(f.from ? { gte: new Date(`${f.from}T00:00:00Z`) } : {}), ...(f.to ? { lte: new Date(`${f.to}T00:00:00Z`) } : {}) },
      ...(f.userId ? { userId: f.userId } : {}),
    },
    include: { user: true, type: true },
    orderBy: [{ user: { firstName: "asc" } }, { startDate: "asc" }],
  });
}

/** The later end of a range for holidays: today, unless upcoming ones are wanted. */
export const lastHoliday = (to: string | null, until?: string) => (until && (!to || until < to) ? until : to);

export type InvoiceRow = { id: string; number: string; client: string; issued: string; due: string; status: string; currency: string; net: number; tax: number; total: number; paid: number; lastPaid: string | null; owing: number };

/** Sent invoices issued in the range, with their tax and what has been paid. Drafts aren't invoices yet. */
export async function invoiceReport(f: ReportFilters): Promise<InvoiceRow[]> {
  const rows = await db.invoice.findMany({
    where: {
      status: { not: "DRAFT" }, ...(f.clientId ? { client: underClient(f.clientId) } : {}),
      issueDate: { ...(f.from ? { gte: parseISODate(f.from) } : {}), ...(f.to ? { lte: parseISODate(f.to) } : {}) },
    },
    include: { client: { select: { name: true } }, payments: { orderBy: { paidDate: "asc" } } }, orderBy: [{ issueDate: "asc" }, { number: "asc" }],
  });
  const c = (n: unknown) => Math.round(Number(n) * 100);
  return rows.map((r) => {
    const paid = r.payments.reduce((s, p) => s + c(p.amount), 0), tax = c(r.taxAmount) + c(r.tax2Amount), closed = r.status === "CLOSED";
    return { id: r.id, number: r.number, client: r.client.name, issued: toISODate(r.issueDate), due: toISODate(r.dueDate), status: closed ? "written off" : r.status.toLowerCase(), currency: r.currency,
      net: (c(r.total) - tax) / 100, tax: tax / 100, total: c(r.total) / 100, paid: paid / 100, lastPaid: r.payments.length ? toISODate(r.payments.at(-1)!.paidDate) : null, owing: closed ? 0 : (c(r.total) - paid) / 100 };
  });
}
