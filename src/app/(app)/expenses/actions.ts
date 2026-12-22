"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser, canActOnEntry } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { getSettings } from "@/lib/data/settings";
import { type FormState, str, optStr, num, bool, safeError } from "@/lib/form";
import { parseISODate } from "@/lib/time";
import { saveReceipt, deleteReceipt } from "@/lib/storage";

async function assertEditable(e: { status: string; invoiceId: string | null }) {
  const settings = await getSettings();
  if (e.invoiceId) throw new Error("This expense has been invoiced and is locked.");
  if (e.status === "SUBMITTED") throw new Error("This expense is submitted for approval.");
  if (e.status === "APPROVED" && settings.lockApprovedTime) throw new Error("This expense is approved and locked.");
}

/** Creates or updates an expense. Amount comes from units × rate for unit-priced categories such as mileage. */
export async function saveExpense(expenseId: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  let receiptToDeleteOnFailure: string | null = null;
  try {
    const user = await requireUser();
    const existing = expenseId ? await db.expense.findUnique({ where: { id: expenseId } }) : null;
    if (expenseId) {
      if (!existing || !(await canActOnEntry(user, existing.userId, existing.projectId))) throw new Error("Expense not found.");
      await assertEditable(existing);
    }
    const ownerId = existing?.userId ?? user.id;

    const projectId = str(fd, "projectId", 40);
    const categoryId = str(fd, "categoryId", 40);
    const date = str(fd, "date", 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Choose a date." };

    const assignment = await db.projectUser.findUnique({ where: { projectId_userId: { projectId, userId: ownerId } }, include: { project: true } });
    if (!assignment?.isActive || !assignment.project.isActive) return { error: "You are not assigned to that project." };
    const category = await db.expenseCategory.findUnique({ where: { id: categoryId } });
    if (!category?.isActive) return { error: "Choose a category." };

    let units: number | null = null;
    let totalCost: number | null;
    if (category.unitPrice) {
      units = num(fd, "units", { min: 0, max: 100000 });
      if (!units) return { error: `Enter the number of ${category.unitName ?? "units"}.` };
      totalCost = Math.round(units * Number(category.unitPrice) * 100) / 100;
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
      isReimbursable: bool(fd, "isReimbursable"),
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
    if (!e || !(await canActOnEntry(user, e.userId, e.projectId))) return { ok: false, error: "Expense not found." };
    await assertEditable(e);
    await db.expense.delete({ where: { id: e.id } });
    if (e.receiptBlobPath) await deleteReceipt(e.receiptBlobPath);
    await audit(user.id, "delete", "Expense", e.id, e, null);
    revalidatePath("/expenses");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Failed." };
  }
}
