"use server";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireRole, requireUser } from "@/lib/authz";
import { base, issueCode, OAuthError, readAsk } from "@/lib/connector/oauth";
import { db } from "@/lib/db";

export async function answerConnect(q: Record<string, string>, yes: boolean): Promise<{ to?: string; error?: string }> {
  const user = await requireUser();
  try {
    const a = await readAsk(q, `${base({ url: "http://localhost:3000" })}/api/mcp`), to = new URL(a.redirectUri);
    if (yes) { to.searchParams.set("code", await issueCode(user.id, a)); await audit(user.id, "connect", "Claude", null); }
    else to.searchParams.set("error", "access_denied");
    if (a.state) to.searchParams.set("state", a.state);
    return { to: to.toString() };
  } catch (e) {
    if (e instanceof OAuthError) return { error: e.message };
    throw e;
  }
}

/** Ends someone's own Claude connection. Administrators can end anyone's. */
export async function disconnectClaude(userId?: string) {
  const user = userId ? await requireRole("ADMIN") : await requireUser(), id = userId ?? user.id;
  await db.connectorGrant.deleteMany({ where: { userId: String(id) } });
  await audit(user.id, "disconnect", "Claude", null, null, { userId: id });
  revalidatePath("/", "layout");
}
