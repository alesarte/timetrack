import { requireRole } from "@/lib/authz";
import { db } from "@/lib/db";
import { ManagersForm } from "./form";

export const metadata = { title: "Managers" };

export default async function ManagersPage() {
  await requireRole("ADMIN");
  const people = await db.user.findMany({ where: { isActive: true }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true, managerId: true } });
  return (
    <div className="max-w-2xl">
      <h2 className="text-lg font-bold">Timesheet managers</h2>
      <p className="mb-4 mt-1 text-sm text-slate-600">A manager sees and approves the weekly timesheets of the people assigned to them, along with the expenses submitted with those weeks. Administrators can approve anyone&apos;s. Project managers are chosen separately, on each project.</p>
      <ManagersForm key={people.map((p) => p.managerId).join()} people={people.map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}`, managerId: people.some((m) => m.id === p.managerId) ? p.managerId! : "" }))} />
    </div>
  );
}
