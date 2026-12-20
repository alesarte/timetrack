import "server-only";
import { headers } from "next/headers";
import { db } from "@/lib/db";

type Json = Record<string, unknown> | null | undefined;

// BigInt and Decimal values do not serialise to JSON on their own.
function clean(v: Json) {
  if (!v) return undefined;
  return JSON.parse(JSON.stringify(v, (_k, val) => (typeof val === "bigint" ? val.toString() : val)));
}

export async function audit(
  actorId: string | null,
  action: string,
  entityType: string,
  entityId: string | null,
  before?: Json,
  after?: Json,
) {
  let ip: string | null = null;
  try {
    const h = await headers();
    ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  } catch {
    // called outside a request (scripts, importer)
  }
  await db.auditLog.create({
    data: { actorId, action, entityType, entityId, before: clean(before), after: clean(after), ip },
  });
}
