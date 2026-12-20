import "server-only";
import { cache } from "react";
import { redirect, notFound } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import type { Role } from "@/generated/prisma/enums";

/**
 * Authorization lives here, in the data layer, not in proxy.ts.
 * Every page and server action calls one of these before touching data.
 * The user row is re-read on every request, so deactivating someone or
 * changing their role takes effect immediately rather than when their session expires.
 */
export const currentUser = cache(async () => {
  const session = await auth();
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id) return null;
  const user = await db.user.findUnique({ where: { id } });
  if (!user || !user.isActive) return null;
  return user;
});

export async function requireUser() {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

const rank: Record<Role, number> = { MEMBER: 0, MANAGER: 1, ADMIN: 2 };

export async function requireRole(min: Role) {
  const user = await requireUser();
  // 404 rather than 403, so members cannot discover admin-only pages.
  if (rank[user.role] < rank[min]) notFound();
  return user;
}

export function hasRole(user: { role: Role }, min: Role) {
  return rank[user.role] >= rank[min];
}

/** Project IDs a manager manages. Admins manage everything (returns null = no filter). */
export async function managedProjectIds(user: { id: string; role: Role }): Promise<string[] | null> {
  if (user.role === "ADMIN") return null;
  if (user.role === "MEMBER") return [];
  const rows = await db.projectUser.findMany({
    where: { userId: user.id, isProjectManager: true },
    select: { projectId: true },
  });
  return rows.map((r) => r.projectId);
}

export async function canManageProject(user: { id: string; role: Role }, projectId: string) {
  const ids = await managedProjectIds(user);
  return ids === null || ids.includes(projectId);
}

/** Can `actor` view or edit time/expenses belonging to `ownerId` on `projectId`? */
export async function canActOnEntry(actor: { id: string; role: Role }, ownerId: string, projectId: string) {
  if (actor.id === ownerId) return true;
  return canManageProject(actor, projectId);
}
