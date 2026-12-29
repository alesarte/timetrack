"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { requireRole } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { syncHolidayEntries } from "@/lib/data/holidays";
import { CURRENCY_FORMATS, DATE_FORMATS, NAV_COLORS, NUMBER_FORMATS } from "@/lib/display";
import { bool, num, oneOf, optDate, optStr, safeError, str, type FormState } from "@/lib/form";
import { LABELS, MESSAGES, type LabelKey, type MessageKind } from "@/lib/invoice-text";
import { ROUNDING } from "@/lib/rounding";

const keys = <T extends object>(o: T) => Object.keys(o) as (keyof T & string)[];

async function save(data: Prisma.CompanySettingsUncheckedUpdateInput, actorId: string) {
  const before = await db.companySettings.findUnique({ where: { id: 1 } });
  const after = await db.companySettings.update({ where: { id: 1 }, data });
  await audit(actorId, "update", "CompanySettings", "1", before, after);
}

export async function savePreferences(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    const zone = str(fd, "defaultTimezone", 60);
    try { new Intl.DateTimeFormat("en", { timeZone: zone }); } catch { return { error: "Unknown time zone." }; }
    const roundMinutes = num(fd, "roundMinutes") ?? 0;
    if (!ROUNDING.includes(roundMinutes)) return { error: "Choose how to round time." };
    const data = {
      companyName: str(fd, "companyName", 200) || "My Company",
      defaultTimezone: zone,
      defaultCapacityHours: num(fd, "defaultCapacityHours", { min: 0, max: 168 }) ?? 35,
      fiscalYearStartMonth: num(fd, "fiscalYearStartMonth", { min: 1, max: 12 }) ?? 11,
      weekStartsOn: Number(oneOf(fd, "weekStartsOn", ["0", "1"] as const, "1")),
      currency: oneOf(fd, "currency", ["CAD", "USD", "EUR", "GBP"] as const, "CAD"),
      dateFormat: oneOf(fd, "dateFormat", keys(DATE_FORMATS), "words"), clock24: str(fd, "clock24", 5) === "24",
      timeFormat: oneOf(fd, "timeFormat", ["hours_minutes", "decimal"] as const, "hours_minutes"),
      currencyFormat: oneOf(fd, "currencyFormat", keys(CURRENCY_FORMATS), "before"), numberFormat: oneOf(fd, "numberFormat", keys(NUMBER_FORMATS), "comma"),
      navColor: oneOf(fd, "navColor", keys(NAV_COLORS), "tarn"),
      requireTimesheetApproval: bool(fd, "requireTimesheetApproval"), lockApprovedTime: bool(fd, "lockApprovedTime"), managerSelfApproval: bool(fd, "managerSelfApproval"),
      requireNotes: bool(fd, "requireNotes"), roundMinutes, roundUp: bool(fd, "roundUp"),
      deadlineEvery: oneOf(fd, "deadlineEvery", ["month", "week"] as const, "month"), deadlineHour: num(fd, "deadlineHour", { min: 0, max: 23 }) ?? 17,
      autoLock: bool(fd, "autoLock"), lockAfterDays: num(fd, "lockAfterDays", { min: 0, max: 60 }) ?? 0, autoSubmit: bool(fd, "autoLock") && bool(fd, "autoSubmit"),
      remind: bool(fd, "remind"), remindBeforeHours: num(fd, "remindBeforeHours", { min: 1, max: 168 }) ?? 24, remindAfterHours: num(fd, "remindAfterHours", { min: 1, max: 168 }) ?? 24,
      remindWho: oneOf(fd, "remindWho", ["unsubmitted", "capacity"] as const, "unsubmitted"), remindPercent: num(fd, "remindPercent", { min: 1, max: 100 }) ?? 50,
      remindEmail: bool(fd, "remindEmail"), remindInApp: bool(fd, "remindInApp"),
      allowReimbursement: bool(fd, "allowReimbursement"), notesForManagers: bool(fd, "notesForManagers"), budgetBillableOnly: str(fd, "budgetBillableOnly", 10) === "billable",
      leaveYearStartMonth: num(fd, "leaveYearStartMonth", { min: 1, max: 12 }) ?? 11, firstPayday: optDate(fd, "firstPayday"), holidayHoursFrom: optDate(fd, "holidayHoursFrom"),
    };
    if (data.remind && !data.remindEmail && !data.remindInApp) return { error: "Choose where reminders appear: by email, in Timetrack or both." };
    if (data.remind && data.remindEmail && !(await db.companySettings.findUnique({ where: { id: 1 } }))?.mailFrom) return { error: "Add the mailbox to send from under Connections before turning on email reminders." };
    if (![data.deadlineHour, data.lockAfterDays, data.remindBeforeHours, data.remindAfterHours, data.remindPercent].every(Number.isInteger)) return { error: "Use whole numbers for the deadline and reminders." };
    await save(data, user.id);
    await syncHolidayEntries(user.id);
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function saveInvoiceSettings(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    // Only wording that differs from the standard is kept, so later improvements to the standard still arrive.
    const labels = Object.fromEntries((Object.keys(LABELS) as LabelKey[]).flatMap((k) => { const v = str(fd, `label.${k}`, 60); return v && v !== LABELS[k] ? [[k, v]] : []; }));
    const lines = (v: string) => v.replace(/\r\n/g, "\n");
    const messages = Object.fromEntries((Object.keys(MESSAGES) as MessageKind[]).flatMap((k) => {
      const subject = str(fd, `subject.${k}`, 300), body = lines(str(fd, `body.${k}`, 10_000));
      return (subject && subject !== MESSAGES[k].subject) || (body && body !== MESSAGES[k].body) ? [[k, { subject, body }]] : [];
    }));
    await save({
      companyAddress: optStr(fd, "companyAddress", 500), taxRegistrationNumber: optStr(fd, "taxRegistrationNumber", 50),
      invoicePrefix: str(fd, "invoicePrefix", 20), nextInvoiceNumber: num(fd, "nextInvoiceNumber", { min: 1, max: 99_999_999 }) ?? 1,
      defaultPaymentTermDays: num(fd, "defaultPaymentTermDays", { min: 0, max: 365 }) ?? 30,
      defaultTaxName: str(fd, "defaultTaxName", 30) || "GST", defaultTaxPercent: num(fd, "defaultTaxPercent", { min: 0, max: 100 }) ?? 0,
      defaultTax2Name: optStr(fd, "defaultTax2Name", 30), defaultTax2Percent: num(fd, "defaultTax2Percent", { min: 0, max: 100 }),
      invoiceSubject: optStr(fd, "invoiceSubject", 300), invoiceFooter: optStr(fd, "invoiceFooter", 2000),
      showTotalHours: bool(fd, "showTotalHours"), invoiceApprovalWarnings: bool(fd, "invoiceApprovalWarnings"), keepInvoicedOnDelete: bool(fd, "keepInvoicedOnDelete"),
      invoiceLabels: Object.keys(labels).length ? labels : Prisma.DbNull, invoiceMessages: Object.keys(messages).length ? messages : Prisma.DbNull,
    }, user.id);
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Who approves each person's timesheets. */
export async function saveManagers(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    const people = await db.user.findMany({ where: { isActive: true }, select: { id: true, managerId: true } });
    const active = new Set(people.map((p) => p.id)), before: Record<string, string | null> = {}, after: Record<string, string | null> = {};
    for (const p of people) {
      if (!fd.has(`manager.${p.id}`)) continue;
      const managerId = optStr(fd, `manager.${p.id}`, 40);
      if (managerId && !active.has(managerId)) return { error: "Choose managers from the active team." };
      if (managerId === p.id) return { error: "Nobody can be their own manager." };
      if (managerId !== p.managerId) { before[p.id] = p.managerId; after[p.id] = managerId; }
    }
    await db.$transaction(Object.entries(after).map(([id, managerId]) => db.user.update({ where: { id }, data: { managerId } })));
    if (Object.keys(after).length) await audit(user.id, "update", "Managers", null, before, after);
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}
