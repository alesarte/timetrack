import { cookies } from "next/headers";
import { currentAccountant, currentUser, isOwner, requireUser, hasRole, managedProjectIds, teamIds } from "@/lib/authz";
import { db } from "@/lib/db";
import { getSettings, hoursFormat } from "@/lib/data/settings";
import { displayFrom, navColor } from "@/lib/display";
import { reminders } from "@/lib/data/reminders";
import { weekToSubmit } from "@/lib/data/drafts";
import { formatDateShort, addDays, todayIn } from "@/lib/time";
import { waitingFor } from "@/lib/data/approvals";
import { waitingProposals } from "@/lib/data/proposals";
import { claude } from "@/lib/auto/run";
import { signOut } from "@/auth";
import { AppShell, type NavGroup } from "@/components/app-shell";

const roleNames = { ADMIN: "Administrator", MANAGER: "Team member", MEMBER: "Team member" };

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const out = async () => { "use server"; await signOut({ redirectTo: "/login" }); };
  // An accountant gets the reports and nothing else.
  const accountant = (await currentUser()) ? null : await currentAccountant();
  if (accountant) {
    const s = await getSettings(), words = accountant.name.split(/\s+/);
    return (
      <AppShell track={false} ask={null} settings={null} running={null} notice={null} signOut={out}
        groups={[{ label: "Review", items: [{ href: "/reports", label: "Reports", icon: "chart" }] }]}
        person={{ name: accountant.name, initials: `${words[0]?.[0] ?? ""}${words.length > 1 ? words.at(-1)![0] : ""}`.toUpperCase(), role: "Accountant" }}
        format={hoursFormat(s)} display={displayFrom(s)} color={navColor(s.navColor)} startCollapsed={(await cookies()).get("tt-sidebar")?.value === "mini"}>
        {children}
      </AppShell>
    );
  }
  const user = await requireUser(), owner = await isOwner();
  const isAdmin = hasRole(user, "ADMIN");

  // The orange dots use the same rules as the Approvals and Time off pages.
  const [projectIds, people] = await Promise.all([managedProjectIds(user), teamIds(user)]);
  const runsProjects = !projectIds || projectIds.length > 0, managesPeople = !people || people.length > 0;
  const [settings, running, weeks, leave, newProjects, jar] = await Promise.all([
    getSettings(),
    db.timeEntry.findFirst({ where: { userId: user.id, timerStartedAt: { not: null } }, include: { project: true, task: true } }),
    managesPeople ? db.timesheetSubmission.count({ where: waitingFor(people) }) : 0,
    isAdmin ? db.timeOffRequest.count({ where: { status: "PENDING" } }) : 0,
    isAdmin ? db.projectProposal.count({ where: waitingProposals }) : 0,
    cookies(),
  ]);

  const reminder = settings.remind && settings.remindInApp ? (await reminders(user.id))[0] : null;
  // Always on, whatever the deadline settings: nobody's week is submitted for them.
  const unsent = await weekToSubmit(user.id, todayIn(user.timezone), settings.weekStartsOn);
  const notice = unsent
    ? { text: `Your week of ${formatDateShort(unsent.start)} to ${formatDateShort(addDays(unsent.start, 6))} hasn't been submitted.${unsent.others ? ` ${unsent.others} other ${unsent.others === 1 ? "week is" : "weeks are"} waiting too.` : ""}`, href: `/time?date=${unsent.start}&view=week` }
    : reminder ? { text: reminder.text, href: "/time?view=week" } : null;

  const groups: NavGroup[] = [
    { label: "Track", items: [
      { href: "/time", label: "Timesheet", icon: "clock" },
      { href: "/time-off", label: "Time off", icon: "calendar", dot: leave ? `${leave} request${leave === 1 ? "" : "s"} waiting` : undefined },
      { href: "/expenses", label: "Expenses", icon: "cash" },
    ] },
    ...(runsProjects || managesPeople ? [{ label: "Organize", items: [
      ...(managesPeople ? [{ href: "/team", label: "Team", icon: "team" as const }] : []),
      ...(isAdmin ? [{ href: "/manage/clients", label: "Clients", icon: "building" as const }] : []),
      ...(runsProjects ? [{ href: "/projects", label: "Projects", icon: "folder" as const, dot: newProjects ? `${newProjects} project${newProjects === 1 ? "" : "s"} to set up` : undefined }] : []),
      ...(isAdmin ? [{ href: "/manage/tasks", label: "Tasks", icon: "task" as const }] : []),
    ] }] : []),
    ...(isAdmin ? [{ label: "Bill", items: [{ href: "/invoices", label: "Invoices", icon: "document" as const }] }] : []),
    ...(runsProjects || managesPeople ? [{ label: "Review", items: [
      ...(managesPeople ? [{ href: "/approvals", label: "Approvals", icon: "check" as const, dot: weeks ? `${weeks} week${weeks === 1 ? "" : "s"} waiting` : undefined }] : []),
      ...(runsProjects ? [{ href: "/reports", label: "Reports", icon: "chart" as const }] : []),
      ...(owner ? [{ href: "/costs", label: "Costs", icon: "cash" as const }] : []),
    ] }] : []),
  ];

  const ask = claude() ? [
    ...(isAdmin ? ["What work hasn't been invoiced yet, by client?", "Which invoices are overdue?"] : []),
    ...(runsProjects ? ["Which projects are close to their budget?"] : []),
    "How many hours have I tracked this week?",
    "How much vacation do I have left?",
    ...(isAdmin ? [] : ["Who is away this month?"]),
  ] : null;

  return (
    <AppShell
      ask={ask}
      groups={groups}
      settings={isAdmin ? { href: "/manage/settings", label: "Settings", icon: "gear", also: ["/manage/invoice-settings", "/manage/managers", "/manage/accountants", "/manage/connections", "/manage/expense-categories", "/manage/time-off-types", "/manage/time-off-setup", "/manage/holidays", "/manage/data", "/manage/import"] } : { href: "/settings", label: "Settings", icon: "gear" }}
      person={{ name: `${user.firstName} ${user.lastName}`, initials: `${user.firstName[0] ?? ""}${user.lastName[0] ?? ""}`.toUpperCase(), role: roleNames[user.role] }}
      running={running?.timerStartedAt ? { id: running.id, label: `${running.project.name}, ${running.task.name}`, hours: Number(running.hours), timerStartedAt: running.timerStartedAt.toISOString() } : null}
      format={hoursFormat(settings)}
      display={displayFrom(settings)}
      color={navColor(settings.navColor)}
      notice={notice}
      startCollapsed={jar.get("tt-sidebar")?.value === "mini"}
      signOut={out}
    >
      {children}
    </AppShell>
  );
}
