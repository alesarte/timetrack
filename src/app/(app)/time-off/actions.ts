"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, requireRole } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { balances } from "@/lib/data/timeoff";
import { type FormState, str, optStr, num, safeError } from "@/lib/form";
import { countWeekdays, parseISODate } from "@/lib/time";

export async function requestTimeOff(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const typeId = str(fd, "typeId", 40);
    const start = str(fd, "startDate", 10);
    const end = str(fd, "endDate", 10) || start;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return { error: "Choose the dates." };
    if (end < start) return { error: "The last day is before the first day." };
    if (start.slice(0, 4) !== end.slice(0, 4)) return { error: "Split requests that cross New Year into two, one for each year." };

    const type = await db.timeOffType.findUnique({ where: { id: typeId } });
    if (!type?.isActive) return { error: "Choose a type of time off." };

    const days = countWeekdays(start, end);
    if (days === 0) return { error: "Those dates are all on a weekend." };
    const hoursPerDay = num(fd, "hoursPerDay", { min: 0.25, max: 24 }) ?? Number(user.weeklyCapacityHours) / 5;
    const totalHours = Math.round(days * hoursPerDay * 100) / 100;

    const overlap = await db.timeOffRequest.findFirst({
      where: { userId: user.id, status: { in: ["PENDING", "APPROVED"] }, startDate: { lte: parseISODate(end) }, endDate: { gte: parseISODate(start) } },
    });
    if (overlap) return { error: "You already have time off booked that overlaps these dates." };

    const bal = (await balances(user.id, Number(start.slice(0, 4)))).find((b) => b.typeId === typeId);
    if (bal && !bal.unlimited && totalHours > bal.remaining) {
      return { error: `That's ${totalHours} hours but you have ${bal.remaining} hours of ${type.name} left this year.` };
    }

    const req = await db.timeOffRequest.create({
      data: {
        userId: user.id, typeId, startDate: parseISODate(start), endDate: parseISODate(end), totalHours,
        notes: optStr(fd, "notes", 1000),
        status: type.requiresApproval ? "PENDING" : "APPROVED",
        ...(type.requiresApproval ? {} : { reviewedAt: new Date() }),
      },
    });
    await audit(user.id, "create", "TimeOffRequest", req.id, null, req);
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/time-off");
  return { ok: true };
}

type Result = { ok: boolean; error?: string };

/** People can cancel a pending request, or an approved one that hasn't started. */
export async function cancelTimeOff(id: string): Promise<Result> {
  const user = await requireUser();
  const r = await db.timeOffRequest.findUnique({ where: { id: z.string().max(40).parse(id) } });
  if (!r || (r.userId !== user.id && user.role !== "ADMIN")) return { ok: false, error: "Not found." };
  const started = r.startDate <= new Date();
  if (r.status === "APPROVED" && started && user.role !== "ADMIN") return { ok: false, error: "This time off has started. Ask an admin to change it." };
  if (!["PENDING", "APPROVED"].includes(r.status)) return { ok: false, error: "Nothing to cancel." };
  await db.timeOffRequest.update({ where: { id }, data: { status: "CANCELLED" } });
  await audit(user.id, "cancel", "TimeOffRequest", id, r, { status: "CANCELLED" });
  revalidatePath("/time-off");
  return { ok: true };
}

export async function reviewTimeOff(id: string, decision: "APPROVED" | "DENIED", note: string): Promise<Result> {
  const actor = await requireRole("MANAGER");
  z.enum(["APPROVED", "DENIED"]).parse(decision);
  const r = await db.timeOffRequest.findUnique({ where: { id: z.string().max(40).parse(id) } });
  if (!r || r.status !== "PENDING") return { ok: false, error: "This request is no longer pending." };
  if (r.userId === actor.id && actor.role !== "ADMIN") return { ok: false, error: "Someone else must approve your own time off." };
  const reviewNote = z.string().max(1000).parse(note).trim() || null;
  if (decision === "DENIED" && !reviewNote) return { ok: false, error: "Add a short reason." };
  await db.timeOffRequest.update({ where: { id }, data: { status: decision, reviewedById: actor.id, reviewedAt: new Date(), reviewNote } });
  await audit(actor.id, decision === "APPROVED" ? "approve" : "deny", "TimeOffRequest", id, r, { status: decision, reviewNote });
  revalidatePath("/time-off");
  return { ok: true };
}

/** Admin override of one person's yearly allowance for a type. */
export async function setAllowance(userId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireRole("ADMIN");
    const year = num(fd, "year", { min: 2000, max: 2100 }) ?? new Date().getUTCFullYear();
    const types = await db.timeOffType.findMany({ where: { isActive: true } });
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
