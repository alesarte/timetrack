import "server-only";
import { cache } from "react";
import { redirect, notFound } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { actingAs } from "@/lib/acting";
import { getSettings } from "@/lib/data/settings";
import type { Role } from "@/generated/prisma/enums";

/**
 * Authorization lives here, in the data layer, not in proxy.ts.
 * Every page and server action calls one of these before touching data.
 * The user row is re-read on every request, so deactivating someone or
 * changing their role takes effect immediately rather than when their session expires.
 */
export const currentUser = cache(async () => {
  // The Claude connector has already proved who it is for; everyone else has signed in here.
  const id = actingAs() ?? ((await auth())?.user as { id?: string } | undefined)?.id;
  if (!id) return null;
  const user = await db.user.findUnique({ where: { id } });
  if (!user || !user.isActive) return null;
  return user;
});

/** The accountant signed in, if that is who this is. They are not a user: everything but reports is closed to them. */
export const currentAccountant = cache(async () => {
  if (actingAs()) return null;
  const id = ((await auth())?.user as { accountant?: string } | undefined)?.accountant;
  const found = id ? await db.accountant.findUnique({ where: { id } }) : null;
  return found?.isActive ? found : null;
});

/**
 * The one person who sees what the team costs. It isn't a role, so no administrator can give it to anyone, themselves
 * included: OWNER_EMAIL is set on the server, and it is compared with the address Microsoft signed in, not with the
 * address on file here, which an administrator could edit. The Claude connector is never the owner.
 */
export const isOwner = cache(async () => {
  const owner = process.env.OWNER_EMAIL?.trim().toLowerCase();
  if (!owner || actingAs()) return false;
  const signedInAs = (await auth())?.user?.email?.trim().toLowerCase(), user = await currentUser();
  return signedInAs === owner && user?.email.toLowerCase() === owner && user.role === "ADMIN";
});

export async function requireOwner() {
  const user = await requireUser();
  if (!(await isOwner())) notFound();
  return user;
}

export async function requireUser() {
  const user = await currentUser();
  if (!user) redirect((await currentAccountant()) ? "/reports/payroll" : "/login");
  await getSettings(); // also sets how dates and money are written
  return user;
}

/** The one company-wide level above everyone else. "MANAGER" is left over from earlier versions and gives nothing. */
export async function requireRole(min: "ADMIN") {
  const user = await requireUser();
  // 404 rather than 403, so members cannot discover admin-only pages.
  if (!hasRole(user, min)) notFound();
  return user;
}

export function hasRole(user: { role: Role }, min: "ADMIN") {
  return user.role === min;
}

type Actor = { id: string; role: Role };

/**
 * Projects someone runs, set on each project. Admins run everything (null = no filter).
 * An archived project leaves its managers' view along with everyone else's.
 */
export const managedProjectIds = cache(async (user: Actor): Promise<string[] | null> => {
  if (user.role === "ADMIN") return null;
  const rows = await db.projectUser.findMany({
    where: { userId: user.id, isProjectManager: true, isActive: true, project: { isActive: true } },
    select: { projectId: true },
  });
  return rows.map((r) => r.projectId);
});

export type Reader = { id: string; role: Role; timezone: string; province: string; accountant: string | null };

/**
 * Who is reading a report. An accountant reads every report the way an administrator does, so this carries that level.
 * Never pass it to anything that changes data: those call requireUser, which turns an accountant away.
 */
export async function requireReader(everyReport = false): Promise<Reader> {
  const accountant = await currentAccountant();
  if (accountant) {
    await getSettings();
    return { id: accountant.id, role: "ADMIN", timezone: accountant.timezone, province: "", accountant: accountant.id };
  }
  const user = everyReport ? await requireRole("ADMIN") : (await requireProjectManager()).user;
  return { id: user.id, role: user.role, timezone: user.timezone, province: user.province, accountant: null };
}

/** Admins, and anyone who runs at least one project. */
export async function requireProjectManager() {
  const user = await requireUser(), ids = await managedProjectIds(user);
  if (ids && !ids.length) notFound();
  return { user, ids };
}

export async function canManageProject(user: Actor, projectId: string) {
  const ids = await managedProjectIds(user);
  return ids === null || ids.includes(projectId);
}

/** People whose timesheets someone approves, set in Settings. Admins approve everyone's (null = no filter). */
export const teamIds = cache(async (user: Actor): Promise<string[] | null> => {
  if (user.role === "ADMIN") return null;
  const ids = (await db.user.findMany({ where: { managerId: user.id }, select: { id: true } })).map((u) => u.id).filter((id) => id !== user.id);
  // Off by default: a manager's own weeks go to an administrator, or to their own manager.
  return ids.length && (await getSettings()).managerSelfApproval ? [...ids, user.id] : ids;
});

/** Admins, and anyone with people to approve. */
export async function requireTeamManager() {
  const user = await requireUser(), ids = await teamIds(user);
  if (ids && !ids.length) notFound();
  return { user, ids };
}

/** Can `actor` change time or expenses belonging to `ownerId`? Their own, or as an admin or that person's manager. */
export async function canActOnEntry(actor: Actor, ownerId: string) {
  if (actor.id === ownerId) return true;
  const ids = await teamIds(actor);
  return ids === null || ids.includes(ownerId);
}

/** Seeing a receipt is wider than changing it: whoever runs the project sees what is charged to it. */
export async function canSeeExpense(actor: Actor, ownerId: string, projectId: string) {
  return (await canActOnEntry(actor, ownerId)) || canManageProject(actor, projectId);
}
