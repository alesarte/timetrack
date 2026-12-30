import { requireOwner } from "@/lib/authz";
import { CostTabs } from "./tabs";

export default async function CostsLayout({ children }: { children: React.ReactNode }) {
  await requireOwner();
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3"><h1 className="page-title">Costs</h1><p className="text-sm text-slate-600">Only you can see this section.</p></div>
      <CostTabs />
      {children}
    </div>
  );
}
