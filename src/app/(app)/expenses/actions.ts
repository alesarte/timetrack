"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser, canActOnEntry } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { getSettings } from "@/lib/data/settings";
import { type FormState, str, optStr, num, bool, safeError } from "@/lib/form";
import { assertUnlocked } from "@/lib/data/submissions";
import { parseISODate, toISODate } from "@/lib/time";
import { costOf, rateOn } from "@/lib/mileage";
import { refreshMileageRate, repriceExpenses, toRate } from "@/lib/data/mileage";
import { saveReceipt, deleteReceipt } from "@/lib/storage";

async function assertEditable(actor: { role: string }, e: { status: string; invoiceId: string | null; userId: string; spentDate: Date }) {
  const settings = await getSettings();
  if (e.invoiceId) throw new Error("This expense has been invoiced and is locked.");
  if (e.status === "SUBMITTED") throw new Error("This expense is submitted for approval.");
  if (e.status === "APPROVED" && settings.lockApprovedTime) throw new Error("This expense is approved and locked.");
  await assertUnlocked(actor, e.userId, toISODate(e.spentDate));
}

/** Creates or updates an expense. Amount comes from units × rate for unit-priced categories such as mileage. */
export async function saveExpense(expenseId: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  let receiptToDeleteOnFailure: string | null = null;
  try {
    const user = await requireUser();
    const existing = expenseId ? await db.expense.findUnique({ where: { id: expenseId } }) : null;
    if (expenseId) {
      if (!existing || !(await canActOnEntry(user, existing.userId))) throw new Error("Expense not found.");
      await assertEditable(user, existing);
    }
    const ownerId = existing?.userId ?? user.id;

    const projectId = str(fd, "projectId", 40);
    const categoryId = str(fd, "categoryId", 40);
    const date = str(fd, "date", 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Choose a date." };
    if (!existing || date !== toISODate(existing.spentDate)) await assertUnlocked(user, ownerId, date);

    const assignment = await db.projectUser.findUnique({ where: { projectId_userId: { projectId, userId: ownerId } }, include: { project: true } });
    if (!assignment?.isActive || !assignment.project.isActive) return { error: "You are not assigned to that project." };
    const category = await db.expenseCategory.findUnique({ where: { id: categoryId }, include: { rates: true } });
    if (!category?.isActive) return { error: "Choose a category." };

    let units: number | null = null;
    let totalCost: number | null;
    const rate = rateOn(date, category.rates.map(toRate), category.unitPrice === null ? null : Number(category.unitPrice));
    if (rate) {
      units = num(fd, "units", { min: 0, max: 100000 });
      if (!units) return { error: `Enter the number of ${category.unitName ?? "units"}.` };
      totalCost = costOf(units, 0, rate); // the yearly tier is applied below, once it is saved
    } else {
      totalCost = num(fd, "totalCost", { min: 0, max: 1000000 });
      if (totalCost === null) return { error: "Enter the amount." };
    }

    const file = fd.get("receipt");
    let receipt: { receiptBlobPath: string; receiptContentType: string; receiptFileName: string } | null = null;
    if (file instanceof File && file.size > 0) {
      const saved = await saveReceipt(file);
      receiptToDeleteOnFailure = saved.blobPath;
      receipt = { receiptBlobPath: saved.blobPath, receiptContentType: saved.contentType, receiptFileName: saved.fileName };
    }
    const removeReceipt = bool(fd, "removeReceipt");

    const data = {
      projectId, categoryId, spentDate: parseISODate(date), units, totalCost,
      notes: optStr(fd, "notes", 2000),
      isBillable: assignment.project.isBillable && bool(fd, "isBillable"),
      isReimbursable: (await getSettings()).allowReimbursement ? bool(fd, "isReimbursable") : existing?.isReimbursable ?? false,
      ...(receipt ?? (removeReceipt ? { receiptBlobPath: null, receiptContentType: null, receiptFileName: null } : {})),
    };

    if (existing) {
      const after = await db.expense.update({ where: { id: existing.id }, data });
      if ((receipt || removeReceipt) && existing.receiptBlobPath) await deleteReceipt(existing.receiptBlobPath);
      await audit(user.id, "update", "Expense", existing.id, existing, after);
    } else {
      const created = await db.expense.create({ data: { ...data, userId: user.id } });
      await audit(user.id, "create", "Expense", created.id, null, created);
    }
    receiptToDeleteOnFailure = null;
    // A change can move the point where the lower price starts, so settle the person's whole year.
    const touched = new Set([`${categoryId} ${date.slice(0, 4)}`]);
    if (existing?.units) touched.add(`${existing.categoryId} ${existing.spentDate.toISOString().slice(0, 4)}`);
    for (const t of touched) { const [c, y] = t.split(" "); await repriceExpenses(c, { userId: ownerId, year: Number(y) }); }
  } catch (e) {
    if (receiptToDeleteOnFailure) await deleteReceipt(receiptToDeleteOnFailure);
    return safeError(e);
  }
  revalidatePath("/expenses");
  return { ok: true };
}

export async function deleteExpense(expenseId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const user = await requireUser();
    const e = await db.expense.findUnique({ where: { id: expenseId } });
    if (!e || !(await canActOnEntry(user, e.userId))) return { ok: false, error: "Expense not found." };
    await assertEditable(user, e);
    await db.expense.delete({ where: { id: e.id } });
    if (e.receiptBlobPath) await deleteReceipt(e.receiptBlobPath);
    await audit(user.id, "delete", "Expense", e.id, e, null);
    if (e.units) await repriceExpenses(e.categoryId, { userId: e.userId, year: e.spentDate.getUTCFullYear() });
    revalidatePath("/expenses");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Failed." };
  }
}

/** Run in the background when someone opens Expenses. Does nothing unless this year's CRA rate is missing. */
export async function checkMileageRate(): Promise<void> {
  await requireUser();
  if ((await refreshMileageRate()) === "added") revalidatePath("/expenses");
}
