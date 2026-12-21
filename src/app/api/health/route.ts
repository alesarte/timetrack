import { db } from "@/lib/db";

// Used by Azure health probes and the deploy workflow. Reveals only up/down and the
// short build id, so a deployment can confirm the new version is the one answering.
export async function GET() {
  const version = (process.env.BUILD_SHA ?? "dev").slice(0, 7);
  try {
    await db.$queryRaw`SELECT 1`;
    return Response.json({ status: "ok", version });
  } catch {
    return Response.json({ status: "db_unavailable", version }, { status: 503 });
  }
}
