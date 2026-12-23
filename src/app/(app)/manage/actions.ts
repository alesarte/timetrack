"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { refreshMileageRate, repriceExpenses } from "@/lib/data/mileage";
import { type FormState, str, optStr, optDate, num, bool, oneOf, safeError } from "@/lib/form";
import { syncHolidayEntries } from "@/lib/data/holidays";
import { standardHolidays } from "@/lib/leave";

const CURRENCIES = ["CAD", "USD", "EUR", "GBP"] as const;

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------
export async function saveClient(clientId: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  let id = clientId;
  try {
    const user = await requireRole("ADMIN");
    const data = {
      name: str(fd, "name", 200),
      currency: oneOf(fd, "currency", CURRENCIES, "CAD"),
      address: optStr(fd, "address", 1000),
      isActive: clientId ? bool(fd, "isActive") : true,
    };
    if (!data.name) return { error: "Client name is required." };
    if (clientId) {
      const before = await db.client.findUniqueOrThrow({ where: { id: clientId } });
      const after = await db.client.update({ where: { id: clientId }, data });
      await audit(user.id, "update", "Client", clientId, before, after);
    } else {
      const created = await db.client.create({ data });
      await audit(user.id, "create", "Client", created.id, null, created);
      id = created.id;
    }
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/manage/clients");
  redirect(clientId ? "/manage/clients" : `/manage/clients/${id}`);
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
// Company settings
// ---------------------------------------------------------------------------
export async function saveSettings(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    const data = {
      companyName: str(fd, "companyName", 200) || "My Company",
      companyAddress: optStr(fd, "companyAddress", 500),
      taxRegistrationNumber: optStr(fd, "taxRegistrationNumber", 50),
      currency: oneOf(fd, "currency", CURRENCIES, "CAD"),
      leaveYearStartMonth: num(fd, "leaveYearStartMonth", { min: 1, max: 12 }) ?? 11,
      firstPayday: optDate(fd, "firstPayday"),
      holidayHoursFrom: optDate(fd, "holidayHoursFrom"),
      weekStartsOn: Number(oneOf(fd, "weekStartsOn", ["0", "1"] as const, "1")),
      timeFormat: oneOf(fd, "timeFormat", ["hours_minutes", "decimal"] as const, "hours_minutes"),
      requireTimesheetApproval: bool(fd, "requireTimesheetApproval"),
      lockApprovedTime: bool(fd, "lockApprovedTime"),
      invoicePrefix: str(fd, "invoicePrefix", 20),
      nextInvoiceNumber: num(fd, "nextInvoiceNumber", { min: 1, max: 99_999_999 }) ?? 1,
      defaultTaxName: str(fd, "defaultTaxName", 30) || "HST",
      defaultTaxPercent: num(fd, "defaultTaxPercent", { min: 0, max: 100 }) ?? 0,
      defaultTax2Name: optStr(fd, "defaultTax2Name", 30),
      defaultTax2Percent: num(fd, "defaultTax2Percent", { min: 0, max: 100 }),
      defaultPaymentTermDays: num(fd, "defaultPaymentTermDays", { min: 0, max: 365 }) ?? 30,
      invoiceFooter: optStr(fd, "invoiceFooter", 2000),
    };
    const before = await db.companySettings.findUnique({ where: { id: 1 } });
    const after = await db.companySettings.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
    await audit(user.id, "update", "CompanySettings", "1", before, after);
    await syncHolidayEntries(user.id);
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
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
  const rows = standardHolidays(year).map((h) => ({ name: h.name, isStatutory: h.statutory, date: new Date(`${h.date}T00:00:00Z`) }));
  const { count } = await db.holiday.createMany({ data: rows, skipDuplicates: true });
  await audit(user.id, "create", "Holiday", String(year), null, { year, added: count });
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
    const h = await db.holiday.create({ data: { date, name, isStatutory: str(fd, "kind", 20) !== "observed" } });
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

export async function setHolidayKind(id: string, statutory: boolean): Promise<{ ok: boolean; error?: string }> {
  const user = await requireRole("ADMIN");
  const before = await db.holiday.findUnique({ where: { id: String(id).slice(0, 40) } });
  if (!before) return { ok: false, error: "Not found." };
  const after = await db.holiday.update({ where: { id: before.id }, data: { isStatutory: statutory === true } });
  await audit(user.id, "update", "Holiday", before.id, before, after);
  await syncHolidayEntries(user.id);
  revalidatePath("/", "layout");
  return { ok: true };
}
