import "server-only";
import { z } from "zod";
import { createEntry, deleteEntry, stopTimer, submitWeek, updateEntry } from "@/app/(app)/time/actions";
import { db } from "@/lib/db";
import { underClient } from "@/lib/data/clients";
import { canActOnEntry, managedProjectIds, requireRole, requireUser, teamIds } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { feeStatus } from "@/lib/data/fees";
import { makeInvoice } from "@/lib/data/invoice-create";
import { listInvoices } from "@/lib/data/invoices";
import { UNLISTED } from "@/lib/data/proposals";
import { trackableProjects } from "@/lib/data/projects";
import { timeSummary, uninvoiced } from "@/lib/data/reports";
import { getSettings } from "@/lib/data/settings";
import { budgetStatus, monthStart, timeTotals, totalsFor } from "@/lib/data/stats";
import { EXPENSE_MODES, TIME_MODES } from "@/lib/invoice-math";
import { addDays, parseISODate, toISODate, todayIn } from "@/lib/time";

// What Claude can do. Every tool calls the app's own functions as the person who connected, so it can never
// see or change more than they can on screen. Nothing here emails a client or records a payment.

export const day = z.string().regex(/^20\d{2}-\d{2}-\d{2}$/, "Dates look like 2027-01-04.").describe("YYYY-MM-DD");
const id = z.string().regex(/^[a-z0-9]{10,40}$/i, "That isn't one of Timetrack's IDs.");
export type Tool = { title: string; description: string; input: z.ZodObject; kind: "read" | "write" | "remove"; run: (a: never) => Promise<unknown> };
export const tool = <S extends z.ZodObject>(title: string, kind: Tool["kind"], description: string, input: S, run: (a: z.infer<S>) => Promise<unknown>): Tool => ({ title, kind, description, input, run: run as Tool["run"] });

const done = (r: { ok: boolean; error?: string }) => { if (!r.ok) throw new Error(r.error ?? "That didn't work."); };
const entry = (e: { id: string; spentDate: Date; hours: unknown; notes: string | null; status: string; isBillable: boolean; timerStartedAt: Date | null; invoiceId: string | null; draftFrom: string | null; project: { name: string; client: { name: string } }; task: { name: string } }) => ({
  id: e.id, date: toISODate(e.spentDate), client: e.project.client.name, project: e.project.name, task: e.task.name, hours: Number(e.hours), description: e.notes, billable: e.isBillable, status: e.status.toLowerCase(), invoiced: Boolean(e.invoiceId), ...(e.draftFrom ? { draft: "not checked yet, so it isn't counted anywhere" } : {}), ...(e.timerStartedAt ? { timer_running_since: e.timerStartedAt.toISOString() } : {}),
});
const detail = { project: { select: { name: true, client: { select: { name: true } } } }, task: { select: { name: true } } } as const;
const hours = (n: number) => { if (!(n > 0 && n <= 24)) throw new Error("Hours must be more than 0 and at most 24."); return n.toFixed(2); };
const newest = (userId: string) => db.timeEntry.findFirst({ where: { userId }, orderBy: { createdAt: "desc" }, include: detail });

