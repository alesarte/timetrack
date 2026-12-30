"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { departmentName } from "@/lib/data/clients";
import { refreshMileageRate, repriceExpenses } from "@/lib/data/mileage";
import { type FormState, str, optStr, optDate, num, bool, oneOf, safeError } from "@/lib/form";
import { addYear, syncHolidayEntries } from "@/lib/data/holidays";
import { PROVINCES, isProvince } from "@/lib/leave";

const CURRENCIES = ["CAD", "USD", "EUR", "GBP"] as const;

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------
export async function saveClient(clientId: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  let id = clientId;
  try {
    const user = await requireRole("ADMIN");
    const parentId = optStr(fd, "parentId", 40), department = parentId ? optStr(fd, "department", 100) : null;
    const parent = parentId ? await db.client.findUnique({ where: { id: parentId } }) : null;
    if (parentId) {
      if (!parent || parent.parentId || parentId === clientId) return { error: "Choose the client this department belongs to." };
      if (!department) return { error: "Department name is required." };
      if (clientId && (await db.client.count({ where: { parentId: clientId } }))) return { error: "This client has departments of its own, so it can't be a department." };
      if (await db.client.count({ where: { parentId, department: { equals: department, mode: "insensitive" }, ...(clientId ? { id: { not: clientId } } : {}) } })) return { error: `${parent.name} already has a department called ${department}.` };
    }
    const data = {
      name: parent ? departmentName(parent.name, department!) : str(fd, "name", 200), parentId, department,
      currency: oneOf(fd, "currency", CURRENCIES, "CAD"),
      address: optStr(fd, "address", 1000),
      allowAi: bool(fd, "allowAi"),
      disbursementPercent: num(fd, "disbursementPercent", { min: 0, max: 100 }),
      isActive: clientId ? bool(fd, "isActive") : true,
    };
    if (!data.name) return { error: "Client name is required." };
    if (clientId) {
      const before = await db.client.findUniqueOrThrow({ where: { id: clientId } });
      const departments = await db.client.findMany({ where: { parentId: clientId } });
      if (before.isActive && !data.isActive && departments.some((d) => d.isActive)) return { error: "Archive this client's departments first." };
      if (data.isActive && parent && !parent.isActive) return { error: `${parent.name} is archived. Restore it first.` };
      // Moved out to be a client of its own, it keeps what it was using from its old one.
      const old = before.parentId && !parentId ? await db.client.findUnique({ where: { id: before.parentId } }) : null;
      if (old) { data.address ??= old.address; data.disbursementPercent ??= old.disbursementPercent === null ? null : Number(old.disbursementPercent); }
      const after = await db.$transaction(async (tx) => {
        if (old && !(await tx.clientTask.count({ where: { clientId } }))) await tx.clientTask.createMany({ data: (await tx.clientTask.findMany({ where: { clientId: old.id } })).map((t) => ({ clientId, taskId: t.taskId })) });
        for (const d of departments) await tx.client.update({ where: { id: d.id }, data: { name: departmentName(data.name, d.department ?? d.name) } });
        return tx.client.update({ where: { id: clientId }, data });
      });
      await audit(user.id, "update", "Client", clientId, before, after);
    } else {
      const created = await db.client.create({ data });
      await audit(user.id, "create", "Client", created.id, null, created);
      id = created.id;
    }
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/", "layout");
  redirect(clientId ? "/manage/clients" : `/manage/clients/${id}`);
}

/** Adds a department to a client: a new one, or a client already here, which keeps its projects, contacts and invoices. */
export async function addDepartment(parentId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    const department = str(fd, "department", 100), existing = optStr(fd, "existing", 40);
    const parent = await db.client.findUniqueOrThrow({ where: { id: parentId } });
    if (!department) return { error: "Name the department." };
    if (parent.parentId) return { error: "A department can't have departments of its own." };
    if (await db.client.count({ where: { parentId, department: { equals: department, mode: "insensitive" } } })) return { error: `There is already a department called ${department}.` };
    const data = { parentId, department, name: departmentName(parent.name, department) };
    if (existing) {
      const before = await db.client.findUniqueOrThrow({ where: { id: existing }, include: { _count: { select: { departments: true } } } });
      if (before.id === parentId || before.parentId || before._count.departments) return { error: "That client can't be made a department." };
      const after = await db.client.update({ where: { id: existing }, data });
      await audit(user.id, "update", "Client", existing, before, after);
    } else {
      const made = await db.client.create({ data: { ...data, currency: parent.currency, allowAi: parent.allowAi } });
      await audit(user.id, "create", "Client", made.id, null, made);
    }
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Moves projects here from the same client or its other departments. Invoices already made stay where they are. */
export async function moveProjects(clientId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    const client = await db.client.findUniqueOrThrow({ where: { id: clientId } }), family = client.parentId ?? client.id;
    const ids = fd.getAll("projectIds").map((x) => String(x).slice(0, 40)).slice(0, 1000);
    const projects = await db.project.findMany({ where: { id: { in: ids }, clientId: { not: clientId }, client: { OR: [{ id: family }, { parentId: family }] } }, include: { client: true } });
    if (!projects.length) return { error: "Choose at least one project." };
    const other = projects.find((p) => p.client.currency !== client.currency);
    if (other) return { error: `${other.name} is billed in ${other.client.currency}, and this is billed in ${client.currency}.` };
    await db.project.updateMany({ where: { id: { in: projects.map((p) => p.id) } }, data: { clientId, keepSettings: true } });
    await audit(user.id, "move_projects", "Client", clientId, { from: Object.fromEntries(projects.map((p) => [p.id, p.clientId])) }, { clientId });
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

const text = z.string().transform((x) => x.replace(/\s+/g, " ").trim()).pipe(z.string().min(1, "Every department needs a name.").max(100));
const Organize = z.object({
  departments: z.array(text).max(100),
  joining: z.array(z.object({ id: z.string().max(40), department: text })).max(100),
  moves: z.array(z.object({ id: z.string().max(40), /** A department, the client, or a new one as "new:" and its name. */ to: z.string().max(110) })).max(2000),
});

/** Sets out a client's departments: starts new ones, brings other clients in, and moves projects between them. All of it happens, or none. */
export async function organizeClient(clientId: string, input: z.input<typeof Organize>): Promise<{ error?: string }> {
  try {
    const user = await requireRole("ADMIN"), read = Organize.safeParse(input);
    if (!read.success) return { error: read.error.issues[0].message };
    const plan = read.data;
    await db.$transaction(async (tx) => {
      const client = await tx.client.findUniqueOrThrow({ where: { id: clientId }, include: { departments: true } });
      if (client.parentId) throw new Error("A department can't have departments of its own.");
      const names = [...client.departments.map((d) => d.department ?? d.name), ...plan.departments, ...plan.joining.map((j) => j.department)].map((n) => n.toLowerCase());
      const twice = names.find((n, i) => names.indexOf(n) !== i);
      if (twice) throw new Error(`Two departments can't both be called ${twice}.`);
      const places = new Map([client, ...client.departments].map((c) => [c.id, { id: c.id, currency: c.currency }]));
      for (const department of plan.departments) {
        const made = await tx.client.create({ data: { parentId: clientId, department, name: departmentName(client.name, department), currency: client.currency, allowAi: client.allowAi } });
        places.set(`new:${department}`, made);
      }
      const before = await tx.client.findMany({ where: { id: { in: plan.joining.map((j) => j.id) } }, include: { _count: { select: { departments: true } } } });
      for (const j of plan.joining) {
        const c = before.find((x) => x.id === j.id);
        if (!c || c.id === clientId || c.parentId || c._count.departments) throw new Error(`${c?.name ?? "That client"} can't be made a department.`);
        places.set(c.id, await tx.client.update({ where: { id: c.id }, data: { parentId: clientId, department: j.department, name: departmentName(client.name, j.department) } }));
      }
      const projects = await tx.project.findMany({ where: { id: { in: plan.moves.map((m) => m.id) }, client: { OR: [{ id: clientId }, { parentId: clientId }] } }, include: { client: true } });
      for (const m of plan.moves) {
        const project = projects.find((x) => x.id === m.id), to = places.get(m.to);
        if (!project || !to) throw new Error("A project or department here has changed. Reload the page and try again.");
        if (project.client.currency !== to.currency) throw new Error(`${project.name} is billed in ${project.client.currency}, and that department is billed in ${to.currency}.`);
        // Kept as set here if projects are brought in from Harvest again.
        await tx.project.update({ where: { id: m.id }, data: { clientId: to.id, keepSettings: true } });
      }
      await audit(user.id, "organize", "Client", clientId, { clients: Object.fromEntries(before.map((c) => [c.id, c.name])), projects: Object.fromEntries(projects.map((x) => [x.id, x.clientId])) }, plan);
    }, { timeout: 60_000 });
  } catch (e) {
    return { error: safeError(e)?.error ?? "That didn't save. Please try again." };
  }
  revalidatePath("/", "layout");
  return {};
}

/** Sets the tasks a client's new projects start with, and can put them on its current projects too. */
export async function saveStandardTasks(clientId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    const client = await db.client.findUniqueOrThrow({ where: { id: clientId } });
    const names = [...new Map(str(fd, "tasks", 5000).split(/\n/).map((x) => x.replace(/\s+/g, " ").trim().slice(0, 200)).filter(Boolean).map((x) => [x.toLowerCase(), x])).values()];
    if (names.length > 50) return { error: "Use 50 tasks or fewer." };
    const apply = bool(fd, "apply") && names.length > 0;
    await db.$transaction(async (tx) => {
      const tasks = [];
      for (const name of names) {
        const found = await tx.task.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
        if (found?.clientId && found.clientId !== clientId && found.clientId !== client.parentId) throw new Error(`“${found.name}” is set to be used by another client only. Change it under Tasks, or use another name.`);
        tasks.push(found ? (found.isActive ? found : await tx.task.update({ where: { id: found.id }, data: { isActive: true } })) : await tx.task.create({ data: { name } }));
      }
      await tx.clientTask.deleteMany({ where: { clientId } });
      await tx.clientTask.createMany({ data: tasks.map((t) => ({ clientId, taskId: t.id })) });
      const changed: string[] = [];
      if (apply) {
        const projects = await tx.project.findMany({ where: { isActive: true, client: { OR: [{ id: clientId }, { parentId: clientId, standardTasks: { none: {} } }] } }, include: { tasks: true } });
        for (const p of projects) {
          // A project billed by task needs a rate for each one, or its time would be worth nothing.
          const bare = p.isBillable && p.billBy === "TASKS" ? tasks.find((t) => t.defaultIsBillable && !t.defaultHourlyRate && !p.tasks.find((x) => x.taskId === t.id)?.hourlyRate) : null;
          if (bare) throw new Error(`${p.name} is billed by task, and “${bare.name}” has no hourly rate. Give the task a default rate under Tasks, or change how the project is billed, then try again. Nothing was changed.`);
          for (const t of tasks) await tx.projectTask.upsert({ where: { projectId_taskId: { projectId: p.id, taskId: t.id } }, update: { isActive: true }, create: { projectId: p.id, taskId: t.id, isBillable: t.defaultIsBillable } });
          await tx.projectTask.updateMany({ where: { projectId: p.id, taskId: { notIn: tasks.map((t) => t.id) } }, data: { isActive: false } });
          await tx.project.update({ where: { id: p.id }, data: { keepSettings: true } });
          changed.push(p.id);
        }
      }
      await audit(user.id, "standard_tasks", "Client", clientId, null, { tasks: names, projects: changed });
    }, { timeout: 60_000 });
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function addContact(clientId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    const firstName = str(fd, "firstName", 100);
    if (!firstName) return { error: "First name is required." };
    const email = optStr(fd, "email", 200);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "That email address doesn't look right." };
    const c = await db.clientContact.create({
      data: { clientId, firstName, lastName: optStr(fd, "lastName", 100), email, phone: optStr(fd, "phone", 50), title: optStr(fd, "title", 100) },
    });
    await audit(user.id, "create", "ClientContact", c.id, null, c);
  } catch (e) {
    return safeError(e);
  }
  revalidatePath(`/manage/clients/${clientId}`);
  return { ok: true };
}

export async function deleteContact(contactId: string) {
  const user = await requireRole("ADMIN");
  const c = await db.clientContact.delete({ where: { id: contactId } });
  await audit(user.id, "delete", "ClientContact", contactId, c, null);
  revalidatePath(`/manage/clients/${c.clientId}`);
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------
export async function saveTask(taskId: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    const data = {
      name: str(fd, "name", 200),
      defaultIsBillable: bool(fd, "defaultIsBillable"),
      defaultHourlyRate: num(fd, "defaultHourlyRate", { min: 0, max: 100000 }),
      isDefault: bool(fd, "isDefault"),
      clientId: optStr(fd, "clientId", 40),
      isActive: taskId ? bool(fd, "isActive") : true,
    };
    if (!data.name) return { error: "Task name is required." };
    if (taskId) {
      const before = await db.task.findUniqueOrThrow({ where: { id: taskId } });
      const after = await db.task.update({ where: { id: taskId }, data });
      await audit(user.id, "update", "Task", taskId, before, after);
    } else {
      const created = await db.task.create({ data });
      await audit(user.id, "create", "Task", created.id, null, created);
    }
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/manage/tasks");
  redirect("/manage/tasks");
}

// ---------------------------------------------------------------------------
// Expense categories
// ---------------------------------------------------------------------------
export async function saveExpenseCategory(id: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    const unitPrice = num(fd, "unitPrice", { min: 0, max: 100000 });
    const data = {
      name: str(fd, "name", 100),
      unitName: unitPrice ? optStr(fd, "unitName", 30) ?? "unit" : null,
      unitPrice,
      followsCra: Boolean(unitPrice) && bool(fd, "followsCra"),
      isActive: id ? bool(fd, "isActive") : true,
    };
    if (!data.name) return { error: "Name is required." };
    const before = id ? await db.expenseCategory.findUnique({ where: { id } }) : null;
    const after = id ? await db.expenseCategory.update({ where: { id }, data }) : await db.expenseCategory.create({ data });
    await audit(user.id, id ? "update" : "create", "ExpenseCategory", after.id, before, after);
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/manage/expense-categories");
  return { ok: true };
}

/** Adds a price that applies from a date. Expenses not yet approved or invoiced are re-priced. */
export async function addExpenseRate(categoryId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    const startsOn = optDate(fd, "startsOn"), unitPrice = num(fd, "unitPrice", { min: 0, max: 100000 });
    const tierUnits = num(fd, "tierUnits", { min: 1, max: 1e7 }), priceAfter = num(fd, "priceAfter", { min: 0, max: 100000 });
    if (!startsOn || unitPrice === null) return { error: "Enter the date and the rate." };
    if ((tierUnits === null) !== (priceAfter === null)) return { error: "Enter both the yearly limit and the rate after it, or neither." };
    const data = { unitPrice, tierUnits, priceAfter, source: null };
    const after = await db.expenseRate.upsert({ where: { categoryId_startsOn: { categoryId, startsOn } }, update: data, create: { categoryId, startsOn, ...data } });
    await repriceExpenses(categoryId);
    await audit(user.id, "update", "ExpenseRate", after.id, null, after);
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/manage/expense-categories");
  return { ok: true };
}

export async function removeExpenseRate(id: string): Promise<void> {
  const user = await requireRole("ADMIN");
  const gone = await db.expenseRate.delete({ where: { id: String(id) } });
  await repriceExpenses(gone.categoryId);
  await audit(user.id, "delete", "ExpenseRate", id, gone, null);
  revalidatePath("/manage/expense-categories");
}

export async function checkCraRate(): Promise<FormState> {
  try {
    await requireRole("ADMIN");
    const r = await refreshMileageRate({ force: true });
    if (r === "unreachable") return { error: "The CRA site couldn't be reached. Try again later, or add the rate below." };
    if (r === "not published") return { error: "The CRA page doesn't clearly state this year's rates yet. Timetrack will keep looking, or you can add them by hand." };
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/manage/expense-categories");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Time off types
// ---------------------------------------------------------------------------
export async function saveTimeOffType(id: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    const data = {
      name: str(fd, "name", 100),
      isPaid: bool(fd, "isPaid"),
      requiresApproval: bool(fd, "requiresApproval"),
      defaultAnnualHours: num(fd, "defaultAnnualHours", { min: 0, max: 5000 }) ?? 0,
      isActive: id ? bool(fd, "isActive") : true,
      accrues: bool(fd, "accrues"),
      carryoverDays: bool(fd, "accrues") ? num(fd, "carryoverDays", { min: 0, max: 260 }) : null,
    };
    if (!data.name) return { error: "Name is required." };
    if (data.accrues && data.isActive) {
      const other = await db.timeOffType.findFirst({ where: { accrues: true, isActive: true, ...(id ? { id: { not: id } } : {}) } });
      if (other) return { error: `${other.name} is already the type people earn. Only one type can be earned.` };
    }
    const before = id ? await db.timeOffType.findUnique({ where: { id } }) : null;
    const after = id ? await db.timeOffType.update({ where: { id }, data }) : await db.timeOffType.create({ data });
    await audit(user.id, id ? "update" : "create", "TimeOffType", after.id, before, after);
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/manage/time-off-types");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Holidays
// ---------------------------------------------------------------------------
export async function addStandardHolidays(year: number): Promise<{ ok: boolean; error?: string }> {
  const user = await requireRole("ADMIN");
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return { ok: false, error: "Choose a year." };
  await addYear(year, user.id);
  await syncHolidayEntries(user.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function addHoliday(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    const date = optDate(fd, "date");
    const name = str(fd, "name", 100);
    if (!date || !name) return { error: "Enter a date and a name." };
    if (await db.holiday.findUnique({ where: { date } })) return { error: "There is already a holiday on that date." };
    const statutoryIn = Object.keys(PROVINCES).filter((p) => bool(fd, `in${p}`));
    const h = await db.holiday.create({ data: { date, name, statutoryIn, isStatutory: statutoryIn.length > 0 } });
    await audit(user.id, "create", "Holiday", h.id, null, h);
    await syncHolidayEntries(user.id);
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteHoliday(id: string): Promise<{ ok: boolean; error?: string }> {
  const user = await requireRole("ADMIN");
  const h = await db.holiday.findUnique({ where: { id: String(id).slice(0, 40) } });
  if (!h) return { ok: false, error: "Not found." };
  const used = await db.timeEntry.count({ where: { holidayId: h.id, status: { in: ["SUBMITTED", "APPROVED"] } } });
  if (used) return { ok: false, error: `${h.name} is in ${used} submitted or approved timesheet${used === 1 ? "" : "s"}. Reject or reopen ${used === 1 ? "that week" : "those weeks"} first.` };
  await db.$transaction([
    db.timeEntry.deleteMany({ where: { holidayId: h.id, status: { in: ["UNSUBMITTED", "REJECTED"] } } }),
    db.holiday.delete({ where: { id: h.id } }),
  ]);
  await audit(user.id, "delete", "Holiday", h.id, h, null);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function setHolidayProvinces(id: string, provinces: string[]): Promise<{ ok: boolean; error?: string }> {
  const user = await requireRole("ADMIN");
  const statutoryIn = [...new Set(provinces)].filter((p) => typeof p === "string" && isProvince(p)).sort();
  const before = await db.holiday.findUnique({ where: { id: String(id).slice(0, 40) } });
  if (!before) return { ok: false, error: "Not found." };
  const after = await db.holiday.update({ where: { id: before.id }, data: { statutoryIn, isStatutory: statutoryIn.length > 0 } });
  await audit(user.id, "update", "Holiday", before.id, before, after);
  await syncHolidayEntries(user.id);
  revalidatePath("/", "layout");
  return { ok: true };
}
