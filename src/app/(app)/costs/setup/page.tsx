import Link from "next/link";
import { requireOwner } from "@/lib/authz";
import { loadPlans } from "@/lib/data/costs";
import { getSettings } from "@/lib/data/settings";
import { NEW_PLAN, newPerson } from "@/lib/costs";
import { db } from "@/lib/db";
import { formatDate, todayIn } from "@/lib/time";
import { CostFile, PlanEditor } from "./editor";

export const metadata = { title: "Cost setup" };

export default async function CostSetupPage({ searchParams }: { searchParams: Promise<{ from?: string; copy?: string }> }) {
  const user = await requireOwner(), sp = await searchParams, today = todayIn(user.timezone);
  const [{ plans, unreadable }, users, settings] = await Promise.all([
    loadPlans(), getSettings().then(() => db.user.findMany({ where: { isActive: true }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], include: { workTerms: { orderBy: { effectiveFrom: "desc" }, take: 1 } } })), getSettings(),
  ]);
  const team = users.map((u) => newPerson({ key: u.id, userId: u.id, name: `${u.firstName} ${u.lastName}`, weeklyHours: Number(u.workTerms[0]?.weeklyHours ?? u.weeklyCapacityHours), billRate: Number(u.defaultHourlyRate ?? 0), province: u.province }));
  const current = plans.find((p) => p.effectiveFrom === sp.from) ?? plans.filter((p) => p.effectiveFrom <= today).at(-1) ?? plans.at(-1);
  const copying = sp.copy === "1" && current, start = !current || copying ? "" : current.effectiveFrom;
  return (
    <div>
      {unreadable > 0 && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{unreadable} saved {unreadable === 1 ? "set of costs" : "sets of costs"} can&apos;t be opened, because the app&apos;s sign-in secret has changed since. Load the copy you downloaded to bring {unreadable === 1 ? "it" : "them"} back.</p>}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {plans.map((p) => <Link key={p.effectiveFrom} href={`/costs/setup?from=${p.effectiveFrom}`} aria-current={p.effectiveFrom === start ? "page" : undefined} className={p.effectiveFrom === start ? "btn-secondary border-brand-600 font-semibold text-brand-700" : "btn-secondary"}>From {formatDate(p.effectiveFrom)}</Link>)}
        {current && <Link href={`/costs/setup?from=${current.effectiveFrom}&copy=1`} className="btn-secondary">Copy for a new date</Link>}
        <span className="ml-auto"><CostFile hasPlans={plans.length > 0} /></span>
      </div>
      <PlanEditor key={`${start}${sp.copy ?? ""}${current?.effectiveFrom ?? ""}`} start={start} plan={current?.plan ?? { ...NEW_PLAN, people: team }} team={team} currency={settings.currency} saved={Boolean(start)} />
    </div>
  );
}
