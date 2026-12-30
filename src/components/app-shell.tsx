"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import wordmark from "@/assets/brand/aurora on dark.png";
import mark from "@/assets/brand/mark on dark.png";
import { AskClaude } from "@/components/ask-claude";
import { Icon, type IconName } from "@/components/icons";
import { setDisplay, type Display } from "@/lib/display";
import { formatHours, liveHours } from "@/lib/time";
import { stopTimer } from "@/app/(app)/time/actions";

export type NavItem = { href: string; label: string; icon: IconName; dot?: string; also?: string[] };
export type NavGroup = { label: string; items: NavItem[] };
type Running = { id: string; label: string; hours: number; timerStartedAt: string } | null;

const YEAR = 60 * 60 * 24 * 365;
const setCookie = (name: string, value: string | null) => {
  document.cookie = `${name}=${value ?? ""}; path=/; max-age=${value ? YEAR : 0}; samesite=lax`;
};


export function AppShell(props: {
  groups: NavGroup[]; settings: NavItem | null; /** Whether this person tracks time and expenses. */ track?: boolean; person: { name: string; initials: string; role: string };
  display: Display; color: string; notice: { text: string; href: string } | null;
  /** Questions to suggest, or null when Claude isn't switched on. */ ask: string[] | null;
  running: Running; format: "hhmm" | "decimal"; startCollapsed: boolean; signOut: () => Promise<void>; children: React.ReactNode;
}) {
  setDisplay(props.display); // before anything below writes a date or an amount
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(props.startCollapsed);
  const [open, setOpen] = useState(false); // the slide-out menu on phones

  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // On phones the menu always opens at full width.
  const mini = collapsed && !open;
  const isActive = (i: NavItem) => [i.href, ...(i.also ?? [])].some((h) => path === h || path.startsWith(h + "/"));
  const close = () => setOpen(false);
  const item = (i: NavItem) => (
    <Link key={i.href} href={i.href} onClick={close} title={mini ? i.label : undefined} aria-current={isActive(i) ? "page" : undefined}
      className={`relative flex min-h-9 items-center gap-3 rounded-lg px-2.5 py-1.5 ${mini ? "justify-center" : ""} ${isActive(i) ? "bg-white/15 font-semibold" : "hover:bg-white/10"}`}>
      <Icon name={i.icon} className={`h-5 w-5 ${isActive(i) ? "text-[#f3a873]" : ""}`} />
      <span className={mini ? "sr-only" : ""}>{i.label}</span>
      {i.dot && <span role="img" aria-label={i.dot} title={i.dot} className={`h-2 w-2 rounded-full bg-glow ring-2 ring-white/20 ${mini ? "absolute right-2 top-1" : "ml-auto"}`} />}
    </Link>
  );

  return (
    <div className="flex min-h-screen flex-1" style={{ "--nav": props.color } as React.CSSProperties}>
      {open && <div className="fixed inset-0 z-30 bg-black/50 md:hidden" onClick={close} />}
      <aside id="sidebar" style={{ background: props.color }} className={`fixed inset-y-0 left-0 z-40 flex flex-col overflow-y-auto px-3 pb-3 pt-4 text-white md:visible md:sticky md:top-0 md:h-screen md:shrink-0 md:translate-x-0 ${mini ? "w-[72px]" : "w-60"} ${open ? "" : "invisible -translate-x-full"}`}>
        <div className={`flex items-center pb-4 ${mini ? "flex-col gap-2" : "justify-between pl-1.5"}`}>
          <Link href={props.track === false ? "/reports" : "/time"} onClick={close} aria-label="Aurora Timetrack, home">
            {mini
              ? <Image src={mark} alt="" unoptimized priority className="h-10 w-auto" />
              : <><Image src={wordmark} alt="" unoptimized priority className="h-11 w-auto" /><span className="block pl-0.5 pt-1.5 text-[13px] font-medium tracking-wide text-chalk">Timetrack</span></>}
          </Link>
          <button type="button" className="hidden h-9 w-9 place-items-center rounded-lg text-chalk hover:bg-white/10 md:grid" aria-expanded={!collapsed} aria-controls="sidebar"
            aria-label={collapsed ? "Expand the sidebar" : "Collapse the sidebar"} title={collapsed ? "Expand" : "Collapse"}
            onClick={() => { setCollapsed(!collapsed); setCookie("tt-sidebar", collapsed ? null : "mini"); }}>
            <Icon name="sidebar" />
          </button>
        </div>

        {props.track !== false && <div className={`mb-2 space-y-2 border-b border-white/15 pb-4 ${mini ? "px-0.5" : ""}`}>
          <TimerButton running={props.running} format={props.format} mini={mini} onUse={close} />
          <div className={mini ? "space-y-2" : "grid grid-cols-2 gap-2"}>
            {([["/time?new=entry", "Time", "Add time"], ["/expenses?new=1", "Expense", "Track expense"]] as const).map(([href, word, label]) => (
              <Link key={href} href={href} onClick={close} aria-label={label} title={label} className="flex h-9 items-center justify-center gap-1.5 rounded-lg bg-white/10 text-sm font-medium text-white transition-colors hover:bg-white/20">
                <Icon name={mini && word === "Expense" ? "cash" : "plus"} className="h-4 w-4" />{!mini && word}
              </Link>
            ))}
          </div>
        </div>}

        <nav aria-label="Main" className="text-[15px]">
          {props.groups.map((g) => (
            <div key={g.label} className={mini ? "mt-1.5" : ""}>
              <div className={mini ? "sr-only" : "px-2.5 pb-1 pt-3 text-xs font-medium text-[#c3d0d4]"}>{g.label}</div>
              {g.items.map(item)}
            </div>
          ))}
        </nav>

        <div className="mt-auto border-t border-white/15 pt-2.5 text-[15px]">
          {props.ask && (
            <button type="button" aria-pressed={asking} title={mini ? "Ask Claude" : undefined} onClick={() => { close(); setAsking(!asking); }}
              className={`flex min-h-9 w-full items-center gap-3 rounded-lg px-2.5 py-1.5 ${mini ? "justify-center" : ""} ${asking ? "bg-white/15 font-semibold" : "hover:bg-white/10"}`}>
              <Icon name="sparkle" className={`h-5 w-5 ${asking ? "text-[#f3a873]" : ""}`} /><span className={mini ? "sr-only" : ""}>Ask Claude</span>
            </button>
          )}
          {props.settings && item(props.settings)}
          <div className={`mt-2 flex items-center gap-2.5 border-t border-white/15 pt-3 ${mini ? "flex-col" : "pl-1.5"}`}>
            <span aria-hidden="true" title={mini ? props.person.name : undefined} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-chalk text-[13px] font-semibold text-tarn">{props.person.initials}</span>
            <span className={mini ? "sr-only" : "min-w-0 flex-1 text-sm leading-tight"}>
              <span className="block truncate font-medium">{props.person.name}</span><span className="text-[13px] text-[#c3d0d4]">{props.person.role}</span>
            </span>
            <form action={props.signOut}>
              <button aria-label="Sign out" title="Sign out" className="grid h-9 w-9 place-items-center rounded-lg text-[#c3d0d4] transition-colors hover:bg-white/10 hover:text-white"><Icon name="exit" /></button>
            </form>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div style={{ background: props.color }} className="sticky top-0 z-20 flex h-14 items-center gap-3 px-3 text-white md:hidden">
          <button type="button" className="grid h-10 w-10 place-items-center rounded-lg hover:bg-white/10" aria-label="Open the menu" aria-expanded={open} aria-controls="sidebar" onClick={() => setOpen(true)}><Icon name="menu" /></button>
          <Image src={wordmark} alt="Aurora" unoptimized priority className="h-8 w-auto" />
          <span className="text-sm font-medium text-chalk">Timetrack</span>
          {props.ask && <button type="button" className="ml-auto grid h-10 w-10 place-items-center rounded-lg hover:bg-white/10" aria-label="Ask Claude" onClick={() => setAsking(true)}><Icon name="sparkle" /></button>}
        </div>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-16 pt-6 lg:px-8">
          {props.notice && <p role="status" className="mb-6 flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg bg-amber-50 px-3.5 py-2 text-sm text-amber-800"><Icon name="alert" className="h-[18px] w-[18px]" />{props.notice.text}<Link href={props.notice.href} className="ml-auto font-semibold underline underline-offset-2">Open that timesheet</Link></p>}
          {props.children}
        </main>
      </div>
      {props.ask && <AskClaude suggestions={props.ask} hidden={!asking} onClose={() => setAsking(false)} />}
    </div>
  );
}

