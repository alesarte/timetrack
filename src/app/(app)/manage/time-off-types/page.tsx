import { db } from "@/lib/db";
import { TypeRow } from "./rows";

export const metadata = { title: "Time off types" };

export default async function TimeOffTypesPage() {
  const types = await db.timeOffType.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }] });
  return (
    <div className="max-w-4xl space-y-3">
      <p className="text-sm text-slate-500">Annual hours are each person&apos;s default allowance per calendar year. Change an individual&apos;s allowance on their Team page.</p>
      {types.map((t) => (
        <TypeRow key={t.id} t={{ id: t.id, name: t.name, isPaid: t.isPaid, requiresApproval: t.requiresApproval, defaultAnnualHours: Number(t.defaultAnnualHours), isActive: t.isActive }} />
      ))}
      <div className="pt-3"><h2 className="mb-2 font-bold">New time off type</h2><TypeRow t={null} /></div>
    </div>
  );
}
