import { requireRole } from "@/lib/authz";
import { formatMoment } from "@/lib/time";
import { db } from "@/lib/db";

export const metadata = { title: "Data & backups" };

export default async function DataPage() {
  const user = await requireRole("ADMIN");
  const lastExports = await db.auditLog.findMany({
    where: { action: "export", entityType: { in: ["FullExport", "WeeklyExport"] } },
    include: { actor: true }, orderBy: { id: "desc" }, take: 8,
  });
  return (
    <div className="grid max-w-5xl gap-6 lg:grid-cols-2">
      <div className="card p-5">
        <h2 className="mb-2 font-bold">Download all data</h2>
        <p className="mb-4 text-sm text-slate-600">
          A zip of spreadsheets (CSV), one per table: people, clients, projects, time, expenses, invoices, time off and the audit log.
          It opens in Excel without this app. Downloads are recorded in the audit log.
        </p>
        <a href="/api/export" className="btn-primary">Download export (.zip)</a>
        <h3 className="mb-2 mt-6 text-sm font-semibold text-slate-500">Recent exports</h3>
        <ul className="space-y-1 text-sm">
          {lastExports.map((e) => (
            <li key={e.id.toString()}>
              {formatMoment(e.createdAt, user.timezone)}: {e.entityType === "WeeklyExport" ? "weekly copy to SharePoint" : `downloaded by ${e.actor?.firstName ?? "?"} ${e.actor?.lastName ?? ""}`}
            </li>
          ))}
          {lastExports.length === 0 && <li className="text-slate-500">None yet.</li>}
        </ul>
      </div>
      <div className="card p-5 text-sm text-slate-700">
        <h2 className="mb-2 font-bold text-slate-900">How your data is protected</h2>
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>Database restore to any second in the last 35 days.</li>
          <li>Database backups copied to a second Canadian region.</li>
          <li>Nightly encrypted copy that nobody can delete for 90 days, kept 7 years.</li>
          <li>Nightly encrypted copy at a second cloud provider.</li>
          <li>Receipt files versioned and recoverable for 90 days.</li>
          <li>The whole system can be rebuilt from code in GitHub.</li>
          <li>A restore is tested automatically every month.</li>
          <li>This export, copied to SharePoint every Sunday.</li>
        </ol>
        <p className="mt-3 text-slate-500">Details and recovery steps are in docs/Business Continuity Plan.md in the code repository.</p>
      </div>
    </div>
  );
}
