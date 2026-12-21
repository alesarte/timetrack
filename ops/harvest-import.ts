// Imports a Harvest account from the command line (the same code as Manage > Import from Harvest).
// Useful for very large accounts or a scripted final sync on cut-over day.
//
// Usage:
//   HARVEST_ACCOUNT_ID=123456 HARVEST_TOKEN=... npm run import:harvest -- [--since 2024-01-01] [--no-receipts]
// Needs DATABASE_URL, and RECEIPTS_CONTAINER_URL in production for receipts.
import "dotenv/config";
import { db } from "@/lib/db";
import { saveReceipt } from "@/lib/storage";
import { HarvestClient } from "@/lib/harvest/client";
import { runHarvestImport } from "@/lib/harvest/import";
import type { Prisma } from "@/generated/prisma/client";

const args = process.argv.slice(2);
const since = args.includes("--since") ? args[args.indexOf("--since") + 1] : null;
const includeReceipts = !args.includes("--no-receipts");
const { HARVEST_ACCOUNT_ID, HARVEST_TOKEN } = process.env;
if (!HARVEST_ACCOUNT_ID || !HARVEST_TOKEN) {
  console.error("Set HARVEST_ACCOUNT_ID and HARVEST_TOKEN.");
  process.exit(1);
}

async function main() {
  const client = new HarvestClient(HARVEST_ACCOUNT_ID!, HARVEST_TOKEN!);
  const run = await db.importRun.create({ data: { source: "harvest", status: "running", stats: { phase: "Starting", heartbeat: new Date().toISOString(), startedBy: "command line", options: { since, includeReceipts } } } });
  let last = "";
  try {
    const stats = await runHarvestImport(db, client, { since, includeReceipts }, {
      saveReceipt,
      allowInsecureReceipts: process.env.NODE_ENV !== "production" && Boolean(process.env.HARVEST_API_BASE),
      onProgress: async (s) => {
        if (s.phase !== last) { console.log(`… ${s.phase}`); last = s.phase; }
        await db.importRun.update({ where: { id: run.id }, data: { stats: { ...s, startedBy: "command line", options: { since, includeReceipts } } as unknown as Prisma.InputJsonValue } });
      },
    });
    await db.importRun.update({ where: { id: run.id }, data: { status: "succeeded", finishedAt: new Date(), stats: { ...stats, startedBy: "command line", options: { since, includeReceipts } } as unknown as Prisma.InputJsonValue } });
    await db.auditLog.create({ data: { action: "finish", entityType: "ImportRun", entityId: run.id, after: { counts: stats.counts, warnings: stats.warningCount, via: "command line" } as Prisma.InputJsonValue } });
    console.table(Object.fromEntries(Object.entries(stats.counts)));
    if (stats.receipts.saved || stats.receipts.failed) console.log(`Receipts: ${stats.receipts.saved} copied, ${stats.receipts.failed} failed`);
    for (const w of stats.warnings) console.log("note:", w);
    if (stats.warningCount > stats.warnings.length) console.log(`…and ${stats.warningCount - stats.warnings.length} more notes`);
    if (stats.highestInvoiceNumber) console.log(`Highest Harvest invoice number: ${stats.highestInvoiceNumber}`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.importRun.update({ where: { id: run.id }, data: { status: "failed", finishedAt: new Date(), error: msg } });
    console.error("Import failed:", msg);
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
main();
