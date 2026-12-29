import { NextRequest } from "next/server";
import { requireRole } from "@/lib/authz";
import { listInvoices } from "@/lib/data/invoices";
import { db } from "@/lib/db";
import { underClient } from "@/lib/data/clients";
import { toCsv, csvResponse } from "@/lib/csv";
import { audit } from "@/lib/audit";
import type { Prisma } from "@/generated/prisma/client";

const STATUS: Record<string, Prisma.InvoiceWhereInput> = {
  open: { status: "OPEN" }, draft: { status: "DRAFT" }, paid: { status: "PAID" }, closed: { status: "CLOSED" }, all: {},
};

/** Invoice register as CSV, for bookkeeping (admins only). Uses the same tab and client filter as the list. */
export async function GET(req: NextRequest) {
  const user = await requireRole("ADMIN");
  const sp = req.nextUrl.searchParams;
  const status = sp.get("status") ?? "all";
  const client = sp.get("client");
  const where = { ...(STATUS[status] ?? {}), ...(client ? { client: underClient(client) } : {}) };
  const rows = await listInvoices(where);
  const detail = new Map(
    (await db.invoice.findMany({ where: { id: { in: rows.map((r) => r.id) } }, select: { id: true, subtotal: true, discountAmount: true, taxName: true, taxAmount: true, tax2Name: true, tax2Amount: true, sentAt: true, paidAt: true } }))
      .map((d) => [d.id, d]),
  );
  const headers = ["Number", "Client", "Subject", "Status", "Issue date", "Due date", "Currency", "Subtotal", "Discount", "Tax", "Tax amount", "Second tax", "Second tax amount", "Total", "Paid", "Amount due", "Sent", "Paid on"];
  const data = rows.map((r) => {
    const d = detail.get(r.id)!;
    return [r.number, r.client, r.subject, r.status.toLowerCase(), r.issueDate, r.dueDate, r.currency, Number(d.subtotal), Number(d.discountAmount),
      d.taxName, Number(d.taxAmount), d.tax2Name, Number(d.tax2Amount), r.total, r.paid, r.status === "OPEN" ? Math.round((r.total - r.paid) * 100) / 100 : 0,
      d.sentAt?.toISOString().slice(0, 10), d.paidAt?.toISOString().slice(0, 10)];
  });
  await audit(user.id, "export", "Report", "invoices", null, { status, client, rows: data.length });
  return csvResponse(`timetrack-invoices-${status}.csv`, toCsv(headers, data));
}
