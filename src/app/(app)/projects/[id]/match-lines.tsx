"use client";
import { ActionForm } from "@/components/action-form";
import { matchInvoiceLines } from "../actions";

export function MatchLines({ projectId, stages, lines }: { projectId: string; stages: { id: string; name: string }[]; lines: { id: string; text: string; amount: string }[] }) {
  return (
    <ActionForm action={matchInvoiceLines.bind(null, projectId)} submitLabel="Save stages" className="border-t border-slate-100 p-4 text-sm">
      <h3 className="font-semibold">Which stage did these earlier invoice lines bill?</h3>
      <ul className="mt-2 space-y-2">
        {lines.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-3">
            <span className="min-w-60 flex-1">{l.text}</span><span className="tabular-nums">{l.amount}</span>
            <select name={`line.${l.id}`} aria-label="Stage" className="input w-60 py-1.5" defaultValue=""><option value="">Choose a stage…</option>{stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </li>
        ))}
      </ul>
    </ActionForm>
  );
}
