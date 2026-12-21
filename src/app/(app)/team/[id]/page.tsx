import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/authz";
import { PageHeader, Badge } from "@/components/ui";
import { UserForm } from "../user-form";
import { Allowances } from "./allowances";
import { balances } from "@/lib/data/timeoff";

const s = (v: unknown) => (v === null || v === undefined ? "" : String(Number(v)));

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("ADMIN");
  const u = await db.user.findUnique({
    where: { id: (await params).id },
    include: { projectAssignments: { where: { isActive: true }, include: { project: { include: { client: true } } } } },
  });
  if (!u) notFound();
  const year = new Date().getUTCFullYear();
  const [bal, types, overrides] = await Promise.all([
    balances(u.id, year),
    db.timeOffType.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.timeOffAllowance.findMany({ where: { userId: u.id, year } }),
  ]);
  return (
    <div>
      <PageHeader back={{ href: "/team", label: "Team" }} title={`${u.firstName} ${u.lastName}`} />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <UserForm u={{ ...u, weeklyCapacityHours: s(u.weeklyCapacityHours), defaultHourlyRate: s(u.defaultHourlyRate), costRate: s(u.costRate) }} />
        <div className="card h-fit p-5">
          <h2 className="mb-3 font-bold">Assigned projects</h2>
          <ul className="space-y-1.5 text-sm">
            {u.projectAssignments.map((a) => (
              <li key={a.id}>
                <Link href={`/projects/${a.projectId}`} className="text-brand-700 hover:underline">{a.project.name}</Link>
                <span className="text-slate-500"> · {a.project.client.name}</span> {a.isProjectManager && <Badge tone="brand">Manager</Badge>}
              </li>
            ))}
            {u.projectAssignments.length === 0 && <li className="text-slate-500">None. Add them to projects from each project&apos;s edit page.</li>}
          </ul>
          <h2 className="mb-3 mt-6 font-bold">Time off allowance {year}</h2>
          <Allowances userId={u.id} year={year} rows={types.map((t) => ({
            typeId: t.id, name: t.name, standard: Number(t.defaultAnnualHours),
            override: overrides.find((o) => o.typeId === t.id) ? Number(overrides.find((o) => o.typeId === t.id)!.hours) : null,
            used: bal.find((b) => b.typeId === t.id)?.used ?? 0,
          }))} />
          <p className="mt-4 text-xs text-slate-500">Last sign-in: {u.lastLoginAt ? u.lastLoginAt.toLocaleString("en-CA") : "never"}</p>
        </div>
      </div>
    </div>
  );
}
