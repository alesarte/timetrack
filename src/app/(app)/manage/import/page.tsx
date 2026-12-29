import { db } from "@/lib/db";
import { requireRole } from "@/lib/authz";
import { getSettings } from "@/lib/data/settings";
import type { ImportStats } from "@/lib/harvest/import";
import { formatMoment } from "@/lib/time";
import { Badge } from "@/components/ui";
import { ImportForm, AutoRefresh } from "./client";
import { expireStaleRuns } from "./actions";

export const metadata = { title: "Import from Harvest" };

const ORDER = ["clients", "contacts", "people", "tasks", "projects", "project tasks", "project people", "expense categories", "invoices", "payments", "time entries", "expenses"];
const byOrder = ([a]: [string, unknown], [b]: [string, unknown]) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99);

type RunStats = Partial<ImportStats> & { startedBy?: string; options?: { since: string | null; includeReceipts: boolean } };

export default async function ImportPage() {
  const user = await requireRole("ADMIN");
  await expireStaleRuns();
  const settings = await getSettings();
  const runs = await db.importRun.findMany({ where: { source: "harvest" }, orderBy: { startedAt: "desc" }, take: 10 });
  const running = runs.find((r) => r.status === "running");

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
      <div className="space-y-5">
        <div className="card space-y-3 p-5 text-sm text-slate-600">
          <h2 className="text-base font-bold text-slate-900">Copy your Harvest account into Timetrack</h2>
          <p>This brings across clients and contacts, people, tasks, projects with their rates and budgets, expense categories, time, expenses (with receipts if you choose), invoices and payments.</p>
          <p>Each record remembers its Harvest ID. Running the import again updates anything that changed in Harvest and adds anything new, without making duplicates. Projects you have edited in Timetrack keep your settings, and time you have moved to a new project stays there. You can keep using Harvest while you try Timetrack, then run a final import on the day you switch.</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>You need a Harvest <strong>administrator</strong>. In Harvest, open the Developers page (id.getharvest.com/developers), create a personal access token, and copy the token and the account ID shown with it.</li>
            <li>The token is used only while the import runs. It is not saved. Revoke it in Harvest when you&apos;ve finished.</li>
            <li>People are matched by email address. Someone who already exists here keeps their role. Harvest administrators come in as administrators and everyone else as team members. Project managers come across on each project. New people can sign in once their email is in your Microsoft 365 tenant.</li>
            <li>If a timer is running in Harvest, it is imported as stopped, with the hours recorded so far.</li>
          </ul>
        </div>
        {running ? <p className="card p-5 text-sm">An import is running. This page updates by itself.</p> : <ImportForm />}
      </div>

      <div className="space-y-4">
        <h2 className="font-bold">Import history</h2>
        {running && <AutoRefresh />}
        {runs.length === 0 && <p className="text-sm text-slate-500">No imports yet.</p>}
        {runs.map((r) => {
          const s = (r.stats ?? {}) as RunStats;
          const tone = r.status === "succeeded" ? "green" : r.status === "failed" ? "red" : "amber";
          const numeric = s.highestInvoiceNumber ? Number(s.highestInvoiceNumber) : null;
          return (
            <div key={r.id} className="card p-5 text-sm">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <Badge tone={tone}>{r.status === "running" ? `Running · ${s.phase ?? ""}` : r.status}</Badge>
                <span className="text-slate-500">
                  {formatMoment(r.startedAt, user.timezone)}{s.startedBy && ` by ${s.startedBy}`}
                  {r.finishedAt && ` · took ${Math.max(1, Math.round((r.finishedAt.getTime() - r.startedAt.getTime()) / 1000))}s`}
                  {s.options?.since && ` · time and expenses from ${s.options.since}`}
                </span>
              </div>
              {r.error && <p className="mb-2 rounded-md bg-red-50 p-2.5 text-red-700">{r.error}</p>}
              {s.counts && Object.keys(s.counts).length > 0 && (
                <table className="w-full">
                  <thead className="text-left text-xs text-slate-500"><tr><th className="py-1" /><th className="py-1 text-right">New</th><th className="py-1 text-right">Updated</th><th className="py-1 text-right">Unchanged</th><th className="py-1 text-right">Skipped</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {Object.entries(s.counts).sort(byOrder).map(([k, c]) => (
                      <tr key={k}>
                        <td className="py-1 capitalize">{k}</td>
                        <td className="py-1 text-right tabular-nums">{c.created}</td>
                        <td className="py-1 text-right tabular-nums">{c.updated}</td>
                        <td className="py-1 text-right tabular-nums text-slate-500">{c.unchanged}</td>
                        <td className={`py-1 text-right tabular-nums ${c.skipped ? "font-semibold text-amber-700" : "text-slate-500"}`}>{c.skipped}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {s.receipts && (s.receipts.saved > 0 || s.receipts.failed > 0) && <p className="mt-2">Receipts copied: {s.receipts.saved}{s.receipts.failed ? `, ${s.receipts.failed} couldn't be copied` : ""}</p>}
              {r.status === "succeeded" && numeric !== null && numeric >= settings.nextInvoiceNumber && (
                <p className="mt-2 rounded-md bg-amber-50 p-2.5 text-amber-800">
                  The highest Harvest invoice number is {s.highestInvoiceNumber}. To carry on the same sequence, go to Settings and set the next invoice number to {numeric + 1} (and clear the prefix if your Harvest numbers have none).
                </p>
              )}
              {s.warnings && s.warnings.length > 0 && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-amber-700">{s.warningCount} note{s.warningCount === 1 ? "" : "s"} to review</summary>
                  <ul className="mt-2 max-h-64 list-disc space-y-1 overflow-y-auto pl-5 text-slate-600">
                    {s.warnings.map((w, i) => <li key={i}>{w}</li>)}
                    {(s.warningCount ?? 0) > s.warnings.length && <li>…and {(s.warningCount ?? 0) - s.warnings.length} more.</li>}
                  </ul>
                </details>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
