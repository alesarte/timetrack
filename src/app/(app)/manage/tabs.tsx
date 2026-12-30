"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "/manage/settings", label: "Preferences" },
  { href: "/manage/invoice-settings", label: "Invoices" },
  { href: "/manage/managers", label: "Managers" },
  { href: "/manage/accountants", label: "Accountants" },
  { href: "/manage/expense-categories", label: "Expense categories" },
  { href: "/manage/time-off-types", label: "Time off types" },
  { href: "/manage/holidays", label: "Holidays" },
  { href: "/manage/connections", label: "Connections" },
  { href: "/manage/data", label: "Data & backups" },
  { href: "/manage/import", label: "Harvest import" },
];

/** Clients and Tasks have their own places in the sidebar, so they stand alone. Everything else is a tab of Settings. */
export function ManageHead() {
  const path = usePathname();
  const own = path.startsWith("/manage/clients") ? "Clients" : path.startsWith("/manage/tasks") ? "Tasks" : null;
  if (own) return path.split("/").length > 3 ? null : <h1 className="page-title mb-6">{own}</h1>;
  return (
    <>
    <h1 className="page-title mb-3">Settings</h1>
    <div className="mb-6 flex flex-wrap gap-x-1 border-b border-slate-200">
      {items.map((i) => (
        <Link key={i.href} href={i.href}
          className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${path.startsWith(i.href) || (i.href === "/manage/time-off-types" && path === "/manage/time-off-setup") ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
          {i.label}
        </Link>
      ))}
    </div>
    </>
  );
}
