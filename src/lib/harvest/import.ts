// Imports a Harvest account through the Harvest API v2. What people cost is left behind on purpose.
//
// Every record keeps its Harvest id (harvestId), so running the import again
// updates what changed and adds what is new instead of making duplicates.
// That allows running both systems side by side and re-syncing before cut-over.
//
// This file avoids "server-only" modules so the same code runs from the admin
// screen and from the command line (ops/harvest-import.ts).
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { HarvestClient } from "./client";
import * as H from "./types";

type Db = PrismaClient;
type Counter = { created: number; updated: number; unchanged: number; skipped: number };
export type ImportStats = {
  phase: string;
  heartbeat: string;
  counts: Record<string, Counter>;
  receipts: { saved: number; failed: number };
  warnings: string[];
  warningCount: number;
  requests: number;
  highestInvoiceNumber: string | null;
};
export type ImportOptions = {
  /** Only time and expenses dated on or after this day (YYYY-MM-DD). Everything else is always imported in full. */
  since?: string | null;
  includeReceipts: boolean;
};
export type ImportDeps = {
  saveReceipt?: (file: File) => Promise<{ blobPath: string; contentType: string; fileName: string }>;
  onProgress?: (s: ImportStats) => Promise<void> | void;
  /** Lets tests download receipts from http://localhost. */
  allowInsecureReceipts?: boolean;
};

const MAX_WARNINGS = 300;

// Harvest stores time zones as Rails names. These are the ones a Canadian or US team is likely to use.
const RAILS_ZONES: Record<string, string> = {
  "Eastern Time (US & Canada)": "America/Toronto",
  "Central Time (US & Canada)": "America/Winnipeg",
  "Mountain Time (US & Canada)": "America/Edmonton",
  "Pacific Time (US & Canada)": "America/Vancouver",
  "Atlantic Time (Canada)": "America/Halifax",
  Newfoundland: "America/St_Johns",
  Saskatchewan: "America/Regina",
  Arizona: "America/Phoenix",
  Alaska: "America/Anchorage",
  Hawaii: "Pacific/Honolulu",
  London: "Europe/London",
  UTC: "UTC",
};
export function mapTimezone(z: string | null | undefined): string | null {
  if (!z) return null;
  const candidate = RAILS_ZONES[z] ?? (z.includes("/") ? z : null);
  if (!candidate) return null;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: candidate });
    return candidate;
  } catch {
    return null;
  }
}

export function mapRole(accessRoles: string[] | undefined): "ADMIN" | "MEMBER" {
  // Harvest managers run projects, and that comes across with each project's team.
  return accessRoles?.includes("administrator") ? "ADMIN" : "MEMBER";
}

const BILL_BY: Record<string, "PROJECT" | "TASKS" | "PEOPLE" | "NONE"> = { Project: "PROJECT", Tasks: "TASKS", People: "PEOPLE", none: "NONE" };
const BUDGET_BY: Record<string, "NONE" | "PROJECT_HOURS" | "PROJECT_FEES" | "TASK_HOURS" | "TASK_FEES" | "PERSON_HOURS"> = {
  none: "NONE", project: "PROJECT_HOURS", project_cost: "PROJECT_FEES", task: "TASK_HOURS", task_fees: "TASK_FEES", person: "PERSON_HOURS",
};
const APPROVAL: Record<string, "UNSUBMITTED" | "SUBMITTED" | "APPROVED"> = { unsubmitted: "UNSUBMITTED", submitted: "SUBMITTED", approved: "APPROVED" };
const INVOICE_STATE: Record<string, "DRAFT" | "OPEN" | "PAID" | "CLOSED"> = { draft: "DRAFT", open: "OPEN", paid: "PAID", closed: "CLOSED" };
export function lineKind(kind: string | null | undefined): "SERVICE" | "PRODUCT" | "EXPENSE" {
  const k = (kind ?? "").toLowerCase();
  if (k.includes("expense")) return "EXPENSE";
  if (k.includes("product")) return "PRODUCT";
  return "SERVICE";
}

