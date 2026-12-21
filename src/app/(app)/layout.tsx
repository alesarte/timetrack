import Link from "next/link";
import { requireUser, hasRole } from "@/lib/authz";
import { signOut } from "@/auth";
import { NavLinks } from "@/components/nav-links";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const isManager = hasRole(user, "MANAGER");
  const isAdmin = hasRole(user, "ADMIN");

  const items = [
    { href: "/time", label: "Time" },
    { href: "/expenses", label: "Expenses" },
    { href: "/time-off", label: "Time Off" },
    ...(isManager ? [{ href: "/projects", label: "Projects" }] : []),
    ...(isManager ? [{ href: "/team", label: "Team" }] : []),
    ...(isManager ? [{ href: "/reports", label: "Reports" }] : []),
    ...(isManager ? [{ href: "/approvals", label: "Approvals" }] : []),
    ...(isAdmin ? [{ href: "/invoices", label: "Invoices" }] : []),
    ...(isAdmin ? [{ href: "/manage", label: "Manage" }] : []),
  ];

  return (
    <>
      <header className="sticky top-0 z-30 bg-nav">
        <div className="mx-auto flex h-14 max-w-7xl items-stretch gap-6 px-4">
          <Link href="/time" className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-brand-600 font-black text-white">T</span>
            <span className="hidden font-bold text-white sm:inline">Timetrack</span>
          </Link>
          <NavLinks items={items} />
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden text-sm text-slate-300 md:inline">
              {user.firstName} {user.lastName}
            </span>
            <form action={async () => { "use server"; await signOut({ redirectTo: "/login" }); }}>
              <button className="rounded-md px-2.5 py-1.5 text-sm text-slate-300 hover:bg-nav-hover hover:text-white">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">{children}</main>
    </>
  );
}
