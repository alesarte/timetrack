"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { saveReceipt } from "@/lib/storage";
import { HarvestClient, HarvestError } from "@/lib/harvest/client";
import { runHarvestImport, previewHarvest } from "@/lib/harvest/import";
import { str, bool, optDate } from "@/lib/form";
import type { Prisma } from "@/generated/prisma/client";

export type PreviewState = { error?: string; preview?: Awaited<ReturnType<typeof previewHarvest>> } | undefined;
export type StartState = { error?: string; ok?: boolean } | undefined;

// The token is read from the form for each request and never stored or logged.
function clientFrom(fd: FormData) {
  return new HarvestClient(str(fd, "accountId", 20), str(fd, "token", 300));
}
const message = (e: unknown) => (e instanceof HarvestError ? e.message : e instanceof Error && !/prisma|sql/i.test(e.message) ? e.message : "Something went wrong talking to Harvest.");

export async function checkHarvest(_prev: PreviewState, fd: FormData): Promise<PreviewState> {
  await requireRole("ADMIN");
  try {
    return { preview: await previewHarvest(clientFrom(fd)) };
  } catch (e) {
    return { error: message(e) };
  }
}

/** Marks runs whose progress stopped (for example after a restart) as failed, so a new one can start. */
export async function expireStaleRuns() {
  const runs = await db.importRun.findMany({ where: { status: "running" } });
  for (const r of runs) {
    const beat = (r.stats as { heartbeat?: string } | null)?.heartbeat ?? r.startedAt.toISOString();
    if (Date.now() - new Date(beat).getTime() > 10 * 60_000) {
      await db.importRun.update({ where: { id: r.id }, data: { status: "failed", finishedAt: new Date(), error: "The import stopped responding (the server may have restarted). Run it again; it picks up where it left off." } });
    }
  }
}

export async function startImport(_prev: StartState, fd: FormData): Promise<StartState> {
  const user = await requireRole("ADMIN");
  let client: HarvestClient;
  try {
    client = clientFrom(fd);
  } catch (e) {
    return { error: message(e) };
  }
  const since = optDate(fd, "since");
  const opts = { since: since ? since.toISOString().slice(0, 10) : null, includeReceipts: bool(fd, "includeReceipts") };
  await expireStaleRuns();
  let runId: string;
  try {
    runId = (await db.importRun.create({ data: { source: "harvest", status: "running", stats: { phase: "Starting", heartbeat: new Date().toISOString(), startedBy: `${user.firstName} ${user.lastName}`, options: opts } } })).id;
  } catch {
    return { error: "An import is already running. Wait for it to finish." };
  }
  await audit(user.id, "start", "ImportRun", runId, null, { source: "harvest", options: opts });

  // Runs after the response is sent; progress is written to the ImportRun row.
  after(async () => {
    const extra = { startedBy: `${user.firstName} ${user.lastName}`, options: opts };
    try {
      const stats = await runHarvestImport(db, client, opts, {
        saveReceipt,
        allowInsecureReceipts: process.env.NODE_ENV !== "production" && Boolean(process.env.HARVEST_API_BASE),
        onProgress: (s) => db.importRun.update({ where: { id: runId }, data: { stats: { ...s, ...extra } as unknown as Prisma.InputJsonValue } }).then(() => undefined),
      });
      await db.importRun.update({ where: { id: runId }, data: { status: "succeeded", finishedAt: new Date(), stats: { ...stats, ...extra } as unknown as Prisma.InputJsonValue } });
      await db.auditLog.create({ data: { actorId: user.id, action: "finish", entityType: "ImportRun", entityId: runId, after: { counts: stats.counts, warnings: stats.warningCount } as Prisma.InputJsonValue } });
    } catch (e) {
      console.error("Harvest import failed", e instanceof Error ? e.message : e);
      await db.importRun.update({ where: { id: runId }, data: { status: "failed", finishedAt: new Date(), error: message(e) } });
      await db.auditLog.create({ data: { actorId: user.id, action: "fail", entityType: "ImportRun", entityId: runId, after: { error: message(e) } } });
    }
  });
  revalidatePath("/manage/import");
  return { ok: true };
}
