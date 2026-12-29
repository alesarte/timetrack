import "server-only";
import type { Prisma } from "@/generated/prisma/client";

/** Submitted weeks someone can review: everyone's for administrators (null), otherwise their own people's. */
export function waitingFor(people: string[] | null): Prisma.TimesheetSubmissionWhereInput {
  return { status: "SUBMITTED", ...(people ? { userId: { in: people } } : {}) };
}
