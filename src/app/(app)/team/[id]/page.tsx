import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/authz";
import { PageHeader, Badge } from "@/components/ui";
import { UserForm } from "../user-form";
import { Allowances } from "./allowances";
import { earnedLeave, fixedBalances, leaveData } from "@/lib/data/timeoff";
import { showHours } from "@/lib/leave";
import { WorkTerms } from "./work-terms";
import { formatMoment, todayIn, toISODate } from "@/lib/time";

const s = (v: unknown) => (v === null || v === undefined ? "" : String(Number(v)));

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("ADMIN");
  const u = await db.user.findUnique({
    where: { id: (await params).id },
    include: { projectAssignments: { where: { isActive: true }, include: { project: { include: { client: true } } } } },
  });
  if (!u) notFound();
  const data = await leaveData(todayIn(u.timezone), u.id);
  const year = Number(data.year.start.slice(0, 4));
  const [bal, types, overrides, terms, adjustments] = await Promise.all([
    fixedBalances(data, u.id),
    db.timeOffType.findMany({ where: { isActive: true, accrues: false }, orderBy: { name: "asc" } }),
    db.timeOffAllowance.findMany({ where: { userId: u.id, year } }),
    db.workTerm.findMany({ where: { userId: u.id }, orderBy: { effectiveFrom: "desc" } }),
    db.timeOffAdjustment.findMany({ where: { userId: u.id }, orderBy: { date: "desc" } }),
  ]);
  const earned = earnedLeave(data, u.id);
  return (
    <div>
      <PageHeader back={{ href: "/team", label: "Team" }} title={`${u.firstName} ${u.lastName}`} />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
        <UserForm u={{ id: u.id, email: u.email, firstName: u.firstName, lastName: u.lastName, role: u.role, isContractor: u.isContractor, allowNegativeTimeOff: u.allowNegativeTimeOff, autoApproveTimeOff: u.autoApproveTimeOff, timezone: u.timezone, province: u.province, isActive: u.isActive, weeklyCapacityHours: s(u.weeklyCapacityHours), defaultHourlyRate: s(u.defaultHourlyRate), costRate: s(u.costRate) }} />
        <WorkTerms userId={u.id} weekly={Number(u.weeklyCapacityHours)} yearStart={data.year.start} typeName={data.accruing?.name ?? "Vacation"}
          terms={terms.map((t) => ({ id: t.id, from: toISODate(t.effectiveFrom), payType: t.payType, weeklyHours: Number(t.weeklyHours), vacationHours: Number(t.vacationHours) }))}
          adjustments={adjustments.map((a) => ({ id: a.id, date: toISODate(a.date), hours: Number(a.hours), note: a.note }))}
          balance={earned.now ? showHours(earned.now.balance, earned.dayHours) : null} />
        </div>
        <div className="card h-fit p-5">
          <h2 className="mb-3 font-bold">Assigned projects</h2>
          <ul className="space-y-1.5 text-sm">
            {u.projectAssignments.map((a) => (
              <li key={a.id}>
                <Link href={`/projects/${a.projectId}`} className="text-brand-700 hover:underline">{a.project.name}</Link>
                <span className="text-slate-500"> · {a.project.client.name}</span> {a.isProjectManager && <Badge tone="brand">Project manager</Badge>}
              </li>
            ))}
            {u.projectAssignments.length === 0 && <li className="text-slate-500">None. Add them to projects from each project&apos;s edit page.</li>}
          </ul>
          <h2 className="mb-3 mt-6 font-bold">Other time off, {data.year.label}</h2>
          <Allowances userId={u.id} year={year} rows={types.map((t) => ({
            typeId: t.id, name: t.name, standard: Number(t.defaultAnnualHours),
            override: overrides.find((o) => o.typeId === t.id) ? Number(overrides.find((o) => o.typeId === t.id)!.hours) : null,
            used: bal.find((b) => b.typeId === t.id)?.used ?? 0,
          }))} />
          <p className="mt-4 text-xs text-slate-500">Last sign-in: {u.lastLoginAt ? formatMoment(u.lastLoginAt, u.timezone) : "never"}</p>
        </div>
      </div>
    </div>
  );
}
