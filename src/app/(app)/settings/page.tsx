import { cookies } from "next/headers";
import { ClaudeCard } from "@/components/claude-card";
import { db } from "@/lib/db";
import { formatMoment } from "@/lib/time";
import { requireUser } from "@/lib/authz";
import { Appearance } from "@/components/appearance";

export const metadata = { title: "Settings" };

export default async function MySettingsPage() {
  const user = await requireUser();
  const grant = await db.connectorGrant.findFirst({ where: { userId: user.id, refreshExpiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
  const theme = (await cookies()).get("tt-theme")?.value;
  return (
    <div className="max-w-3xl space-y-5">
      <h1 className="page-title">Settings</h1>
      <Appearance saved={theme === "light" || theme === "dark" ? theme : "system"} />
      <ClaudeCard on={Boolean(grant)} address={`${(process.env.AUTH_URL ?? "").replace(/\/$/, "")}/api/mcp`} lastUsed={grant?.lastUsedAt ? formatMoment(grant.lastUsedAt, user.timezone) : null} />
    </div>
  );
}
