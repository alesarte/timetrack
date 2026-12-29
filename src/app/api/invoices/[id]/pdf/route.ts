import { requireRole } from "@/lib/authz";
import { getInvoice } from "@/lib/data/invoices";
import { invoicePdf } from "@/lib/data/invoice-send";

/** Invoice PDF (admins only). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  await requireRole("ADMIN");
  const { id } = await ctx.params;
  const inv = await getInvoice(id);
  if (!inv) return new Response("Not found", { status: 404 });
  const { data, name } = await invoicePdf(inv);
  return new Response(Buffer.from(data), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
