"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, requireRole } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { getSettings } from "@/lib/data/settings";
import { syncHolidayEntries } from "@/lib/data/holidays";
import { holidaysBetween, leaveData, leftAfter, yearlyLimit } from "@/lib/data/timeoff";
import { leaveHours, leaveYearStart, termOn } from "@/lib/leave";
import { type FormState, str, optStr, optDate, num, safeError } from "@/lib/form";
import { addDays, formatDateShort, parseISODate, todayIn } from "@/lib/time";

/**
 * Sends a request, or changes one. A request still waiting is changed where it is. Approved time off stays booked as it
 * was until its change is approved, so nobody loses their days to a change that gets turned down.
 */
export async function requestTimeOff(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const typeId = str(fd, "typeId", 40);
    const start = str(fd, "startDate", 10);
    const end = str(fd, "endDate", 10) || start;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return { error: "Choose the dates." };
    if (end < start) return { error: "The last day is before the first day." };
    if (end > addDays(start, 366)) return { error: "That's more than a year. Check the dates." };
    const { leaveYearStartMonth: month } = await getSettings();
    if (leaveYearStart(start, month) !== leaveYearStart(end, month)) {
      return { error: `A new leave year starts ${formatDateShort(leaveYearStart(end, month))}. Send one request up to the day before and another from that day.` };
    }

    const type = await db.timeOffType.findUnique({ where: { id: typeId } });
    if (!type?.isActive) return { error: "Choose a type of time off." };

    const today = todayIn(user.timezone), changing = str(fd, "changing", 40);
    const old = changing ? await db.timeOffRequest.findUnique({ where: { id: changing } }) : null;
    if (changing && (!old || old.userId !== user.id)) return { error: "That request wasn't found." };
    if (old && !["PENDING", "APPROVED"].includes(old.status)) return { error: "That request can't be changed any more. Send a new one." };
    // A change to a change still counts against the time off already approved.
    const approved = old?.status === "APPROVED" ? old.id : old?.replacesId ?? null;
    const mine = [old?.id, approved].filter((x) => x != null);

    const data = await leaveData(today, user.id);
    const { terms } = data.inputFor(user.id);
    const { days, hours: usual } = leaveHours({
      start, end, terms, fallbackWeekly: Number(user.weeklyCapacityHours),
      holidays: (await holidaysBetween(start, end)).map((h) => h.date),
    });
    if (days === 0) return { error: "Those dates are all weekends or holidays." };
    const totalHours = num(fd, "totalHours", { min: 0.25 }) ?? usual;
    if (totalHours > days * 24) return { error: "That's more hours than there are in those days." };
    if (totalHours <= 0) return { error: "Enter the hours to use." };

    const overlap = await db.timeOffRequest.findFirst({
      where: { id: { notIn: mine }, AND: [{ OR: [{ replacesId: null }, { replacesId: { notIn: mine } }] }], userId: user.id, status: { in: ["PENDING", "APPROVED"] }, startDate: { lte: parseISODate(end) }, endDate: { gte: parseISODate(start) } },
    });
    if (overlap) return { error: "You already have time off booked that overlaps these dates." };

    const left = leftAfter(data, { ids: mine, userId: user.id, typeId, start, end, hours: totalHours }, await yearlyLimit(user.id, type, start));
    const short = left !== null && left < 0;
    if (type.accrues && short && termOn(terms, start)?.payType === "HOURLY") {
      return { error: `Hourly staff don't earn ${type.name.toLowerCase()} time here. Choose an unpaid type instead.` };
    }
    if (short && !user.allowNegativeTimeOff) {
      return { error: `That's ${-left} hours more than you'll have by ${formatDateShort(end)}. Choose fewer hours or later dates, or ask an administrator to let you go negative.` };
    }
    // Going over always goes to an administrator, who sees the shortfall. So does rewriting time off that has started, which may be on a payroll report.
    const booked = approved ? await db.timeOffRequest.findUnique({ where: { id: approved } }) : null, started = Boolean(booked && booked.startDate <= parseISODate(today));
    const needsReview = booked && user.role === "ADMIN" ? false : short || started || (type.requiresApproval && !user.autoApproveTimeOff);

    const fields = {
      typeId, startDate: parseISODate(start), endDate: parseISODate(end), totalHours, notes: optStr(fd, "notes", 1000),
      status: needsReview ? ("PENDING" as const) : ("APPROVED" as const), reviewedAt: needsReview ? null : new Date(), replacesId: approved,
    };
    const req = await db.$transaction(async (tx) => {
      if (approved) {
        // One change at a time: a newer one takes the place of any still waiting.
        await tx.timeOffRequest.updateMany({ where: { replacesId: approved, status: "PENDING", id: { not: old!.id } }, data: { status: "CANCELLED" } });
        if (!needsReview) await tx.timeOffRequest.update({ where: { id: approved }, data: { status: "CANCELLED" } });
      }
      return old?.status === "PENDING" ? tx.timeOffRequest.update({ where: { id: old.id }, data: fields }) : tx.timeOffRequest.create({ data: { ...fields, userId: user.id } });
    });
    await audit(user.id, old ? "change" : "create", "TimeOffRequest", req.id, old, req);
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

type Result = { ok: boolean; error?: string };

/** People can cancel a pending request, or an approved one that hasn't started. Administrators can cancel any. */
export async function cancelTimeOff(id: string): Promise<Result> {
  const user = await requireUser();
  const r = await db.timeOffRequest.findUnique({ where: { id: z.string().max(40).parse(id) } });
  if (!r || (r.userId !== user.id && user.role !== "ADMIN")) return { ok: false, error: "Not found." };
  const started = r.startDate <= parseISODate(todayIn(user.timezone));
  if (r.status === "APPROVED" && started && user.role !== "ADMIN") return { ok: false, error: "This time off has started. Change its dates instead, or ask an administrator to cancel it." };
  if (!["PENDING", "APPROVED"].includes(r.status)) return { ok: false, error: "Nothing to cancel." };
  await db.timeOffRequest.updateMany({ where: { OR: [{ id }, { replacesId: id, status: "PENDING" }] }, data: { status: "CANCELLED" } });
  await audit(user.id, "cancel", "TimeOffRequest", id, r, { status: "CANCELLED" });
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function reviewTimeOff(id: string, decision: "APPROVED" | "DENIED", note: string): Promise<Result> {
  const actor = await requireRole("ADMIN");
  z.enum(["APPROVED", "DENIED"]).parse(decision);
  const r = await db.timeOffRequest.findUnique({ where: { id: z.string().max(40).parse(id) } });
  if (!r || r.status !== "PENDING") return { ok: false, error: "This request is no longer pending." };
  const reviewNote = z.string().max(1000).parse(note).trim() || null;
  if (decision === "DENIED" && !reviewNote) return { ok: false, error: "Add a short reason." };
  await db.$transaction(async (tx) => {
    await tx.timeOffRequest.update({ where: { id }, data: { status: decision, reviewedById: actor.id, reviewedAt: new Date(), reviewNote } });
    if (decision === "APPROVED" && r.replacesId) await tx.timeOffRequest.updateMany({ where: { id: r.replacesId, status: "APPROVED" }, data: { status: "CANCELLED" } });
  });
  await audit(actor.id, decision === "APPROVED" ? "approve" : "deny", "TimeOffRequest", id, r, { status: decision, reviewNote });
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Admin override of one person's yearly allowance for a type. */
export async function setAllowance(userId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireRole("ADMIN");
    const year = num(fd, "year", { min: 2000, max: 2100 }) ?? Number(leaveYearStart(new Date().toISOString().slice(0, 10), (await getSettings()).leaveYearStartMonth).slice(0, 4));
    const types = await db.timeOffType.findMany({ where: { isActive: true, accrues: false } });
    for (const t of types) {
      const hours = num(fd, `allow.${t.id}`, { min: 0, max: 5000 });
      if (hours === null) {
        await db.timeOffAllowance.deleteMany({ where: { userId, typeId: t.id, year } });
      } else {
        await db.timeOffAllowance.upsert({
          where: { userId_typeId_year: { userId, typeId: t.id, year } },
          update: { hours }, create: { userId, typeId: t.id, year, hours },
        });
      }
    }
    await audit(actor.id, "update", "TimeOffAllowance", userId, null, { year });
  } catch (e) {
    return safeError(e);
  }
  revalidatePath(`/team/${userId}`);
  return { ok: true };
}

/** How someone works from a date: salaried (earns vacation) or hourly (doesn't), their week, and vacation hours a year. */
export async function saveWorkTerm(userId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireRole("ADMIN");
    const effectiveFrom = optDate(fd, "effectiveFrom");
    if (!effectiveFrom) return { error: "Choose the date this starts." };
    const payType = z.enum(["SALARIED", "HOURLY"], { error: "Choose salaried or hourly." }).parse(str(fd, "payType", 10));
    const weeklyHours = num(fd, "weeklyHours", { min: 0, max: 168 });
    if (!weeklyHours) return { error: "Enter the hours a week." };
    const vacationHours = payType === "HOURLY" ? 0 : num(fd, "vacationHours", { min: 0, max: 2000 });
    if (vacationHours === null) return { error: "Enter the vacation hours a year." };
    const key = { userId_effectiveFrom: { userId, effectiveFrom } };
    const before = await db.workTerm.findUnique({ where: key });
    const data = { payType, weeklyHours, vacationHours };
    const after = await db.workTerm.upsert({ where: key, update: data, create: { userId, effectiveFrom, ...data } });
    await audit(actor.id, before ? "update" : "create", "WorkTerm", after.id, before, after);
    await syncHolidayEntries(actor.id);
  } catch (e) {
    return e instanceof z.ZodError ? { error: e.issues[0].message } : safeError(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteWorkTerm(id: string): Promise<Result> {
  const actor = await requireRole("ADMIN");
  const t = await db.workTerm.findUnique({ where: { id: z.string().max(40).parse(id) } });
  if (!t) return { ok: false, error: "Not found." };
  const next = await db.workTerm.findFirst({ where: { userId: t.userId, id: { not: id } }, orderBy: { effectiveFrom: "asc" } });
  const stranded = await db.timeOffAdjustment.count({ where: { userId: t.userId, ...(next ? { date: { lt: next.effectiveFrom } } : {}) } });
  if (stranded > 0) return { ok: false, error: "An opening balance or correction depends on this. Remove that first." };
  await db.workTerm.delete({ where: { id } });
  await audit(actor.id, "delete", "WorkTerm", id, t, null);
  await syncHolidayEntries(actor.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function addAdjustment(userId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireRole("ADMIN");
    const date = optDate(fd, "date");
    const hours = num(fd, "hours", { min: -2000, max: 2000 });
    const note = str(fd, "note", 200);
    if (!date) return { error: "Choose a date." };
    if (!hours) return { error: "Enter the hours to add, or a minus number to take away." };
    if (!note) return { error: "Add a short note, such as Opening balance." };
    const first = await db.workTerm.findFirst({ where: { userId }, orderBy: { effectiveFrom: "asc" } });
    if (!first) return { error: "Add how this person works first." };
    if (date < first.effectiveFrom) return { error: `Balances start ${formatDateShort(first.effectiveFrom.toISOString().slice(0, 10))}. Use that date or later.` };
    const a = await db.timeOffAdjustment.create({ data: { userId, date, hours, note } });
    await audit(actor.id, "create", "TimeOffAdjustment", a.id, null, a);
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteAdjustment(id: string): Promise<Result> {
  const actor = await requireRole("ADMIN");
  const a = await db.timeOffAdjustment.findUnique({ where: { id: z.string().max(40).parse(id) } });
  if (!a) return { ok: false, error: "Not found." };
  await db.timeOffAdjustment.delete({ where: { id } });
  await audit(actor.id, "delete", "TimeOffAdjustment", id, a, null);
  revalidatePath("/", "layout");
  return { ok: true };
}
