import { NextRequest } from "next/server";
import { reportContext } from "@/lib/data/report-context";
import { timeSummary, timeEntries, expenseEntries, uninvoiced, timeOffInRange, lastHoliday, GROUPS, type GroupBy } from "@/lib/data/reports";
import { toCsv, csvResponse } from "@/lib/csv";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { holidayKind } from "@/lib/leave";
import { holidayHoursFor } from "@/lib/data/timeoff";
import { todayIn, toISODate } from "@/lib/time";
import { requireRole } from "@/lib/authz";
import { firstPayday, payroll, payrollCsv } from "@/lib/data/payroll";
import { roundHours } from "@/lib/rounding";
import { payPeriod } from "@/lib/payroll";

const r2 = (n: number) => Math.round(n * 100) / 100;

/** CSV versions of each report. Same permissions and filters as the screens. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ kind: string }> }) {
  const { kind } = await ctx.params;
  const sp = Object.fromEntries(req.nextUrl.searchParams.entries());
  if (kind === "payroll" || kind === "payroll-holidays") {
    const user = await requireRole("ADMIN");
    const date = /^20\d{2}-\d{2}-\d{2}$/.test(sp.date ?? "") ? sp.date : todayIn(user.timezone);
    const p = payPeriod(sp.by === "two-weeks" ? "two-weeks" : "month", date, await firstPayday());
    const csv = payrollCsv(await payroll(p.from, p.to));
    await audit(user.id, "export", "Report", kind, null, { period: `${p.from} to ${p.to}` });
    return csvResponse(`Payroll ${kind === "payroll" ? "" : "holidays "}${p.from} to ${p.to}.csv`, kind === "payroll" ? csv.summary : csv.holidays);
  }
  const defaults: Record<string, string> = { uninvoiced: "all", "time-off": "this-year" };
  const c = await reportContext({ range: defaults[kind], ...sp });
  const isAdmin = c.user.role === "ADMIN";
  const period = c.range.from ? `${c.range.from} to ${c.range.to}` : "all time";
  let headers: string[] = [];
  let rows: unknown[][] = [];

  switch (kind) {
    case "time": {
      const group = (GROUPS.map((g) => g[0]).includes(sp.group as GroupBy) ? sp.group : "client") as GroupBy;
      const data = await timeSummary(c.user, group, c.filters);
      headers = [GROUPS.find((g) => g[0] === group)![1].replace(/s$/, ""), ...(group === "project" ? ["Client"] : []), "Hours", "Billable hours", "Billable amount", "Uninvoiced amount", ...(isAdmin ? ["Cost"] : [])];
      rows = data.map((r) => [r.label, ...(group === "project" ? [r.sub] : []), r2(r.hours), r2(r.billableHours), r2(r.billableAmount), r2(r.uninvoicedAmount), ...(isAdmin ? [r2(r.cost)] : [])]);
      break;
    }
    case "detailed": {
      const data = await timeEntries(c.user, c.filters, 100_000);
      headers = ["Date", "Client", "Project", "Project code", "Task", "Notes", "Hours", "Billable", "Rate", "Amount", "First name", "Last name", "Status", "Invoice", ...(isAdmin ? ["Cost rate", "Cost"] : [])];
      rows = data.map((e) => {
        const h = roundHours(Number(e.hours), c.settings.roundMinutes, c.settings.roundUp), rate = Number(e.billableRate ?? 0);
        return [toISODate(e.spentDate), e.project.client.name, e.project.name, e.project.code, e.task.name, e.notes, r2(h), e.isBillable, e.isBillable ? rate : null,
          e.isBillable ? r2(h * rate) : 0, e.user.firstName, e.user.lastName, e.status.toLowerCase(), e.invoice?.number,
          ...(isAdmin ? [Number(e.costRate ?? 0), r2(h * Number(e.costRate ?? 0))] : [])];
      });
      break;
    }
    case "expenses": {
      const data = await expenseEntries(c.user, c.filters, 100_000);
      headers = ["Date", "Client", "Project", "Category", "Units", "Notes", "Amount", "Billable", "Reimburse", "First name", "Last name", "Receipt attached", "Status", "Invoice"];
      rows = data.map((e) => [toISODate(e.spentDate), e.project.client.name, e.project.name, e.category.name, e.units ? Number(e.units) : null, e.notes,
        Number(e.totalCost), e.isBillable, e.isReimbursable, e.user.firstName, e.user.lastName, Boolean(e.receiptBlobPath), e.status.toLowerCase(), e.invoice?.number]);
      break;
    }
    case "uninvoiced": {
      if (!isAdmin) return new Response("Not found", { status: 404 });
      const data = await uninvoiced(c.filters);
      headers = ["Client", "Project", "Currency", "Uninvoiced hours", "Uninvoiced time amount", "Uninvoiced expenses", "Fixed fee left to bill", "Total"];
      rows = data.map((r) => [r.client, r.project, r.currency, r2(r.hours), r2(r.amount), r2(r.expenses), r2(r.fee), r2(r.amount + r.expenses + r.fee)]);
      break;
    }
    case "time-off": {
      if (!isAdmin) return new Response("Not found", { status: 404 });
      const data = await timeOffInRange(c.filters, sp.pending === "1");
      headers = ["First name", "Last name", "Type", "Paid", "First day", "Last day", "Hours", "Status", "Notes"];
      rows = data.map((r) => [r.user.firstName, r.user.lastName, r.type.name, r.type.isPaid, toISODate(r.startDate), toISODate(r.endDate), Number(r.totalHours), r.status.toLowerCase(), r.notes]);
      const staff = await db.user.findMany({ where: { isActive: true, ...(c.filters.userId ? { id: c.filters.userId } : {}) }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }] });
      const stats = await holidayHoursFor(staff.map((u) => u.id), c.range.from ?? "2000-01-01", lastHoliday(c.range.to, c.filters.holidaysUntil) ?? todayIn(c.user.timezone));
      for (const s of stats.filter((x) => x.hours > 0)) {
        const u = staff.find((x) => x.id === s.userId)!;
        rows.push([u.firstName, u.lastName, holidayKind(s.statutory), true, s.date, s.date, s.hours, "holiday", s.name]);
      }
      break;
    }
    default:
      return new Response("Not found", { status: 404 });
  }

  await audit(c.user.id, "export", "Report", kind, null, { period, filters: c.filters, rows: rows.length });
  const stamp = c.range.from ? `${c.range.from}_${c.range.to}` : "all-time";
  return csvResponse(`timetrack-${kind}-${stamp.replace("_", "-to-")}.csv`, toCsv(headers, rows));
}