export const TOOLS: Record<string, Tool> = {
  who_am_i: tool("Who am I", "read", "The connected person, today's date for them, what they can do in Timetrack, and any running timer. Start here.", z.object({}), async () => {
    const u = await requireUser(), [runs, team, timer] = await Promise.all([managedProjectIds(u), teamIds(u), db.timeEntry.findFirst({ where: { userId: u.id, timerStartedAt: { not: null } }, include: detail })]);
    return { name: `${u.firstName} ${u.lastName}`, today: todayIn(u.timezone), administrator: u.role === "ADMIN", runs_projects: runs === null || runs.length > 0, approves_timesheets: team === null || team.length > 0, weekly_hours: Number(u.weeklyCapacityHours), running_timer: timer ? entry(timer) : null };
  }),
  list_my_projects: tool("List my projects", "read", "Projects and tasks the person can track time to, with the IDs needed to log time.", z.object({ search: z.string().max(100).optional().describe("Part of a client, project or code") }), async (a) => {
    const u = await requireUser(), q = a.search?.toLowerCase();
    return (await trackableProjects(u.id)).filter((p) => !q || `${p.clientName} ${p.groupName ?? ""} ${p.code ?? ""} ${p.name}`.toLowerCase().includes(q))
      .map((p) => ({ project_id: p.id, client: p.clientName, department: p.groupName, project: p.name, code: p.code, tasks: p.tasks.map((t) => ({ task_id: t.id, task: t.name })) }));
  }),
  list_time: tool("List time entries", "read", "Time entries between two dates, at most 93 days apart. Shows the connected person's own time unless person_id names someone whose timesheets they approve.", z.object({ from: day, to: day, person_id: id.optional() }), async (a) => {
    const u = await requireUser(), who = a.person_id ?? u.id;
    if (!(await canActOnEntry(u, who))) throw new Error("You can only see your own time and the time of people whose timesheets you approve.");
    if (a.to < a.from || a.to > addDays(a.from, 93)) throw new Error("Choose at most 93 days.");
    const rows = await db.timeEntry.findMany({ where: { userId: who, spentDate: { gte: parseISODate(a.from), lte: parseISODate(a.to) } }, orderBy: [{ spentDate: "asc" }, { createdAt: "asc" }], include: detail });
    const sum = (xs: typeof rows) => Math.round(xs.reduce((s, e) => s + Number(e.hours) * 100, 0)) / 100, drafts = rows.filter((e) => e.draftFrom);
    return { total_hours: sum(rows.filter((e) => !e.draftFrom)), ...(drafts.length ? { unchecked_draft_hours: sum(drafts) } : {}), entries: rows.map(entry) };
  }),
  log_time: tool("Log time", "write", "Adds one time entry for the connected person, as a draft. Call it once for each piece of work. Log only work you have evidence for, such as this conversation or what the person tells you, and check list_time first so nothing is entered twice. Use IDs from list_my_projects. Confirm the project, task and hours with the person if they weren't clear, and leave the description out if you don't know what was done. Afterwards, tell them to verify each draft in Timetrack: until then it isn't counted and the week can't be submitted.", z.object({ date: day, project_id: id, task_id: id, hours: z.number(), description: z.string().max(5000).default("") }), async (a) => {
    const u = await requireUser();
    done(await createEntry({ projectId: a.project_id, taskId: a.task_id, date: a.date, hours: hours(a.hours), notes: a.description }, "claude"));
    return entry((await newest(u.id))!);
  }),
  update_time: tool("Change a time entry", "write", "Changes an entry that isn't submitted, approved or invoiced. Leave out whatever stays the same. It becomes a draft for the person to verify in Timetrack.", z.object({ entry_id: id, date: day.optional(), project_id: id.optional(), task_id: id.optional(), hours: z.number().optional(), description: z.string().max(5000).optional() }), async (a) => {
    const u = await requireUser(), e = await db.timeEntry.findUnique({ where: { id: a.entry_id } });
    if (!e || e.proposalId || !(await canActOnEntry(u, e.userId))) throw new Error("Entry not found.");
    if (e.timerStartedAt) throw new Error("Stop the timer first.");
    done(await updateEntry(e.id, { projectId: a.project_id ?? e.projectId, taskId: a.task_id ?? e.taskId, date: a.date ?? toISODate(e.spentDate), hours: a.hours === undefined ? Number(e.hours).toFixed(2) : hours(a.hours), notes: a.description ?? e.notes ?? "" }, "claude"));
    return entry(await db.timeEntry.findUniqueOrThrow({ where: { id: e.id }, include: detail }));
  }),
  delete_time: tool("Delete a time entry", "remove", "Deletes an entry that isn't submitted, approved or invoiced. Ask the person first.", z.object({ entry_id: id }), async (a) => { done(await deleteEntry(a.entry_id)); return { deleted: a.entry_id }; }),
  start_timer: tool("Start a timer", "write", "Starts a timer now for the connected person, stopping any other.", z.object({ project_id: id, task_id: id, description: z.string().max(5000).default("") }), async (a) => {
    const u = await requireUser();
    done(await createEntry({ projectId: a.project_id, taskId: a.task_id, date: todayIn(u.timezone), hours: "", notes: a.description }));
    return entry((await newest(u.id))!);
  }),
  stop_timer: tool("Stop the timer", "write", "Stops the connected person's running timer and saves its hours.", z.object({}), async () => {
    const u = await requireUser(), e = await db.timeEntry.findFirst({ where: { userId: u.id, timerStartedAt: { not: null } } });
    if (!e) throw new Error("No timer is running.");
    done(await stopTimer(e.id));
    return entry(await db.timeEntry.findUniqueOrThrow({ where: { id: e.id }, include: detail }));
  }),
  submit_week: tool("Submit a week", "write", "Submits the connected person's timesheet, with its expenses, for the week containing a date. Entries can't be changed afterwards unless it's withdrawn. Drafts have to be verified, and expenses checked, in Timetrack before it will go through. Ask the person first.", z.object({ date: day }), async (a) => { done(await submitWeek(a.date)); return { submitted: a.date }; }),
  project_budgets: tool("Project budgets", "read", "Budget, hours and fees so far for active projects the person runs. Administrators see every project.", z.object({ search: z.string().max(100).optional() }), async (a) => {
    const u = await requireUser(), ids = await managedProjectIds(u), s = await getSettings();
    const projects = (await db.project.findMany({ where: { isActive: true, name: { not: UNLISTED }, ...(ids ? { id: { in: ids } } : {}) }, include: { client: true, tasks: true, users: true }, orderBy: [{ client: { name: "asc" } }, { name: "asc" }] }))
      .filter((p) => !a.search || `${p.client.name} ${p.code ?? ""} ${p.name}`.toLowerCase().includes(a.search.toLowerCase())).slice(0, 200);
    const all = projects.map((p) => p.id), [total, month, fees] = await Promise.all([timeTotals({ groupBy: "projectId", projectIds: all }), timeTotals({ groupBy: "projectId", projectIds: all, from: monthStart() }), feeStatus(all)]);
    return projects.map((p) => {
      const t = totalsFor(total, p.id), b = budgetStatus(p, p.budgetIsMonthly ? totalsFor(month, p.id) : t, s.budgetBillableOnly), f = fees.get(p.id);
      return { project_id: p.id, client: p.client.name, project: p.name, hours: t.hours, billable_amount: t.billableAmount, currency: p.client.currency, budget: b.kind ? { in: b.kind, resets_monthly: p.budgetIsMonthly, budget: b.budget, used: b.used, left: Math.round((b.budget - b.used) * 100) / 100 } : null, ...(f ? { fixed_fee: { fee: f.fee, earned: f.earned, invoiced: f.invoiced, left_to_invoice: f.remaining } } : {}) };
    });
  }),
  time_report: tool("Time report", "read", "Hours and billable amounts between two dates, grouped. Covers the projects the person runs, or every project for administrators.", z.object({ from: day, to: day, group_by: z.enum(["client", "project", "task", "person"]), client_id: id.optional(), project_id: id.optional() }), async (a) => {
    const u = await requireUser(), ids = await managedProjectIds(u);
    if (ids && !ids.length) throw new Error("Reports are for administrators and project managers. Use list_time for your own time.");
    return (await timeSummary(u, a.group_by, { from: a.from, to: a.to, clientId: a.client_id, projectId: a.project_id })).map((r) => ({ id: r.key, name: r.label, ...(r.sub ? { client: r.sub } : {}), hours: r.hours, billable_hours: r.billableHours, billable_amount: r.billableAmount, uninvoiced_amount: r.uninvoicedAmount }));
  }),
  uninvoiced_work: tool("Uninvoiced work", "read", "Time, expenses and fixed fees not yet invoiced, by client and project. Administrators only.", z.object({ client_id: id.optional() }), async (a) => {
    await requireRole("ADMIN");
    return (await uninvoiced({ from: null, to: null, clientId: a.client_id })).map((r) => ({ client_id: r.clientId, client: r.client, project_id: r.projectId, project: r.project, currency: r.currency, hours: r.hours, time_amount: r.amount, expenses: r.expenses, fixed_fee_left: r.fee }));
  }),
  list_invoices: tool("List invoices", "read", "Invoices by status, newest first. Administrators only.", z.object({ status: z.enum(["draft", "open", "paid", "closed", "all"]).default("open"), client_id: id.optional() }), async (a) => {
    await requireRole("ADMIN");
    const rows = await listInvoices({ ...(a.status === "all" ? {} : { status: a.status.toUpperCase() as "OPEN" }), ...(a.client_id ? { client: underClient(a.client_id) } : {}) });
    return rows.slice(0, 200).map((r) => ({ invoice_id: r.id, number: r.number, client: r.client, subject: r.subject, status: r.status.toLowerCase(), issued: r.issueDate, due: r.dueDate, currency: r.currency, total: r.total, paid: r.paid }));
  }),
  draft_invoice: tool("Draft an invoice", "write", "Makes a draft invoice from a client's uninvoiced time and expenses. It is only a draft: a person checks and sends it in Timetrack. Fixed-fee stages have to be billed in Timetrack. Administrators only.", z.object({ client_id: id, project_ids: z.array(id).min(1).max(200), from: day.optional().describe("Leave out both dates for everything uninvoiced"), to: day.optional(), show_hours: z.enum(TIME_MODES).default("task"), show_expenses: z.enum(EXPENSE_MODES).default("category"), include_unapproved: z.boolean().default(false) }), async (a) => {
    const u = await requireRole("ADMIN");
    if (Boolean(a.from) !== Boolean(a.to)) throw new Error("Give both dates, or neither.");
    const span = { from: a.from ?? null, to: a.to ?? null }, s = await getSettings();
    const inv = await makeInvoice(u.id, { clientId: a.client_id, issueDate: todayIn(u.timezone), work: { projectIds: a.project_ids, time: span, expenses: span, timeMode: a.show_hours, expenseMode: a.show_expenses, approvedOnly: s.requireTimesheetApproval && !a.include_unapproved, stages: {} } });
    return { invoice_id: inv.id, number: inv.number, total: Number(inv.total), currency: inv.currency, open_it: `${process.env.AUTH_URL ?? ""}/invoices/${inv.id}/edit?new=1` };
  }),
};

