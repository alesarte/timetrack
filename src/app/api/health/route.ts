import { db } from "@/lib/db";

// Used by Azure health probes and the restore test. Reveals nothing beyond up/down.
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    return Response.json({ status: "ok" });
  } catch {
    return Response.json({ status: "db_unavailable" }, { status: 503 });
  }
}
