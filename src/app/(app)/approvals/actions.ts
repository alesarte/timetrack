"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireRole, managedProjectIds } from "@/lib/authz";
import { waitingFor } from "@/lib/data/approvals";
import { audit } from "@/lib/audit";

type Result = { ok: true } | { ok: false; error: string };

/**
 * Approve or reject a submitted week. A manager acts only on entries from
 * projects they manage; an admin acts on all. Nobody but an admin can approve
 * their own time. The week is marked approved once no submitted entries remain.
 */
export async function reviewSubmission(submissionId: string, decision: "APPROVED" | "REJECTED", note: string): Promise<Result> {
  try {
    const actor = await requireRole("MANAGER");
    z.string().min(1).max(40).parse(submissionId);
    z.enum(["APPROVED", "REJECTED"]).parse(decision);
    const reviewNote = z.string().max(1000).parse(note).trim() || null;
    if (decision === "REJECTED" && !reviewNote) return { ok: false, error: "Add a note so they know what to fix." };

    const sub = await db.timesheetSubmission.findUnique({ where: { id: submissionId } });
    if (!sub || sub.status !== "SUBMITTED") return { ok: false, error: "This week is no longer waiting for approval." };
    if (sub.userId === actor.id && actor.role !== "ADMIN") return { ok: false, error: "You can't approve your own time. Another manager or an admin must do it." };

    const ids = await managedProjectIds(actor);
    const scope = { submissionId, status: "SUBMITTED" as const, ...(ids ? { projectId: { in: ids } } : {}) };
    if (!(await db.timesheetSubmission.count({ where: { AND: [{ id: submissionId }, waitingFor(ids)] } }))) return { ok: false, error: "None of this week's entries are on your projects." };

    await db.$transaction(async (tx) => {
      await tx.timeEntry.updateMany({ where: scope, data: { status: decision } });
      await tx.expense.updateMany({ where: scope, data: { status: decision } });
      // Holidays go with whichever decision comes first; no manager runs that project.
      await tx.timeEntry.updateMany({ where: { submissionId, status: "SUBMITTED", holidayId: { not: null } }, data: { status: decision } });
      const remaining =
        (await tx.timeEntry.count({ where: { submissionId, status: "SUBMITTED" } })) +
        (await tx.expense.count({ where: { submissionId, status: "SUBMITTED" } }));
      // A rejection sends the whole week back; approval completes when every part is approved.
      if (decision === "REJECTED" || remaining === 0) {
        await tx.timesheetSubmission.update({
          where: { id: submissionId },
          data: { status: decision, reviewedById: actor.id, reviewedAt: new Date(), reviewNote },
        });
      }
    });
    await audit(actor.id, decision === "APPROVED" ? "approve" : "reject", "TimesheetSubmission", submissionId, null, { note: reviewNote });
    revalidatePath("/approvals");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error && !/prisma/i.test(e.message) ? e.message : "Something went wrong." };
  }
}

/** Reopens an approved week so its time can be corrected (admins only). */
export async function reopenSubmission(submissionId: string): Promise<Result> {
  try {
    const actor = await requireRole("ADMIN");
    const sub = await db.timesheetSubmission.findUnique({ where: { id: submissionId } });
    if (!sub) return { ok: false, error: "Not found." };
    const invoiced = await db.timeEntry.count({ where: { submissionId, invoiceId: { not: null } } });
    if (invoiced) return { ok: false, error: "Some of this time is already invoiced. Remove it from the invoice first." };
    await db.$transaction([
      db.timeEntry.updateMany({ where: { submissionId }, data: { status: "UNSUBMITTED", submissionId: null } }),
      db.expense.updateMany({ where: { submissionId }, data: { status: "UNSUBMITTED", submissionId: null } }),
      db.timesheetSubmission.delete({ where: { id: submissionId } }),
    ]);
    await audit(actor.id, "reopen", "TimesheetSubmission", submissionId, sub, null);
    revalidatePath("/approvals");
    return { ok: true };
  } catch {
    return { ok: false, error: "Something went wrong." };
  }
}
