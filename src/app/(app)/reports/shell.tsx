import Link from "next/link";
import { formatDateShort } from "@/lib/time";
import { qs, type SP } from "@/lib/data/report-context";
import { RangePicker } from "./range-picker";

const TABS = [
  ["/reports", "Time"], ["/reports/detailed", "Detailed time"], ["/reports/expenses", "Expenses"],
  ["/reports/uninvoiced", "Uninvoiced"], ["/reports/time-off", "Time off"], ["/reports/payroll", "Payroll"],
] as const;

const ADMIN_ONLY = ["/reports/uninvoiced", "/reports/payroll"];

export function ReportTabs({ active, isAdmin, carry }: { active: string; isAdmin: boolean; carry: string }) {
  return (
    <div className="mb-5 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-200">
      {TABS.filter(([href]) => isAdmin || !ADMIN_ONLY.includes(href)).map(([href, label]) => (
        <Link key={href} href={href === "/reports/payroll" ? href : href + carry}
          className={`whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium ${active === href ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
          {label}
        </Link>
      ))}
    </div>
  );
}

export function ReportShell(props: {
  active: string; sp: SP; isAdmin: boolean;
  range: { preset: string; from: string | null; to: string | null };
  labels: { client?: string; project?: string; task?: string; person?: string };
  exportKind?: string; children: React.ReactNode; showBillableFilter?: boolean; showUpcomingFilter?: boolean;
}) {
  const { sp, range, labels } = props;
  // Keep the date range and filters when switching tabs; drop the grouping.
  const carry = qs(sp, { group: null });
  const chips: [string, string | undefined][] = [["client", labels.client], ["project", labels.project], ["task", labels.task], ["person", labels.person]];
  const rangeText = range.from && range.to ? `${formatDateShort(range.from)} ${range.from.slice(0, 4)} – ${formatDateShort(range.to)} ${range.to.slice(0, 4)}` : "All time";
  return (
    <div>
      <h1 className="page-title mb-4">Reports</h1>
      <ReportTabs active={props.active} isAdmin={props.isAdmin} carry={carry} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <RangePicker preset={range.preset} from={range.from} to={range.to} />
        <span className="text-sm text-slate-500">{rangeText}</span>
        <div className="ml-auto flex flex-wrap items-center gap-3 text-sm">
          {props.showBillableFilter !== false && (
            <span className="flex overflow-hidden rounded-md border border-slate-300 bg-surface">
              {([[null, "All"], ["yes", "Billable"], ["no", "Non-billable"]] as const).map(([v, l]) => (
                <Link key={l} href={props.active + qs(sp, { billable: v })} className={`px-2.5 py-1.5 ${(sp.billable ?? null) === v ? "bg-tarn text-white" : "hover:bg-slate-100"}`}>{l}</Link>
              ))}
            </span>
          )}
          <Link href={props.active + qs(sp, { approved: sp.approved === "1" ? null : "1" })} className="flex items-center gap-1.5">
            <span className={`inline-block h-4 w-4 rounded border ${sp.approved === "1" ? "border-brand-600 bg-brand-600" : "border-slate-400 bg-surface"}`} /> Approved only
          </Link>
          {props.showUpcomingFilter && (
            <Link href={props.active + qs(sp, { upcoming: sp.upcoming === "1" ? null : "1" })} className="flex items-center gap-1.5" title="Holidays are filled in ahead of time. They count here once the day comes, unless you tick this.">
              <span className={`inline-block h-4 w-4 rounded border ${sp.upcoming === "1" ? "border-brand-600 bg-brand-600" : "border-slate-400 bg-surface"}`} /> Count upcoming holidays
            </Link>
          )}
          {props.exportKind && (
            <a href={`/api/reports/${props.exportKind}${qs(sp, {})}`} className="btn-secondary">Export CSV</a>
          )}
        </div>
      </div>
      {chips.some(([, v]) => v) && (
        <div className="mb-4 flex flex-wrap gap-2 text-sm">
          {chips.filter(([, v]) => v).map(([k, v]) => (
            <Link key={k} href={props.active + qs(sp, { [k]: null })} className="rounded-full bg-brand-100 px-3 py-1 text-brand-700 hover:bg-brand-50" title="Remove filter">
              {k === "person" ? "Person" : k[0].toUpperCase() + k.slice(1)}: {v} ✕
            </Link>
          ))}
        </div>
      )}
      {props.children}
    </div>
  );
}

export function SummaryBar({ items }: { items: [string, string, string?][] }) {
  return (
    <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(170px,1fr))]">
      {items.map(([label, value, sub]) => (
        <div key={label} className="card p-4">
          <div className="text-sm text-slate-500">{label}</div>
          <div className="mt-1 text-2xl font-semibold text-brand-700 tabular-nums">{value}</div>
          {sub && <div className="text-xs text-slate-500">{sub}</div>}
        </div>
      ))}
    </div>
  );
}
