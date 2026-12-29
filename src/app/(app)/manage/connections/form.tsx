"use client";
import { useState, useTransition } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { saveConnections, sendDextNow, testMailbox } from "./actions";

type S = { mailFrom: string; dextAddress: string; dextAutomatic: boolean; dextFrom: string; payrollTo: string; payrollCc: string; payrollDay: number | "" };

export function ConnectionsForm({ s, test }: { s: S; test: React.ReactNode }) {
  return (
    <div className="card p-5">
      <ActionForm action={saveConnections} submitLabel="Save connections" savedMessage="Connections saved." className="space-y-5">
        <div className="space-y-3">
          <h2 className="font-bold">Mailbox</h2>
          <Field label="Send from" hint="A company mailbox Timetrack is allowed to send from. A copy stays in its Sent Items."><input name="mailFrom" type="email" className="input max-w-md" defaultValue={s.mailFrom} /></Field>
        </div>
        <div className="space-y-3 border-t border-slate-100 pt-5">
          <h2 className="font-bold">Dext</h2>
          <Field label="Dext email address"><input name="dextAddress" type="email" className="input max-w-md" defaultValue={s.dextAddress} /></Field>
          <Field label="Send expenses dated from" hint="Earlier expenses are never sent."><input name="dextFrom" type="date" required className="input max-w-56" defaultValue={s.dextFrom} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="dextAutomatic" defaultChecked={s.dextAutomatic} /> Send last month&apos;s expenses on the 5th of each month</label>
        </div>
        <div className="space-y-3 border-t border-slate-100 pt-5">
          <h2 className="font-bold">Payroll email</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="To"><input name="payrollTo" className="input" defaultValue={s.payrollTo} /></Field>
            <Field label="Copy to"><input name="payrollCc" className="input" defaultValue={s.payrollCc} /></Field>
          </div>
          <Field label="Day of the month to send last month's report" hint="1 to 28. Leave empty to send it only from the payroll report."><input name="payrollDay" inputMode="numeric" className="input max-w-32" defaultValue={s.payrollDay} /></Field>
        </div>
      </ActionForm>
      {test}
    </div>
  );
}

function Do({ label, busy, disabled, ask, run }: { label: string; busy: string; disabled?: boolean; ask?: string; run: () => Promise<{ ok?: string; error?: string }> }) {
  const [pending, start] = useTransition();
  const [said, setSaid] = useState<{ ok?: string; error?: string } | null>(null);
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <button type="button" className="btn-secondary" disabled={pending || disabled} onClick={() => (!ask || confirm(ask)) && start(async () => setSaid(await run()))}>{pending ? busy : label}</button>
      {said && <p role="status" className={`text-sm ${said.error ? "text-red-700" : "text-green-700"}`}>{said.error ?? said.ok}</p>}
    </div>
  );
}

export const TestMailbox = ({ ready }: { ready: boolean }) => <Do label="Send me a test email" busy="Sending…" disabled={!ready} run={testMailbox} />;
export const SendDext = ({ count, ready, to }: { count: number; ready: boolean; to: string }) => <Do label="Send now" busy="Sending…" disabled={!ready} ask={`Send ${count} expense${count === 1 ? "" : "s"} to ${to}?`} run={sendDextNow} />;
