"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/authz";
import { syncHolidayEntries } from "@/lib/data/holidays";
import { getSettings } from "@/lib/data/settings";
import { audit } from "@/lib/audit";
import { type FormState, str, num, bool, oneOf, safeError } from "@/lib/form";

const ROLES = ["MEMBER", "ADMIN"] as const;

export async function saveUser(userId: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  let id = userId;
  try {
    const actor = await requireRole("ADMIN");
    const s = await getSettings();
    const email = str(fd, "email", 200).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter a valid email address. It must match their Microsoft 365 sign-in." };
    const data = {
      email,
      firstName: str(fd, "firstName", 100),
      lastName: str(fd, "lastName", 100),
      role: oneOf(fd, "role", ROLES, "MEMBER"),
      isContractor: bool(fd, "isContractor"),
      allowNegativeTimeOff: bool(fd, "allowNegativeTimeOff"),
      autoApproveTimeOff: bool(fd, "autoApproveTimeOff"),
      weeklyCapacityHours: num(fd, "weeklyCapacityHours", { min: 0, max: 168 }) ?? Number(s.defaultCapacityHours),
      defaultHourlyRate: num(fd, "defaultHourlyRate", { min: 0, max: 100000 }),
      costRate: num(fd, "costRate", { min: 0, max: 100000 }),
      timezone: str(fd, "timezone", 60) || s.defaultTimezone,
      province: oneOf(fd, "province", ["AB", "BC"] as const, "AB"),
      isActive: userId ? bool(fd, "isActive") : true,
    };
    if (!data.firstName || !data.lastName) return { error: "First and last name are required." };
    try { new Intl.DateTimeFormat("en", { timeZone: data.timezone }); } catch { return { error: "Unknown time zone." }; }

    if (userId) {
      const before = await db.user.findUniqueOrThrow({ where: { id: userId } });
      // Never leave the company without an active admin.
      if (before.role === "ADMIN" && (data.role !== "ADMIN" || !data.isActive)) {
        const admins = await db.user.count({ where: { role: "ADMIN", isActive: true, id: { not: userId } } });
        if (admins === 0) return { error: "This is the only active administrator. Make someone else an admin first." };
      }
      const after = await db.user.update({ where: { id: userId }, data });
      await audit(actor.id, "update", "User", userId, before, after);
      if (before.isActive !== after.isActive || before.province !== after.province) await syncHolidayEntries(actor.id);
    } else {
      const created = await db.user.create({ data });
      await audit(actor.id, "create", "User", created.id, null, created);
      id = created.id;
    }
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/team");
  redirect(`/team/${id}`);
}
