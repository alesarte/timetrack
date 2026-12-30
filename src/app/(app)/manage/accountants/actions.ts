"use server";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/authz";
import { db } from "@/lib/db";
import { safeError, str, type FormState } from "@/lib/form";
import { getSettings } from "@/lib/data/settings";

export async function addAccountant(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireRole("ADMIN"), name = str(fd, "name", 100), email = str(fd, "email", 200).toLowerCase();
    if (!name) return { error: "Enter their name." };
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter a valid email address. It must match their Microsoft 365 sign-in." };
    // Someone on the team signs in as themselves, so the same address can't be both.
    if (await db.user.findFirst({ where: { email, isActive: true } })) return { error: "That address belongs to someone on the team. Make them inactive in Team first." };
    if (await db.accountant.findUnique({ where: { email } })) return { error: "That address is already on the list." };
    const a = await db.accountant.create({ data: { name, email, timezone: (await getSettings()).defaultTimezone } });
    await audit(actor.id, "create", "Accountant", a.id, null, a);
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/manage/accountants");
  return { ok: true };
}

export async function setAccountantActive(id: string, isActive: boolean) {
  const actor = await requireRole("ADMIN");
  await db.accountant.update({ where: { id }, data: { isActive } });
  await audit(actor.id, "update", "Accountant", id, { isActive: !isActive }, { isActive });
  revalidatePath("/manage/accountants");
}