/** Starts a timer from any page, and shows and stops the one that is running. */
function TimerButton({ running, format, mini, onUse }: { running: Running; format: "hhmm" | "decimal"; mini: boolean; onUse: () => void }) {
  const router = useRouter();
  const [now, setNow] = useState(() => Date.now());
  const [pending, start] = useTransition();
  const startedAt = running?.timerStartedAt;
  useEffect(() => {
    if (!startedAt) return;
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, [startedAt]);

  const elapsed = running ? formatHours(liveHours(running, Math.max(now, Date.parse(running.timerStartedAt))), format) : "";
  const label = running ? `Stop timer: ${running.label}` : "Start timer";
  return (
    <button type="button" disabled={pending} title={label} aria-label={running ? `${label}, ${elapsed}` : label}
      onClick={() => {
        if (!running) { onUse(); router.push("/time?new=timer"); return; }
        start(async () => { const r = await stopTimer(running.id); if (!r.ok) alert(r.error); });
      }}
      className={`flex w-full items-center rounded-lg bg-glow font-semibold text-on-glow shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_1px_2px_rgb(0_0_0/0.2)] transition-colors hover:bg-glow-hover disabled:opacity-60 ${mini ? "h-11 justify-center" : running ? "gap-3 px-3 py-2 text-left" : "h-11 justify-center gap-2 text-[15px]"}`}>
      {running
        ? <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-on-glow text-white"><Icon name="stop" className="h-3.5 w-3.5" /></span>
        : <Icon name="stopwatch" className="h-5 w-5" />}
      {!mini && (running
        ? <span className="min-w-0 leading-tight"><span suppressHydrationWarning className="block text-lg tabular-nums">{elapsed}</span><span className="block truncate text-xs font-medium">{running.label}</span></span>
        : "Start timer")}
    </button>
  );
}
