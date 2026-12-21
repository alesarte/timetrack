// Weekly job: builds the full data export and uploads it to SharePoint
// (layer 8 of the Business Continuity Plan). Runs as an Azure Container Apps job.
//
// Environment:
//   DATABASE_URL
//   GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET  app registration with the
//     Sites.Selected permission, granted write access to ONE SharePoint site only
//   SHAREPOINT_SITE_ID   the site's Graph id
//   SHAREPOINT_FOLDER    folder in the site's default library (default "Timetrack exports")
// Without SHAREPOINT_SITE_ID the zip is written to EXPORT_DIR (default ./exports) instead.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildExport } from "../src/lib/export";
import { db } from "../src/lib/db";

const CHUNK = 320 * 1024 * 16; // Graph upload chunks must be multiples of 320 KiB

async function graphToken() {
  const res = await fetch(`https://login.microsoftonline.com/${process.env.GRAPH_TENANT_ID}/oauth2/v2.0/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: process.env.GRAPH_CLIENT_ID!,
      client_secret: process.env.GRAPH_CLIENT_SECRET!,
      scope: "https://graph.microsoft.com/.default",
    }),
  });
  if (!res.ok) throw new Error(`Token request failed: ${res.status}`);
  return (await res.json()).access_token as string;
}

async function uploadToSharePoint(name: string, data: Uint8Array) {
  const token = await graphToken();
  const folder = process.env.SHAREPOINT_FOLDER || "Timetrack exports";
  const itemPath = encodeURIComponent(`${folder}/${name}`).replace(/%2F/g, "/");
  const session = await fetch(
    `https://graph.microsoft.com/v1.0/sites/${process.env.SHAREPOINT_SITE_ID}/drive/root:/${itemPath}:/createUploadSession`,
    { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "rename" } }) },
  );
  if (!session.ok) throw new Error(`Upload session failed: ${session.status} ${await session.text()}`);
  const { uploadUrl } = await session.json();
  for (let start = 0; start < data.length; start += CHUNK) {
    const end = Math.min(start + CHUNK, data.length);
    // The upload URL is pre-authorised; sending the bearer token to it is not allowed.
    const res = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Length": String(end - start), "Content-Range": `bytes ${start}-${end - 1}/${data.length}` },
      body: data.slice(start, end),
    });
    if (!res.ok) throw new Error(`Chunk upload failed: ${res.status} ${await res.text()}`);
  }
}

async function main() {
  const { name, data, counts } = await buildExport();
  const rows = Object.values(counts).reduce((a, b) => a + b, 0);
  if (process.env.SHAREPOINT_SITE_ID) {
    await uploadToSharePoint(name, data);
    console.log(`[export] uploaded "${name}" to SharePoint (${data.length} bytes, ${rows} rows)`);
  } else {
    const dir = process.env.EXPORT_DIR || "exports";
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, name), data);
    console.log(`[export] wrote ${path.join(dir, name)} (${data.length} bytes, ${rows} rows)`);
  }
  await db.auditLog.create({ data: { action: "export", entityType: "WeeklyExport", after: counts } });
  console.log("[export] done");
}

main()
  .catch((e) => { console.error("[export] FAILED", e); process.exitCode = 1; })
  .finally(() => db.$disconnect());
