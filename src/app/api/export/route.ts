import { requireRole } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { buildExport } from "@/lib/export";

/** Admin download of every table as CSV files in one zip. */
export async function GET() {
  const user = await requireRole("ADMIN");
  const { name, data, counts } = await buildExport();
  await audit(user.id, "export", "FullExport", null, null, counts);
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
