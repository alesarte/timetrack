import { cookies } from "next/headers";
import { requireUser, hasRole, managedProjectIds } from "@/lib/authz";
import { db } from "@/lib/db";
import { getSettings, hoursFormat } from "@/lib/data/settings";
import { waitingFor } from "@/lib/data/approvals";
import { waitingProposals } from "@/lib/data/proposals";
import { signOut } from "@/auth";
import { AppShell, type NavGroup } from "@/components/app-shell";

const roleNames = { ADMIN: "Administrator", MANAGER: "Manager", MEMBER: "Team member" };

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const isManager = hasRole(user, "MANAGER");
  const isAdmin = hasRole(user, "ADMIN");

  // The orange dots use the same rules as the Approvals and Time off pages.
  const ids = await managedProjectIds(user);
  const [settings, running, weeks, leave, newProjects, jar] = await Promise.all([
    getSettings(),
    db.timeEntry.findFirst({ where: { userId: user.id, timerStartedAt: { not: null } }, include: { project: true, task: true } }),
    isManager ? db.timesheetSubmission.count({ where: waitingFor(ids) }) : 0,
    isManager ? db.timeOffRequest.count({ where: { status: "PENDING" } }) : 0,
    isAdmin ? db.projectProposal.count({ where: waitingProposals }) : 0,
    cookies(),
  ]);

  const groups: NavGroup[] = [
    { label: "Track", items: [
      { href: "/time", label: "Timesheet", icon: "clock" },
      { href: "/time-off", label: "Time off", icon: "calendar", dot: leave ? `${leave} request${leave === 1 ? "" : "s"} waiting` : undefined },
      { href: "/expenses", label: "Expenses", icon: "cash" },
    ] },
    ...(isManager ? [{ label: "Organize", items: [
      { href: "/team", label: "Team", icon: "team" as const },
      ...(isAdmin ? [{ href: "/manage/clients", label: "Clients", icon: "building" as const }] : []),
      { href: "/projects", label: "Projects", icon: "folder" as const, dot: newProjects ? `${newProjects} project${newProjects === 1 ? "" : "s"} to set up` : undefined },
      ...(isAdmin ? [{ href: "/manage/tasks", label: "Tasks", icon: "task" as const }] : []),
    ] }] : []),
    ...(isAdmin ? [{ label: "Bill", items: [{ href: "/invoices", label: "Invoices", icon: "document" as const }] }] : []),
    ...(isManager ? [{ label: "Review", items: [
      { href: "/approvals", label: "Approvals", icon: "check" as const, dot: weeks ? `${weeks} week${weeks === 1 ? "" : "s"} waiting` : undefined },
      { href: "/reports", label: "Reports", icon: "chart" as const },
    ] }] : []),
  ];

  return (
    <AppShell
      groups={groups}
      settings={isAdmin ? { href: "/manage/settings", label: "Settings", icon: "gear", also: ["/manage/expense-categories", "/manage/time-off-types", "/manage/time-off-setup", "/manage/holidays", "/manage/data", "/manage/import"] } : { href: "/settings", label: "Settings", icon: "gear" }}
      canReport={isManager}
      person={{ name: `${user.firstName} ${user.lastName}`, initials: `${user.firstName[0] ?? ""}${user.lastName[0] ?? ""}`.toUpperCase(), role: roleNames[user.role] }}
      running={running?.timerStartedAt ? { id: running.id, label: `${running.project.name}, ${running.task.name}`, hours: Number(running.hours), timerStartedAt: running.timerStartedAt.toISOString() } : null}
      format={hoursFormat(settings)}
      startCollapsed={jar.get("tt-sidebar")?.value === "mini"}
      signOut={async () => { "use server"; await signOut({ redirectTo: "/login" }); }}
    >
      {children}
    </AppShell>
  );
}
