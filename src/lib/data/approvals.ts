import "server-only";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Weeks waiting on this manager: ones with time or expenses on their projects,
 * or where only holidays are left, since nobody manages the holiday project.
 */
export function waitingFor(ids: string[] | null): Prisma.TimesheetSubmissionWhereInput {
  const mine = ids ? { projectId: { in: ids } } : {};
  return {
    status: "SUBMITTED",
    OR: [
      { timeEntries: { some: { ...mine, status: "SUBMITTED" } } },
      { expenses: { some: { ...mine, status: "SUBMITTED" } } },
      { timeEntries: { some: { status: "SUBMITTED" }, none: { status: "SUBMITTED", holidayId: null } }, expenses: { none: { status: "SUBMITTED" } } },
    ],
  };
}
