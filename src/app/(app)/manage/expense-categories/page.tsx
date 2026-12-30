import { requireRole } from "@/lib/authz";
import { db } from "@/lib/db";
import { toRate } from "@/lib/data/mileage";
import { CategoryRow } from "./rows";

export const metadata = { title: "Expense categories" };

export default async function ExpenseCategoriesPage() {
  await requireRole("ADMIN");
  const cats = await db.expenseCategory.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }], include: { rates: { orderBy: { startsOn: "desc" } } } });
  return (
    <div className="max-w-4xl space-y-3">
      <p className="text-sm text-slate-500">Give a category a unit price (for example mileage per km) and people enter units instead of an amount.</p>
      {cats.map((c) => (
        <CategoryRow key={c.id} c={{ id: c.id, name: c.name, unitName: c.unitName, unitPrice: c.unitPrice ? Number(c.unitPrice) : null, isActive: c.isActive, followsCra: c.followsCra, rates: c.rates.map((r) => ({ id: r.id, source: r.source, ...toRate(r) })) }} />
      ))}
      <div className="pt-3"><h2 className="mb-2 font-bold">New category</h2><CategoryRow c={null} /></div>
    </div>
  );
}
