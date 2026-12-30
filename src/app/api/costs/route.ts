import { audit } from "@/lib/audit";
import { isOwner, currentUser } from "@/lib/authz";
import { loadPlans } from "@/lib/data/costs";

/** The owner's own copy of their costs. Anyone else is told there is nothing here. */
export async function GET() {
  if (!(await isOwner())) return new Response("Not found", { status: 404 });
  const { plans } = await loadPlans();
  await audit((await currentUser())!.id, "export", "CostPlan", null, null, { sets: plans.length });
  return new Response(JSON.stringify({ timetrackCosts: 1, plans }, null, 1), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="Timetrack cost setup.json"', "Cache-Control": "private, no-store" },
  });
}
