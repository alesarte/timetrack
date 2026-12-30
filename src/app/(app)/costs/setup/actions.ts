"use server";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireOwner } from "@/lib/authz";
import { Plan, PlanFile } from "@/lib/costs";
import { savePlans } from "@/lib/data/costs";
import { db } from "@/lib/db";
import { parseISODate } from "@/lib/time";

export type Result = { ok: true } | { error: string };
const DAY = /^20\d{2}-\d{2}-\d{2}$/;
const where = (path: PropertyKey[], people: { name?: string }[]) => (path[0] === "people" ? `${people[Number(path[1])]?.name || "A person"}: ${String(path[2] ?? "details")}` : `Assumptions: ${path.slice(1).map(String).join(" ")}`);

// The activity log says that costs changed and when, never what they are: administrators can read it.
export async function saveCostPlan(effectiveFrom: string, input: unknown): Promise<Result> {
  const user = await requireOwner();
  const plan = Plan.safeParse(input);
  if (!DAY.test(effectiveFrom) || Number.isNaN(Date.parse(effectiveFrom))) return { error: "Choose the date these costs start." };
  if (!plan.success) return { error: `Check this value. ${where(plan.error.issues[0].path.slice(0), ((input as { people?: { name?: string }[] })?.people ?? []))}` };
  const ids = plan.data.people.flatMap((p) => p.userId ?? []);
  if (new Set(ids).size !== ids.length) return { error: "Someone is linked to two columns." };
  await savePlans([{ effectiveFrom, plan: plan.data }]);
  await audit(user.id, "update", "CostPlan", null, null, { effectiveFrom });
  revalidatePath("/costs", "layout");
  return { ok: true };
}

export async function deleteCostPlan(effectiveFrom: string): Promise<Result> {
  const user = await requireOwner();
  if (!DAY.test(effectiveFrom)) return { error: "Choose a set of costs." };
  await db.costPlan.deleteMany({ where: { effectiveFrom: parseISODate(effectiveFrom) } });
  await audit(user.id, "delete", "CostPlan", null, { effectiveFrom }, null);
  revalidatePath("/costs", "layout");
  return { ok: true };
}

export async function loadCostFile(text: string): Promise<Result> {
  const user = await requireOwner();
  let file;
  try { file = PlanFile.safeParse(JSON.parse(text)); } catch { return { error: "That isn't a cost setup file." }; }
  if (!file.success) return { error: "That isn't a cost setup file, or part of it is missing." };
  // A file made outside the app has names instead of links. A full name that matches one person links itself.
  const users = await db.user.findMany({ select: { id: true, firstName: true, lastName: true } });
  const link = (name: string) => { const m = users.filter((u) => `${u.firstName} ${u.lastName}`.toLowerCase() === name.toLowerCase()); return m.length === 1 ? m[0].id : null; };
  await savePlans(file.data.plans.map((p) => ({ ...p, plan: { ...p.plan, people: p.plan.people.map((x) => ({ ...x, userId: users.some((u) => u.id === x.userId) ? x.userId : link(x.name) })) } })));
  await audit(user.id, "import", "CostPlan", null, null, { sets: file.data.plans.length });
  revalidatePath("/costs", "layout");
  return { ok: true };
}
