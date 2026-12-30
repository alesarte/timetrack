// Full data export: every table as CSV inside one zip.
// Used by the admin "Download all data" button and the weekly SharePoint job.
import { zipSync, strToU8 } from "fflate";
import { db } from "@/lib/db";
import { toCsv } from "@/lib/csv";

type Row = Record<string, unknown>;

// What people cost was once kept on these tables, and old audit entries still quote it. It never leaves in an export.
const PRIVATE = new Set(["costRate", "costBudget"]);
const open = (v: unknown): unknown => (Array.isArray(v) ? v.map(open) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([k]) => !PRIVATE.has(k)).map(([k, x]) => [k, open(x)])) : v);

function plain(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v === "bigint") return v.toString();
  if (v instanceof Date) {
    const iso = v.toISOString();
    return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso; // DATE columns stay plain dates
  }
  if (typeof v === "object" && v !== null && "toFixed" in v) return Number(v); // Prisma Decimal
  if (typeof v === "object") return JSON.stringify(open(v));
  return v;
}

function tableCsv(rows: Row[]): string {
  const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((h) => !PRIVATE.has(h));
  return toCsv(headers, rows.map((r) => headers.map((h) => plain(r[h]))));
}

/** Builds the export zip. File names use spaces, matching company file-naming rules. */
export async function buildExport(now = new Date()): Promise<{ name: string; data: Uint8Array; counts: Record<string, number> }> {
  const tables: [string, () => Promise<Row[]>][] = [
    ["company settings", () => db.companySettings.findMany()],
    ["people", () => db.user.findMany({ orderBy: { email: "asc" } })],
    ["accountants", () => db.accountant.findMany({ orderBy: { email: "asc" } })],
    ["clients", () => db.client.findMany({ orderBy: { name: "asc" } })],
    ["client contacts", () => db.clientContact.findMany()],
    ["client tasks", () => db.clientTask.findMany()],
    ["projects", () => db.project.findMany({ orderBy: { name: "asc" } })],
    ["tasks", () => db.task.findMany({ orderBy: { name: "asc" } })],
    ["project tasks", () => db.projectTask.findMany()],
    ["project team", () => db.projectUser.findMany()],
    ["time entries", () => db.timeEntry.findMany({ orderBy: [{ spentDate: "asc" }, { createdAt: "asc" }] })],
    ["timesheet submissions", () => db.timesheetSubmission.findMany({ orderBy: { weekStart: "asc" } })],
    ["expense categories", () => db.expenseCategory.findMany()],
    ["expenses", () => db.expense.findMany({ orderBy: { spentDate: "asc" } })],
    ["invoices", () => db.invoice.findMany({ orderBy: { issueDate: "asc" } })],
    ["invoice lines", () => db.invoiceLineItem.findMany()],
    ["invoice payments", () => db.invoicePayment.findMany()],
    ["time off types", () => db.timeOffType.findMany()],
    ["time off allowances", () => db.timeOffAllowance.findMany()],
    ["work terms", () => db.workTerm.findMany({ orderBy: { effectiveFrom: "asc" } })],
    ["time off adjustments", () => db.timeOffAdjustment.findMany({ orderBy: { date: "asc" } })],
    ["holidays", () => db.holiday.findMany({ orderBy: { date: "asc" } })],
    ["time off requests", () => db.timeOffRequest.findMany({ orderBy: { startDate: "asc" } })],
    ["audit log", () => db.auditLog.findMany({ orderBy: { id: "asc" } })],
  ];

  const files: Record<string, Uint8Array> = {};
  const counts: Record<string, number> = {};
  for (const [name, load] of tables) {
    const rows = await load();
    counts[name] = rows.length;
    files[`${name}.csv`] = strToU8(tableCsv(rows));
  }
  const stamp = now.toISOString().slice(0, 10);
  files["READ ME.txt"] = strToU8(
    [
      `Timetrack full data export, created ${now.toISOString()} (UTC).`,
      "",
      "Each CSV file is one table. Open them in Excel. Rows link to each other by their id columns:",
      "for example, a time entry's projectId matches the id column in projects.csv.",
      "Hours are decimal (1.5 = 1 hour 30 minutes). Money is in each client's currency.",
      "What the team costs is not included: only the owner can open it, on the Costs page.",
      "Receipt images are not included; receiptBlobPath shows where each one is stored.",
      "",
      "Row counts:",
      ...Object.entries(counts).map(([k, v]) => `  ${k}: ${v}`),
    ].join("\r\n"),
  );
  return { name: `Timetrack export ${stamp}.zip`, data: zipSync(files, { level: 6 }), counts };
}
