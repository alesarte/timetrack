import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/authz";
import { getSettings } from "@/lib/data/settings";
import { toRate, unitsThisYear } from "@/lib/data/mileage";
import { trackableProjects } from "@/lib/data/projects";
import { addDays, formatDateShort, parseISODate, startOfWeek, todayIn, toISODate } from "@/lib/time";
import { lockedThrough } from "@/lib/deadline";
import { money } from "@/components/ui";
import { ExpenseList } from "./expense-list";

export const metadata = { title: "Expenses" };

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ week?: string; new?: string }> }) {
  const user = await requireUser();
  const settings = await getSettings();
  const sp = await searchParams;
  const today = todayIn(user.timezone);
  const weekStart = startOfWeek(sp.week && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? sp.week : today, settings.weekStartsOn);
  const weekEnd = addDays(weekStart, 6);

  const [expenses, projects, categories, submission] = await Promise.all([
    db.expense.findMany({
      where: { userId: user.id, spentDate: { gte: parseISODate(weekStart), lte: parseISODate(weekEnd) } },
      include: { project: { include: { client: true } }, category: true },
      orderBy: [{ spentDate: "asc" }, { createdAt: "asc" }],
    }),
    trackableProjects(user.id),
    db.expenseCategory.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, include: { rates: true } }),
    db.timesheetSubmission.findUnique({ where: { userId_weekStart: { userId: user.id, weekStart: parseISODate(weekStart) } } }),
  ]);
  // This year's units and last year's cover any date someone is likely to enter.
  const years = [Number(today.slice(0, 4)) - 1, Number(today.slice(0, 4)), Number(today.slice(0, 4)) + 1];
  const unitIds = categories.filter((c) => c.rates.some((r) => r.tierUnits)).map((c) => c.id);
  const used = new Map(await Promise.all(years.map(async (y) => [y, await unitsThisYear(user.id, unitIds, y)] as const)));
  const through = user.role === "ADMIN" || submission?.status === "REJECTED" ? null : lockedThrough(settings);
  const total = expenses.reduce((s, e) => s + Number(e.totalCost), 0);

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="flex overflow-hidden rounded-md border border-slate-300 bg-surface">
          <Link aria-label="Previous week" href={`/expenses?week=${addDays(weekStart, -7)}`} className="px-3 py-1.5 text-slate-600 hover:bg-slate-100">‹</Link>
          <Link aria-label="Next week" href={`/expenses?week=${addDays(weekStart, 7)}`} className="border-l border-slate-300 px-3 py-1.5 text-slate-600 hover:bg-slate-100">›</Link>
        </div>
        <h1 className="page-title">Expenses: {formatDateShort(weekStart)} – {formatDateShort(weekEnd)}</h1>
        {(today < weekStart || today > weekEnd) && <Link href="/expenses" className="text-sm font-medium text-brand-700 hover:underline">Return to this week</Link>}
        <span className="ml-auto text-lg font-bold tabular-nums">{money(total, settings.currency)}</span>
      </div>
      <ExpenseList
        key={sp.new ? "new" : "list"}
        openNew={Boolean(sp.new)}
        today={today >= weekStart && today <= weekEnd ? today : weekStart}
        weekStart={weekStart}
        submissionStatus={submission?.status ?? null}
        hasUnsubmitted={expenses.some((e) => e.status === "UNSUBMITTED" || e.status === "REJECTED")}
        projects={projects}
        categories={categories.map((c) => ({ id: c.id, name: c.name, unitName: c.unitName, unitPrice: c.unitPrice ? Number(c.unitPrice) : null, rates: c.rates.map(toRate), used: Object.fromEntries(years.map((y) => [y, used.get(y)?.get(c.id) ?? 0])) }))}
        reimbursement={settings.allowReimbursement}
        rateMissing={categories.some((c) => c.followsCra && !c.rates.some((r) => toISODate(r.startsOn) >= `${today.slice(0, 4)}-01-01`))}
        expenses={expenses.map((e) => ({
          id: e.id, date: toISODate(e.spentDate), projectId: e.projectId, project: `${e.project.client.name} – ${e.project.name}`,
          categoryId: e.categoryId, category: e.category.name, notes: e.notes, units: e.units ? Number(e.units) : null,
          totalCost: Number(e.totalCost), isBillable: e.isBillable, isReimbursable: e.isReimbursable, status: e.status,
          hasReceipt: Boolean(e.receiptBlobPath), receiptName: e.receiptFileName,
          locked: Boolean(e.invoiceId) || e.status === "SUBMITTED" || (e.status === "APPROVED" && settings.lockApprovedTime) || Boolean(through && toISODate(e.spentDate) <= through),
        }))}
      />
    </div>
  );
}
