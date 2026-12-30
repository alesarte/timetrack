import { db } from "@/lib/db";
import { currentAccountant, currentUser, canSeeExpense } from "@/lib/authz";
import { readReceipt } from "@/lib/storage";

/**
 * Serves a receipt to its owner, their manager, the accountant, or whoever runs the expense's project.
 * Files are sent with a sandboxing CSP and nosniff, so a crafted file
 * cannot run script in the app's origin.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await currentUser(), accountant = user ? null : await currentAccountant();
  if (!user && !accountant) return new Response("Unauthorized", { status: 401 });
  const { id } = await ctx.params;
  const e = await db.expense.findUnique({ where: { id } });
  if (!e?.receiptBlobPath || !(accountant || (user && (await canSeeExpense(user, e.userId, e.projectId))))) return new Response("Not found", { status: 404 });
  const body = await readReceipt(e.receiptBlobPath);
  const name = (e.receiptFileName ?? "receipt").replace(/"/g, "");
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": e.receiptContentType ?? "application/octet-stream",
      "Content-Disposition": `inline; filename="${name}"`,
      "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
