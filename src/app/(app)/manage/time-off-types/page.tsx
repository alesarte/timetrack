import { requireRole } from "@/lib/authz";
import { db } from "@/lib/db";
import Link from "next/link";
import { TypeRow } from "./rows";

export const metadata = { title: "Time off types" };

export default async function TimeOffTypesPage() {
  await requireRole("ADMIN");
  const types = await db.timeOffType.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }] });
  return (
    <div className="max-w-4xl space-y-3">
      <p className="text-sm text-slate-500">Vacation is earned every two weeks, from the vacation hours on each person&apos;s Team page. Other types have a set number of hours each leave year; 0 means no limit.</p>
      <p><Link href="/manage/time-off-setup" className="btn-secondary">Set up time off from a file</Link></p>
      {types.map((t) => (
        <TypeRow key={t.id} t={{ id: t.id, name: t.name, isPaid: t.isPaid, requiresApproval: t.requiresApproval, defaultAnnualHours: Number(t.defaultAnnualHours), accrues: t.accrues, carryoverDays: t.carryoverDays === null ? null : Number(t.carryoverDays), isActive: t.isActive }} />
      ))}
      <div className="pt-3"><h2 className="mb-2 font-bold">New time off type</h2><TypeRow t={null} /></div>
    </div>
  );
}