const date = (s: string | null | undefined) => (s ? new Date(`${s.slice(0, 10)}T00:00:00Z`) : null);
const dec = (n: number | string | null | undefined) => (n === null || n === undefined || n === "" ? null : Math.round(Number(n) * 100) / 100);
const big = (n: number) => BigInt(n);
const same = (a: unknown, b: unknown) => {
  const norm = (v: unknown) => (v instanceof Date ? v.toISOString() : v !== null && typeof v === "object" && "toNumber" in (v as object) ? Number(v) : v ?? null);
  return norm(a) === norm(b);
};

export async function runHarvestImport(db: Db, client: HarvestClient, opts: ImportOptions, deps: ImportDeps = {}): Promise<ImportStats> {
  const stats: ImportStats = {
    phase: "Connecting", heartbeat: new Date().toISOString(), counts: {}, receipts: { saved: 0, failed: 0 },
    warnings: [], warningCount: 0, requests: 0, highestInvoiceNumber: null,
  };
  const count = (k: string) => (stats.counts[k] ??= { created: 0, updated: 0, unchanged: 0, skipped: 0 });
  const warn = (msg: string) => {
    stats.warningCount++;
    if (stats.warnings.length < MAX_WARNINGS) stats.warnings.push(msg);
  };
  let lastReport = 0;
  const progress = async (phase?: string, force = false) => {
    if (phase) stats.phase = phase;
    stats.requests = client.requests;
    if (!force && Date.now() - lastReport < 2000) return;
    lastReport = Date.now();
    stats.heartbeat = new Date().toISOString();
    await deps.onProgress?.(structuredClone(stats));
  };

  /** Generic "find by Harvest id, else by a natural key, else create" for small tables. */
  async function upsert<T extends { id: string }>(
    kind: string,
    byHarvest: () => Promise<(T & Record<string, unknown>) | null>,
    byNatural: (() => Promise<(T & Record<string, unknown>) | null>) | null,
    data: Record<string, unknown>,
    create: (d: Record<string, unknown>) => Promise<T>,
    update: (id: string, d: Record<string, unknown>) => Promise<T>,
    createOnly: Record<string, unknown> = {},
    /** Leaves an existing record alone, for things changed in Timetrack since the last import. */
    keep: (existing: T & Record<string, unknown>) => boolean = () => false,
  ): Promise<string | null> {
    const c = count(kind);
    try {
      const existing = (await byHarvest()) ?? (byNatural ? await byNatural() : null);
      if (!existing) {
        const r = await create({ ...data, ...createOnly });
        c.created++;
        return r.id;
      }
      if (keep(existing)) { c.unchanged++; return existing.id; }
      const changed = Object.entries(data).some(([k, v]) => !same(existing[k], v));
      if (changed) {
        await update(existing.id, data);
        c.updated++;
      } else c.unchanged++;
      return existing.id;
    } catch (e) {
      c.skipped++;
      warn(`${kind}: couldn't import "${String(data.name ?? data.number ?? data.email ?? data.harvestId)}" (${e instanceof Error ? e.message.split("\n").pop() : "error"})`);
      return null;
    }
  }

  // --- Account ------------------------------------------------------------
  const me = await client.get<H.User>("/v2/users/me");
  if (!me.access_roles?.includes("administrator")) {
    throw new Error("The token must belong to a Harvest administrator, so every person's time can be read.");
  }
  const company = await client.get<H.Company>("/v2/company");
  // Harvest invoices carry tax rates but not tax names; use the names set in Timetrack.
  const settingsNow = await db.companySettings.findUnique({ where: { id: 1 } });
  const taxNames = { one: settingsNow?.defaultTaxName || "Tax", two: settingsNow?.defaultTax2Name || "Tax 2" };
  const weekStartsOn = company.week_start_day === "Sunday" ? 0 : 1;
  await db.companySettings.upsert({
    where: { id: 1 },
    update: { weekStartsOn, timeFormat: company.time_format === "decimal" ? "decimal" : "hours_minutes" },
    create: { id: 1, companyName: company.name ?? "My Company", weekStartsOn, timeFormat: company.time_format === "decimal" ? "decimal" : "hours_minutes" },
  });

  // --- Clients and contacts ---------------------------------------------
  await progress("Clients", true);
  const clientIds = new Map<number, string>();
  for (const c of await client.list<H.Client>("/v2/clients", "clients")) {
    const data = { name: c.name, address: c.address || null, currency: c.currency || "CAD", isActive: c.is_active, harvestId: big(c.id) };
    const id = await upsert("clients",
      () => db.client.findUnique({ where: { harvestId: big(c.id) } }),
      // Link to a client that was set up by hand with the same name, rather than duplicating it.
      async () => {
        const m = await db.client.findMany({ where: { harvestId: null, name: { equals: c.name, mode: "insensitive" } }, take: 2 });
        return m.length === 1 ? m[0] : null;
      },
      data, (d) => db.client.create({ data: d as Prisma.ClientCreateInput }), (id, d) => db.client.update({ where: { id }, data: d }), {},
      // A client made into a department here keeps its place and its name.
      (ex) => ex.parentId !== null);
    if (id) clientIds.set(c.id, id);
  }
  for (const c of await client.list<H.Contact>("/v2/contacts", "contacts")) {
    const clientId = clientIds.get(c.client.id);
    if (!clientId) { count("contacts").skipped++; continue; }
    await upsert("contacts", () => db.clientContact.findUnique({ where: { harvestId: big(c.id) } }), null,
      { clientId, firstName: c.first_name || c.last_name || "(no name)", lastName: c.first_name ? c.last_name || null : null, email: c.email || null,
        phone: c.phone_office || c.phone_mobile || null, title: c.title || null, harvestId: big(c.id) },
      (d) => db.clientContact.create({ data: d as Prisma.ClientContactUncheckedCreateInput }), (id, d) => db.clientContact.update({ where: { id }, data: d }));
  }

  // --- People -------------------------------------------------------------
  await progress("People", true);
  const userIds = new Map<number, string>();
  for (const u of await client.list<H.User>("/v2/users", "users")) {
    const email = u.email.trim().toLowerCase();
    const tz = mapTimezone(u.timezone);
    const data = {
      email, firstName: u.first_name || email, lastName: u.last_name || "", isContractor: Boolean(u.is_contractor),
      weeklyCapacityHours: dec((u.weekly_capacity ?? 144000) / 3600), defaultHourlyRate: dec(u.default_hourly_rate),
      ...(tz ? { timezone: tz } : {}), harvestId: big(u.id),
    };
    // Role and active status are set only when the person is first created; after that they are managed here.
    const id = await upsert("people", () => db.user.findUnique({ where: { harvestId: big(u.id) } }), () => db.user.findUnique({ where: { email } }),
      data, (d) => db.user.create({ data: d as Prisma.UserCreateInput }), (id, d) => db.user.update({ where: { id }, data: d }),
      { role: mapRole(u.access_roles), isActive: u.is_active });
    if (id) userIds.set(u.id, id);
  }

  // --- Tasks and projects -------------------------------------------------
  await progress("Projects", true);
  const taskIds = new Map<number, string>();
  for (const t of await client.list<H.Task>("/v2/tasks", "tasks")) {
    const id = await upsert("tasks", () => db.task.findUnique({ where: { harvestId: big(t.id) } }), () => db.task.findUnique({ where: { name: t.name } }),
      { name: t.name, defaultIsBillable: t.billable_by_default, defaultHourlyRate: dec(t.default_hourly_rate), isDefault: t.is_default, isActive: t.is_active, harvestId: big(t.id) },
      (d) => db.task.create({ data: d as Prisma.TaskCreateInput }), (id, d) => db.task.update({ where: { id }, data: d }), {}, (ex) => ex.isActive === false && t.is_active);
    if (id) taskIds.set(t.id, id);
  }
  const projectIds = new Map<number, string>();
  for (const p of await client.list<H.Project>("/v2/projects", "projects")) {
    const clientId = clientIds.get(p.client?.id ?? -1);
    if (!clientId) { count("projects").skipped++; warn(`Project "${p.name}" has no imported client and was skipped.`); continue; }
    const data = {
      clientId, name: p.name, code: p.code || null, isActive: p.is_active, isBillable: p.is_billable, isFixedFee: Boolean(p.is_fixed_fee),
      fee: dec(p.fee), billBy: BILL_BY[p.bill_by] ?? (p.is_billable ? "PROJECT" : "NONE"), hourlyRate: dec(p.hourly_rate),
      budgetBy: BUDGET_BY[p.budget_by] ?? "NONE", budget: dec(p.budget), budgetIsMonthly: Boolean(p.budget_is_monthly),
      notifyWhenOverBudget: Boolean(p.notify_when_over_budget), overBudgetNotifyPercent: dec(p.over_budget_notification_percentage) ?? 80,
      showBudgetToAll: Boolean(p.show_budget_to_all), startsOn: date(p.starts_on), endsOn: date(p.ends_on),
      notes: p.notes || null, harvestId: big(p.id),
    };
    const id = await upsert("projects", () => db.project.findUnique({ where: { harvestId: big(p.id) } }), null,
      data, (d) => db.project.create({ data: d as Prisma.ProjectUncheckedCreateInput }), (id, d) => db.project.update({ where: { id }, data: d }), {}, (ex) => ex.keepSettings === true);
    if (id) projectIds.set(p.id, id);
    if (id && data.isFixedFee && data.fee && !(await db.projectStage.count({ where: { projectId: id } }))) {
      await db.projectStage.create({ data: { projectId: id, name: "Fixed fee", value: data.fee } });
    }
  }
  const kept = new Set((await db.project.findMany({ where: { keepSettings: true }, select: { id: true } })).map((x) => x.id));
  for (const a of await client.list<H.TaskAssignment>("/v2/task_assignments", "task_assignments")) {
    const projectId = projectIds.get(a.project.id), taskId = taskIds.get(a.task.id);
    if (!projectId || !taskId) { count("project tasks").skipped++; continue; }
    await upsert("project tasks", () => db.projectTask.findUnique({ where: { harvestId: big(a.id) } }),
      () => db.projectTask.findUnique({ where: { projectId_taskId: { projectId, taskId } } }),
      { projectId, taskId, isBillable: a.billable, isActive: a.is_active, hourlyRate: dec(a.hourly_rate), budget: dec(a.budget), harvestId: big(a.id) },
      (d) => db.projectTask.create({ data: d as Prisma.ProjectTaskUncheckedCreateInput }), (id, d) => db.projectTask.update({ where: { id }, data: d }), {}, () => kept.has(projectId));
  }
  for (const a of await client.list<H.UserAssignment>("/v2/user_assignments", "user_assignments")) {
    const projectId = projectIds.get(a.project.id), userId = userIds.get(a.user.id);
    if (!projectId || !userId) { count("project people").skipped++; continue; }
    await upsert("project people", () => db.projectUser.findUnique({ where: { harvestId: big(a.id) } }),
      () => db.projectUser.findUnique({ where: { projectId_userId: { projectId, userId } } }),
      { projectId, userId, isProjectManager: a.is_project_manager, isActive: a.is_active, hourlyRate: a.use_default_rates ? null : dec(a.hourly_rate), budget: dec(a.budget), harvestId: big(a.id) },
      (d) => db.projectUser.create({ data: d as Prisma.ProjectUserUncheckedCreateInput }), (id, d) => db.projectUser.update({ where: { id }, data: d }), {}, () => kept.has(projectId));
  }

  // --- Expense categories -------------------------------------------------
  const categoryIds = new Map<number, string>();
  for (const c of await client.list<H.ExpenseCategory>("/v2/expense_categories", "expense_categories")) {
    const id = await upsert("expense categories", () => db.expenseCategory.findUnique({ where: { harvestId: big(c.id) } }),
      () => db.expenseCategory.findUnique({ where: { name: c.name } }),
      { name: c.name, unitName: c.unit_price ? c.unit_name || "unit" : null, unitPrice: c.unit_price ?? null, isActive: c.is_active, harvestId: big(c.id) },
      (d) => db.expenseCategory.create({ data: { ...d, isActive: d.isActive === true && !/^disbursement/i.test(c.name) } as Prisma.ExpenseCategoryCreateInput }), (id, d) => db.expenseCategory.update({ where: { id }, data: d }), {},
      // One archived here stays archived.
      (ex) => ex.isActive === false && c.is_active);
    if (id) categoryIds.set(c.id, id);
  }

  // --- Invoices and payments ---------------------------------------------
  // Imported before time and expenses so those can point at their invoice.
  await progress("Invoices", true);
  const invoiceIds = new Map<number, string>();
  let highest = 0;
  for await (const chunk of client.all<H.Invoice>("/v2/invoices", "invoices")) {
    for (const inv of chunk) {
      const clientId = clientIds.get(inv.client.id);
      if (!clientId) { count("invoices").skipped++; warn(`Invoice ${inv.number} has no imported client and was skipped.`); continue; }
      const issue = date(inv.issue_date) ?? new Date();
      const dueRaw = date(inv.due_date) ?? issue;
      const due = dueRaw < issue ? issue : dueRaw;
      const lines = inv.line_items ?? [];
      const subtotal = Math.round(lines.reduce((s, l) => s + Math.round(Number(l.amount) * 100), 0)) / 100;
      if (/^\d+$/.test(inv.number)) highest = Math.max(highest, Number(inv.number));
      const data = {
        clientId, number: inv.number, status: INVOICE_STATE[inv.state] ?? "OPEN", subject: inv.subject || null, notes: inv.notes || null,
        currency: inv.currency || "CAD", issueDate: issue, dueDate: due, periodStart: date(inv.period_start), periodEnd: date(inv.period_end),
        taxName: inv.tax ? taxNames.one : null, taxPercent: inv.tax ?? null, tax2Name: inv.tax2 ? taxNames.two : null, tax2Percent: inv.tax2 ?? null,
        discountPercent: inv.discount ?? null, subtotal, taxAmount: dec(inv.tax_amount) ?? 0, tax2Amount: dec(inv.tax2_amount) ?? 0,
        discountAmount: dec(inv.discount_amount) ?? 0, total: dec(inv.amount) ?? 0,
        sentAt: inv.sent_at ? new Date(inv.sent_at) : null, paidAt: inv.paid_date ? date(inv.paid_date) : inv.paid_at ? new Date(inv.paid_at) : null,
        createdById: inv.creator ? userIds.get(inv.creator.id) ?? null : null, harvestId: big(inv.id),
      };
      const c = count("invoices");
      try {
        const existing = await db.invoice.findUnique({ where: { harvestId: big(inv.id) }, include: { lineItems: { orderBy: { sortOrder: "asc" } } } });
        if (!existing) {
          const clash = await db.invoice.findUnique({ where: { number: inv.number } });
          if (clash) { c.skipped++; warn(`Invoice ${inv.number} was skipped: an invoice with that number was already made in Timetrack.`); continue; }
        }
        // Keep tax names from an earlier import if someone has since changed them.
        if (existing) { data.taxName = existing.taxName ?? data.taxName; data.tax2Name = existing.tax2Name ?? data.tax2Name; }
        const newLines = lines.map((l, i) => ({
          projectId: l.project ? projectIds.get(l.project.id) ?? null : null, kind: lineKind(l.kind),
          description: l.description || l.kind || "Item", quantity: dec(l.quantity) ?? 0, unitPrice: dec(l.unit_price) ?? 0,
          amount: dec(l.amount) ?? 0, taxed: Boolean(l.taxed), taxed2: Boolean(l.taxed2), sortOrder: i,
        }));
        const unchanged = existing
          && (Object.keys(data) as (keyof typeof data)[]).every((k) => same(existing[k], data[k]))
          && existing.lineItems.length === newLines.length
          && newLines.every((l, i) => (Object.keys(l) as (keyof typeof l)[]).every((k) => same(existing.lineItems[i][k], l[k])));
        const id = unchanged ? existing.id : await db.$transaction(async (tx) => {
          const row = existing
            ? await tx.invoice.update({ where: { id: existing.id }, data })
            : await tx.invoice.create({ data });
          // Lines are replaced as a set. Imported time isn't tied to a single line, so nothing is unlinked.
          await tx.invoiceLineItem.deleteMany({ where: { invoiceId: row.id } });
          if (newLines.length) await tx.invoiceLineItem.createMany({ data: newLines.map((l) => ({ ...l, invoiceId: row.id })) });
          return row.id;
        });
        if (!existing) c.created++; else if (unchanged) c.unchanged++; else c.updated++;
        invoiceIds.set(inv.id, id);
        // Payments: only invoices that have had money received need the extra request.
        if (Number(inv.amount) - Number(inv.due_amount ?? inv.amount) > 0.004) {
          for (const p of await client.list<H.Payment>(`/v2/invoices/${inv.id}/payments`, "invoice_payments")) {
            const pc = count("payments");
            if (!(Number(p.amount) > 0)) { pc.skipped++; warn(`A payment of ${p.amount} on invoice ${inv.number} was skipped (only positive payments are kept).`); continue; }
            const pd = { invoiceId: id, amount: dec(p.amount)!, paidDate: date(p.paid_date) ?? date(p.paid_at)!, notes: p.notes || null, harvestId: big(p.id) };
            const ex = await db.invoicePayment.findUnique({ where: { harvestId: big(p.id) } });
            if (!ex) { await db.invoicePayment.create({ data: pd }); pc.created++; }
            else if (!same(ex.amount, pd.amount) || !same(ex.paidDate, pd.paidDate) || ex.notes !== pd.notes) { await db.invoicePayment.update({ where: { id: ex.id }, data: pd }); pc.updated++; }
            else pc.unchanged++;
          }
        }
      } catch (e) {
        c.skipped++;
        warn(`Invoice ${inv.number}: couldn't import (${e instanceof Error ? e.message.split("\n").pop() : "error"})`);
      }
      await progress();
    }
  }
  if (highest) stats.highestInvoiceNumber = String(highest);

  // --- Time entries -------------------------------------------------------
  await progress("Time", true);
  const since = opts.since && /^\d{4}-\d{2}-\d{2}$/.test(opts.since) ? opts.since : undefined;
  type Existing = { id: string; hours: Prisma.Decimal; billableRate: Prisma.Decimal | null; isBillable: boolean; notes: string | null; status: string; spentDate: Date; projectId: string; taskId: string; userId: string; invoiceId: string | null };
  const existingTime = new Map<bigint, Existing>(
    (await db.timeEntry.findMany({ where: { harvestId: { not: null } }, select: { id: true, harvestId: true, hours: true, billableRate: true, isBillable: true, notes: true, status: true, spentDate: true, projectId: true, taskId: true, userId: true, invoiceId: true } }))
      .map((e) => [e.harvestId!, e]),
  );
  // Time moved into a project made in Timetrack, such as one split out of a larger one, stays there.
  const madeHere = new Set((await db.project.findMany({ where: { harvestId: null }, select: { id: true } })).map((x) => x.id));
  const tc = count("time entries");
  let running = 0;
  for await (const chunk of client.all<H.TimeEntry>("/v2/time_entries", "time_entries", { from: since })) {
    const fresh: Prisma.TimeEntryCreateManyInput[] = [];
    for (const t of chunk) {
      const userId = userIds.get(t.user.id), projectId = projectIds.get(t.project.id), taskId = taskIds.get(t.task.id);
      if (!userId || !projectId || !taskId) { tc.skipped++; warn(`Time entry ${t.id} on ${t.spent_date} refers to a person, project or task that wasn't imported.`); continue; }
      const hours = dec(t.hours) ?? 0;
      if (hours < 0 || hours > 24) { tc.skipped++; warn(`Time entry ${t.id} on ${t.spent_date} has ${hours} hours, outside 0–24, and was skipped.`); continue; }
      if (t.is_running) running++;
      const data = {
        userId, projectId, taskId, spentDate: date(t.spent_date)!, hours, notes: t.notes || null, isBillable: t.billable,
        billableRate: dec(t.billable_rate), status: APPROVAL[t.approval_status] ?? "UNSUBMITTED",
        invoiceId: t.invoice ? invoiceIds.get(t.invoice.id) ?? null : null,
      };
      const ex = existingTime.get(big(t.id));
      if (!ex) { fresh.push({ ...data, harvestId: big(t.id) }); continue; }
      if (madeHere.has(ex.projectId)) { data.projectId = ex.projectId; data.taskId = ex.taskId; }
      const changed = (Object.keys(data) as (keyof typeof data)[]).some((k) => !same(ex[k as keyof Existing], data[k]));
      if (!changed) { tc.unchanged++; continue; }
      try {
        await db.timeEntry.update({ where: { id: ex.id }, data });
        tc.updated++;
      } catch (e) {
        tc.skipped++;
        warn(`Time entry ${t.id} on ${t.spent_date} couldn't be updated (${e instanceof Error ? e.message.split("\n").pop() : "error"})`);
      }
    }
    for (let i = 0; i < fresh.length; i += 1000) {
      const r = await db.timeEntry.createMany({ data: fresh.slice(i, i + 1000), skipDuplicates: true });
      tc.created += r.count;
    }
    await progress();
  }
  if (running) warn(`${running} timer${running === 1 ? " was" : "s were"} running in Harvest. They were imported as stopped, with the hours recorded so far.`);

  // --- Expenses -----------------------------------------------------------
  await progress("Expenses", true);
  const xc = count("expenses");
  let missingReimbursable = 0;
  for await (const chunk of client.all<H.Expense>("/v2/expenses", "expenses", { from: since })) {
    for (const x of chunk) {
      const userId = userIds.get(x.user.id), projectId = projectIds.get(x.project.id), categoryId = categoryIds.get(x.expense_category.id);
      if (!userId || !projectId || !categoryId) { xc.skipped++; warn(`Expense ${x.id} on ${x.spent_date} refers to a person, project or category that wasn't imported.`); continue; }
      const total = dec(x.total_cost) ?? 0;
      if (total < 0) { xc.skipped++; warn(`Expense ${x.id} on ${x.spent_date} is negative (${total}) and was skipped.`); continue; }
      const data = {
        userId, projectId, categoryId, spentDate: date(x.spent_date)!, units: dec(x.units), totalCost: total, notes: x.notes || null,
        isBillable: x.billable, status: APPROVAL[x.approval_status] ?? "UNSUBMITTED", invoiceId: x.invoice ? invoiceIds.get(x.invoice.id) ?? null : null,
        // Left alone when Harvest doesn't say, so a choice made in Timetrack is never overwritten by a guess.
        ...(typeof x.reimbursable === "boolean" ? { isReimbursable: x.reimbursable } : {}),
      };
      if (typeof x.reimbursable !== "boolean") missingReimbursable++;
      try {
        const ex = await db.expense.findUnique({ where: { harvestId: big(x.id) } });
        let id: string;
        let hasReceipt: boolean;
        if (!ex) {
          id = (await db.expense.create({ data: { ...data, harvestId: big(x.id) } })).id;
          hasReceipt = false;
          xc.created++;
        } else {
          id = ex.id;
          hasReceipt = Boolean(ex.receiptBlobPath);
          if ((Object.keys(data) as (keyof typeof data)[]).some((k) => !same(ex[k], data[k]))) { await db.expense.update({ where: { id }, data }); xc.updated++; }
          else xc.unchanged++;
        }
        if (opts.includeReceipts && deps.saveReceipt && x.receipt?.url && !hasReceipt) {
          try {
            const got = await client.download(x.receipt.url, deps.allowInsecureReceipts);
            const file = new File([got.data], x.receipt.file_name || "receipt", { type: x.receipt.content_type || got.contentType || "application/octet-stream" });
            const saved = await deps.saveReceipt(file);
            await db.expense.update({ where: { id }, data: { receiptBlobPath: saved.blobPath, receiptContentType: saved.contentType, receiptFileName: saved.fileName } });
            stats.receipts.saved++;
          } catch (e) {
            stats.receipts.failed++;
            warn(`Receipt for expense ${x.id} on ${x.spent_date} wasn't copied (${e instanceof Error ? e.message : "error"}).`);
          }
        }
      } catch (e) {
        xc.skipped++;
        warn(`Expense ${x.id} on ${x.spent_date} couldn't be imported (${e instanceof Error ? e.message.split("\n").pop() : "error"})`);
      }
      await progress();
    }
  }

  if (missingReimbursable) warn(`Harvest didn't say whether ${missingReimbursable} expense${missingReimbursable === 1 ? " needs" : "s need"} to be paid back to staff. Check "Request reimbursement" on those in Timetrack.`);

  // --- Timesheet submissions ---------------------------------------------
  // Harvest tracks approval per entry. Timetrack groups submitted and approved
  // items into weekly submissions so they show up in Approvals.
  await progress("Approvals", true);
  for (const table of ["TimeEntry", "Expense"] as const) {
    await db.$executeRawUnsafe(`
      INSERT INTO "TimesheetSubmission" (id, "userId", "weekStart", status, "submittedAt")
      SELECT 'imp' || md5(e."userId" || ws::text), e."userId", ws,
             CASE WHEN bool_or(e.status = 'SUBMITTED') THEN 'SUBMITTED'::"ApprovalStatus" ELSE 'APPROVED'::"ApprovalStatus" END, now()
      FROM (SELECT *, ("spentDate" - ((EXTRACT(DOW FROM "spentDate")::int - ${weekStartsOn} + 7) % 7))::date AS ws FROM "${table}") e
      WHERE e."harvestId" IS NOT NULL AND e."submissionId" IS NULL AND e.status IN ('SUBMITTED', 'APPROVED')
      GROUP BY e."userId", ws
      ON CONFLICT ("userId", "weekStart") DO UPDATE SET status =
        CASE WHEN EXCLUDED.status = 'SUBMITTED' THEN 'SUBMITTED'::"ApprovalStatus" ELSE "TimesheetSubmission".status END`);
    await db.$executeRawUnsafe(`
      UPDATE "${table}" e SET "submissionId" = s.id
      FROM "TimesheetSubmission" s
      WHERE e."harvestId" IS NOT NULL AND e."submissionId" IS NULL AND e.status IN ('SUBMITTED', 'APPROVED')
        AND s."userId" = e."userId"
        AND s."weekStart" = (e."spentDate" - ((EXTRACT(DOW FROM e."spentDate")::int - ${weekStartsOn} + 7) % 7))::date`);
  }

  stats.phase = "Done";
  await progress(undefined, true);
  return stats;
}

/** Totals shown before an import starts. */
export async function previewHarvest(client: HarvestClient) {
  const me = await client.get<H.User>("/v2/users/me");
  const company = await client.get<H.Company>("/v2/company");
  const paths: [string, string][] = [
    ["Clients", "/v2/clients"], ["Contacts", "/v2/contacts"], ["People", "/v2/users"], ["Tasks", "/v2/tasks"], ["Projects", "/v2/projects"],
    ["Expense categories", "/v2/expense_categories"], ["Invoices", "/v2/invoices"], ["Time entries", "/v2/time_entries"], ["Expenses", "/v2/expenses"],
  ];
  const counts: [string, number][] = [];
  for (const [label, path] of paths) counts.push([label, await client.count(path)]);
  return {
    account: company.name ?? "Harvest account",
    user: `${me.first_name} ${me.last_name}`.trim(),
    isAdmin: Boolean(me.access_roles?.includes("administrator")),
    counts,
  };
}
