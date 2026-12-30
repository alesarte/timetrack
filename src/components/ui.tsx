import Link from "next/link";
import { Icon } from "@/components/icons";

export function PageHeader(props: { title: string; actions?: React.ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-6">
      {props.back && <Link href={props.back.href} className="mb-2 inline-flex items-center gap-1 text-sm text-brand-700 hover:underline"><Icon name="back" className="h-4 w-4" />{props.back.label}</Link>}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="page-title">{props.title}</h1>
        <div className="ml-auto flex flex-wrap gap-2">{props.actions}</div>
      </div>
    </div>
  );
}

export function Badge({ children, tone = "slate" }: { children: React.ReactNode; tone?: "slate" | "green" | "amber" | "red" | "brand" }) {
  const tones = {
    slate: "bg-slate-100 text-slate-600",
    green: "bg-green-100 text-green-800",
    amber: "bg-amber-100 text-amber-800",
    red: "bg-red-100 text-red-700",
    brand: "bg-brand-100 text-brand-700",
  };
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-[13px] font-medium ${tones[tone]}`}>{children}</span>;
}

/** Budget bar: turns amber past 80% and red over budget. */
export function ProgressBar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? (value / max) * 100 : 0;
  const color = pct > 100 ? "bg-red-500" : pct >= 80 ? "bg-amber-500" : "bg-bar";
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full ${color}`} style={{ width: `${Math.min(100, pct)}%` }} />
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="card p-10 text-center text-slate-500">{children}</div>;
}

export { money } from "@/lib/display";

export function Tabs({ items, active }: { items: { href: string; label: string }[]; active: string }) {
  return (
    <div className="mb-6 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-200">
      {items.map((i) => (
        <Link key={i.href} href={i.href}
          className={`border-b-2 px-4 py-2 text-sm font-medium ${i.href === active ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
          {i.label}
        </Link>
      ))}
    </div>
  );
}

/** Back and forward through weeks, months or years, with what is showing in between. */
export function Stepper({ back, next, children }: { back: [href: string, label: string]; next: [href: string, label: string]; children?: React.ReactNode }) {
  return (
    <div className="stepper">
      <Link href={back[0]} aria-label={back[1]} title={back[1]} className="stepper-arrow"><Icon name="back" className="h-4 w-4" /></Link>
      {children}
      <Link href={next[0]} aria-label={next[1]} title={next[1]} className="stepper-arrow"><Icon name="next" className="h-4 w-4" /></Link>
    </div>
  );
}

/** A small set of views to switch between. */
export function Switch({ items, label }: { label: string; items: { href: string; label: string; on: boolean }[] }) {
  return (
    <nav aria-label={label} className="switch">
      {items.map((i) => <Link key={i.label} href={i.href} aria-current={i.on ? "page" : undefined} className="switch-item">{i.label}</Link>)}
    </nav>
  );
}
