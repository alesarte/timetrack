import { requireRole } from "@/lib/authz";
import { breakdownFile, invoiceBreakdown } from "@/lib/data/breakdown";
import { getInvoice } from "@/lib/data/invoices";

/** The cost breakdown by project, as an Excel file (admins only). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  await requireRole("ADMIN");
  const inv = await getInvoice((await ctx.params).id), b = inv && (await invoiceBreakdown(inv));
  if (!inv || !b) return new Response("Not found", { status: 404 });
  const { name, data } = await breakdownFile(inv, b);
  return new Response(Buffer.from(data), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
