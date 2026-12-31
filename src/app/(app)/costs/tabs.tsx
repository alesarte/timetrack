"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [["/costs", "People"], ["/costs/projects", "Projects"], ["/costs/bonus", "Bonus"], ["/costs/setup", "Setup"]] as const;

export function CostTabs() {
  const at = usePathname(), path = at.startsWith("/costs/people/") ? "/costs" : at;
  return (
    <nav aria-label="Costs" className="mb-6 flex flex-wrap gap-x-1 border-b border-slate-200">
      {TABS.map(([href, label]) => <Link key={href} href={href} aria-current={path === href ? "page" : undefined} className={`border-b-2 px-3 py-2 text-sm font-medium ${path === href ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>{label}</Link>)}
    </nav>
  );
}
