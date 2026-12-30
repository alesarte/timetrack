import "server-only";
import { db } from "@/lib/db";

/** Projects or invoices of a client, its departments included. */
export const underClient = (id: string) => ({ OR: [{ id }, { parentId: id }] });
/** Projects of a client and of every department beside or under it. */
export const sameClient = (c: { id: string; parentId: string | null }) => ({ client: underClient(c.parentId ?? c.id) });
/** How a department is shown wherever a client is. */
export const departmentName = (parent: string, department: string) => `${parent} - ${department}`;

type Rate = { disbursementPercent: unknown };
/** The disbursements percent for a client's invoices. A department without its own uses its client's; 0 means none. */
export function disbursementRate(c: Rate & { parent?: Rate | null; departments?: Rate[] }): number | null {
  const own = c.disbursementPercent ?? c.parent?.disbursementPercent;
  if (own != null) return Number(own) || null;
  // A whole-client invoice uses its departments' rate when they all have the same one.
  const each = [...new Set((c.departments ?? []).map((d) => Number(d.disbursementPercent ?? 0)))];
  return each.length === 1 ? each[0] || null : null;
}

export type ClientOption = { id: string; name: string; parentId: string | null; department: string | null };

/** Active clients to choose from. Departments follow their client. */
export async function clientOptions(): Promise<ClientOption[]> {
  return db.client.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, parentId: true, department: true } });
}

/** Standard tasks by client. A department without its own list uses its client's. */
export async function standardTasks(): Promise<Record<string, string[]>> {
  const [rows, departments] = await Promise.all([
    db.clientTask.findMany({ where: { task: { isActive: true } } }),
    db.client.findMany({ where: { parentId: { not: null } }, select: { id: true, parentId: true } }),
  ]);
  const out: Record<string, string[]> = {};
  for (const r of rows) (out[r.clientId] ??= []).push(r.taskId);
  for (const d of departments) if (!out[d.id] && out[d.parentId!]) out[d.id] = out[d.parentId!];
  return out;
}
