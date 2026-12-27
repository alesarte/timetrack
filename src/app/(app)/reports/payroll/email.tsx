"use client";
import { useState, useTransition } from "react";
import { emailPayroll } from "../../manage/connections/actions";

export function EmailPayroll({ by, date, to, period }: { by: string; date: string; to: string; period: string }) {
  const [pending, start] = useTransition();
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <>
      <button className="btn-primary" disabled={pending} onClick={() => confirm(`Email payroll hours for ${period} to ${to}?`) && start(async () => { const r = await emailPayroll(by, date); setSaid({ ok: !r.error, text: r.error ?? "Sent." }); })}>{pending ? "Sending…" : "Email it"}</button>
      {said && <p role="status" className={`self-center text-sm ${said.ok ? "text-green-700" : "text-red-700"}`}>{said.text}</p>}
    </>
  );
}
