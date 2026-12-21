"use client";
import { useActionState, useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Field } from "@/components/action-form";
import { checkHarvest, startImport, type PreviewState, type StartState } from "./actions";

export function ImportForm() {
  const [preview, checkAction, checking] = useActionState<PreviewState, FormData>(checkHarvest, undefined);
  const [started, startAction, starting] = useActionState<StartState, FormData>(startImport, undefined);
  const [, startTransition] = useTransition();
  const ref = useRef<HTMLFormElement>(null);
  const submit = (action: (fd: FormData) => void) => {
    if (!ref.current?.reportValidity()) return;
    const fd = new FormData(ref.current);
    startTransition(() => action(fd));
  };

  return (
    <form ref={ref} className="card space-y-4 p-5" onSubmit={(e) => e.preventDefault()} autoComplete="off">
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <Field label="Account ID"><input name="accountId" inputMode="numeric" required className="input" /></Field>
        <Field label="Personal access token"><input name="token" type="password" required className="input" autoComplete="off" spellCheck={false} /></Field>
      </div>
      <button type="button" className="btn-secondary" disabled={checking} onClick={() => submit(checkAction)}>{checking ? "Checking…" : "Check connection"}</button>
      {preview?.error && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-700">{preview.error}</p>}
      {preview?.preview && (
        <div className="rounded-md bg-slate-50 p-3 text-sm">
          <p className="mb-2">Connected to <strong>{preview.preview.account}</strong> as {preview.preview.user}{preview.preview.isAdmin ? " (administrator)" : ""}.</p>
          {!preview.preview.isAdmin && <p className="mb-2 font-semibold text-red-700">This person isn&apos;t a Harvest administrator, so the import can&apos;t read everyone&apos;s time.</p>}
          <ul className="grid grid-cols-2 gap-x-4 gap-y-0.5">
            {preview.preview.counts.map(([label, n]) => <li key={label} className="flex justify-between"><span>{label}</span><span className="tabular-nums">{n.toLocaleString("en-CA")}</span></li>)}
          </ul>
        </div>
      )}
      {preview?.preview?.isAdmin && (
        <>
          <Field label="Time and expenses from (optional)" hint="Leave empty to bring across everything. Clients, projects, people and invoices are always imported in full.">
            <input type="date" name="since" className="input" />
          </Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="includeReceipts" defaultChecked /> Copy expense receipts (slower)</label>
          <button type="button" className="btn-primary" disabled={starting} onClick={() => submit(startAction)}>{starting ? "Starting…" : "Start import"}</button>
        </>
      )}
      {started?.error && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-700">{started.error}</p>}
    </form>
  );
}

/** Reloads the page every few seconds while an import runs. */
export function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [router]);
  return null;
}
