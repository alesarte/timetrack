"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { requireRole } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { safeError, str } from "@/lib/form";
import { syncHolidayEntries } from "@/lib/data/holidays";
import { findPerson, parseSetup } from "@/lib/setup";
import { PROVINCES, statutoryProvinces } from "@/lib/leave";
import { formatDateShort, parseISODate } from "@/lib/time";

export type SetupRow = { line: number; text: string; state: "add" | "change" | "same" | "problem" };
export type SetupState = { error?: string; rows?: SetupRow[]; text?: string; done?: boolean } | undefined;

type Tx = Prisma.TransactionClient;
const day = (d: string) => `${formatDateShort(d)}, ${d.slice(0, 4)}`;

/** Works out what each line would do, and does it when `save` is on. Lines already in place change nothing. */
async function run(tx: Tx, text: string, save: boolean, reviewerId: string): Promise<SetupRow[]> {
  const people = await tx.user.findMany({ where: { isActive: true } });
  const types = await tx.timeOffType.findMany();
  const parsed = parseSetup(text);
  const starts = new Map<string, string>(); // the first work date each person will have, including lines in this file
  for (const t of await tx.workTerm.findMany({ orderBy: { effectiveFrom: "desc" } })) starts.set(t.userId, t.effectiveFrom.toISOString().slice(0, 10));
  for (const { item } of parsed) if (item?.kind === "work") {
    const p = findPerson(item.person, people);
    if (p && (starts.get(p.id) ?? "9999") > item.date) starts.set(p.id, item.date);
  }

  const rows: SetupRow[] = [];
  for (const { line, item, error } of parsed) {
    const add = (state: SetupRow["state"], t: string) => rows.push({ line, state, text: t });
    if (!item) { add("problem", error!); continue; }
    if (item.kind === "payday") {
      const s = await tx.companySettings.findUnique({ where: { id: 1 } }), now = s?.firstPayday?.toISOString().slice(0, 10);
      add(now === item.date ? "same" : now ? "change" : "add", `First payday: ${day(item.date)}`);
      if (save && now !== item.date) await tx.companySettings.upsert({ where: { id: 1 }, update: { firstPayday: parseISODate(item.date) }, create: { id: 1, firstPayday: parseISODate(item.date) } });
      continue;
    }
    if (item.kind === "holiday") {
      const h = await tx.holiday.findUnique({ where: { date: parseISODate(item.date) } });
      add(h ? "same" : "add", `Holiday: ${h?.name ?? item.name}, ${day(item.date)}`);
      if (save && !h) await tx.holiday.create({ data: { date: parseISODate(item.date), name: item.name, isStatutory: item.statutory, statutoryIn: item.statutory ? statutoryProvinces(item.name) : [] } });
      continue;
    }
    const p = findPerson(item.person, people);
    if (!p) { add("problem", `No active person matches “${item.person}”.`); continue; }
    const who = `${p.firstName} ${p.lastName}`;
    if (item.kind === "negative") {
      add(p.allowNegativeTimeOff ? "same" : "add", `${who} can go below zero`);
      if (save) await tx.user.update({ where: { id: p.id }, data: { allowNegativeTimeOff: true } });
    } else if (item.kind === "province") {
      add(p.province === item.province ? "same" : "change", `${who} works in ${PROVINCES[item.province]}`);
      if (save && p.province !== item.province) await tx.user.update({ where: { id: p.id }, data: { province: item.province } });
    } else if (item.kind === "work") {
      const vacationHours = item.payType === "HOURLY" ? 0 : item.yearly;
      const key = { userId_effectiveFrom: { userId: p.id, effectiveFrom: parseISODate(item.date) } };
      const t = await tx.workTerm.findUnique({ where: key });
      const same = t && t.payType === item.payType && Number(t.weeklyHours) === item.weekly && Number(t.vacationHours) === vacationHours;
      add(same ? "same" : t ? "change" : "add", `${who}: ${item.payType === "HOURLY" ? "hourly" : "salaried"}, ${item.weekly} hours a week${vacationHours ? `, ${vacationHours} vacation hours a year` : ""}, from ${day(item.date)}`);
      const data = { payType: item.payType, weeklyHours: item.weekly, vacationHours };
      if (save && !same) await tx.workTerm.upsert({ where: key, update: data, create: { userId: p.id, effectiveFrom: parseISODate(item.date), ...data } });
    } else if (item.kind === "opening") {
      if ((starts.get(p.id) ?? "9999") > item.date) { add("problem", `${who} needs a “work” line starting ${day(item.date)} or earlier before a balance.`); continue; }
      // One opening balance a day: a corrected file changes it instead of adding a second.
      const a = await tx.timeOffAdjustment.findFirst({ where: { userId: p.id, date: parseISODate(item.date), note: item.note } });
      const same = a && Number(a.hours) === item.hours;
      add(same ? "same" : a ? "change" : "add", `${who}: ${item.note}, ${item.hours} hours on ${day(item.date)}`);
      if (save && !same) {
        if (a) await tx.timeOffAdjustment.update({ where: { id: a.id }, data: { hours: item.hours } });
        else await tx.timeOffAdjustment.create({ data: { userId: p.id, date: parseISODate(item.date), hours: item.hours, note: item.note } });
      }
    } else {
      const type = types.find((t) => t.name.toLowerCase() === item.type.toLowerCase());
      if (!type) { add("problem", `There is no time off type called “${item.type}”.`); continue; }
      const clash = await tx.timeOffRequest.findFirst({ where: { userId: p.id, status: { in: ["APPROVED", "PENDING"] }, startDate: { lte: parseISODate(item.end) }, endDate: { gte: parseISODate(item.start) } } });
      const range = item.start === item.end ? day(item.start) : `${formatDateShort(item.start)} to ${day(item.end)}`;
      add(clash ? "same" : "add", `${who}: ${type.name}, ${range}, ${item.hours} hours${clash ? " (time off is already recorded on these dates)" : ""}`);
      if (save && !clash) await tx.timeOffRequest.create({ data: { userId: p.id, typeId: type.id, startDate: parseISODate(item.start), endDate: parseISODate(item.end), totalHours: item.hours, notes: "Added from the setup file", status: "APPROVED", reviewedById: reviewerId, reviewedAt: new Date() } });
    }
  }
  return rows;
}

export async function setupTimeOff(_prev: SetupState, fd: FormData): Promise<SetupState> {
  try {
    const user = await requireRole("ADMIN");
    const text = str(fd, "text", 100_000).replace(/\r\n?/g, "\n"), save = fd.get("save") === "1";
    if (!text) return { error: "Choose a file or paste the lines first." };
    const check = await db.$transaction((tx) => run(tx, text, false, user.id), { timeout: 30_000 });
    if (!save || check.some((r) => r.state === "problem")) return { rows: check, text };
    const rows = await db.$transaction((tx) => run(tx, text, true, user.id), { timeout: 30_000 });
    await audit(user.id, "setup", "TimeOff", null, null, { added: rows.filter((r) => r.state === "add").length, changed: rows.filter((r) => r.state === "change").length });
    await syncHolidayEntries(user.id);
    revalidatePath("/", "layout");
    return { rows, text, done: true };
  } catch (e) {
    return safeError(e);
  }
}