/** A tool's inputs, written the way Claude reads them. */
export function inputSchema(t: Tool) {
  const { $schema, ...schema } = z.toJSONSchema(t.input, { io: "input" });
  void $schema;
  return schema;
}

export const toolList = () => Object.entries(TOOLS).map(([name, t]) => {
  return { name, title: t.title, description: t.description, inputSchema: inputSchema(t), annotations: { title: t.title, readOnlyHint: t.kind === "read", destructiveHint: t.kind !== "read", openWorldHint: false } };
});

/** Runs a tool. Problems come back as text Claude can explain, never as internals. */
export async function callTool(userId: string, name: string, args: unknown, tools: Record<string, Tool> = TOOLS): Promise<{ text: string; failed: boolean }> {
  const t = Object.hasOwn(tools, name) ? tools[name] : null;
  if (!t) return { text: "Unknown tool.", failed: true };
  try {
    const out = await t.run(t.input.parse(args ?? {}) as never);
    if (t.kind !== "read") await audit(userId, "claude", "Connector", null, null, { tool: name });
    const text = JSON.stringify(out);
    return text.length > 120_000 ? { text: "That is too much to show at once. Narrow it down with dates or a search.", failed: true } : { text, failed: false };
  } catch (e) {
    if (e instanceof z.ZodError) return { text: e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" "), failed: true };
    if (e && typeof e === "object" && "digest" in e) return { text: "This person doesn't have access to that in Timetrack.", failed: true };
    if (e instanceof Error && !/prisma|sql|constraint|invalid `/i.test(e.message)) return { text: e.message, failed: true };
    console.error("Connector:", e);
    return { text: "Something went wrong in Timetrack.", failed: true };
  }
}
