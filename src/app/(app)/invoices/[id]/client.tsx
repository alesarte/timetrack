"use client";
import { Icon } from "@/components/icons";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ActionForm, Field } from "@/components/action-form";
import { money } from "@/components/ui";
import type { MessageKind } from "@/lib/invoice-text";
import { formatDate } from "@/lib/time";
import { closeInvoice, deleteInvoice, deletePayment, emailInvoice, markSent, recordPayment, reopenInvoice, retryQuickBooks, returnToDraft } from "../actions";

type Result = { ok: boolean; error?: string };
type Person = { email: string; name: string | null };
const TITLES: Record<MessageKind, string> = { invoice: "Send invoice", reminder: "Send a reminder", thanks: "Send a thank-you" };

export function InvoiceActions(p: {
  id: string; status: string; paid: boolean; balance: number; currency: string; today: string; linked: number;
  messages: Record<MessageKind, { subject: string; body: string }>; people: Person[]; from: string | null; breakdown: boolean;
}) {
  const [pending, start] = useTransition(), router = useRouter();
  const [error, setError] = useState<string | null>(null), [note, setNote] = useState<string | null>(null);
  const [open, setOpen] = useState<MessageKind | "pay" | null>(null);
  const run = (fn: () => Promise<Result>, confirmText?: string, then?: () => void) => {
    if (confirmText && !confirm(confirmText)) return;
    start(async () => { const r = await fn(); setError(r.ok ? null : r.error ?? "Failed."); if (r.ok) then?.(); });
  };
  const draft = p.status === "DRAFT", owing = p.status === "OPEN", item = "block w-full px-4 py-2 text-left hover:bg-slate-100 disabled:opacity-50";
  const menu = [
    draft && ["Mark as sent without emailing", () => run(() => markSent(p.id), "Mark this invoice as sent? Its time and expenses will be locked.")],
    owing && ["Send the invoice again", () => setOpen("invoice")], owing && ["Send a reminder", () => setOpen("reminder")], p.paid && ["Send a thank-you", () => setOpen("thanks")],
    owing && !p.paid && ["Return to draft to edit", () => run(() => returnToDraft(p.id), "Return this invoice to draft so it can be edited?")],
    owing && ["Write off the balance", () => run(() => closeInvoice(p.id), `Write off the ${money(p.balance, p.currency)} still owing? The invoice will be closed.`)],
    p.status === "CLOSED" && ["Reopen", () => run(() => reopenInvoice(p.id))],
    draft && ["Delete draft", () => run(() => deleteInvoice(p.id), "Delete this draft? Its time and expenses go back to uninvoiced.", () => router.push("/invoices"))],
  ].filter(Boolean) as [string, () => void][];

  return (
    <div className="mb-5">
      <div className="flex flex-wrap items-center gap-2">
        {draft && <button className="btn-primary" disabled={pending} onClick={() => setOpen(open === "invoice" ? null : "invoice")}>Send invoice</button>}
        {owing && <button className="btn-primary" disabled={pending} onClick={() => setOpen(open === "pay" ? null : "pay")}>Record payment</button>}
        {draft && <Link href={`/invoices/${p.id}/edit`} className="btn-secondary">Edit invoice</Link>}
        <a href={`/api/invoices/${p.id}/pdf`} target="_blank" rel="noopener" className="btn-secondary">PDF and print</a>
        {menu.length > 0 && (
          <details className="relative" onClick={(e) => { if ((e.target as HTMLElement).tagName === "BUTTON") e.currentTarget.open = false; }} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false; }}>
            <summary className="btn-secondary list-none [&::-webkit-details-marker]:hidden">Actions<Icon name="next" className="h-4 w-4 rotate-90" /></summary>
            <div className="absolute left-0 z-10 mt-1 w-64 rounded-lg border border-slate-200 bg-surface py-1 text-sm shadow-lg">{menu.map(([label, go]) => <button key={label} type="button" className={item} disabled={pending} onClick={go}>{label}</button>)}</div>
          </details>
        )}
        {p.status !== "CLOSED" && <span className="ml-auto text-sm text-slate-600">Balance <strong className="text-base tabular-nums text-slate-900">{money(p.balance, p.currency)}</strong></span>}
      </div>
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {note && <p role="status" className="mt-3 rounded-lg bg-green-50 p-3 text-sm text-green-700">{note}</p>}
      {open && open !== "pay" && <SendPanel key={open} kind={open} id={p.id} text={p.messages[open]} people={p.people} from={p.from} breakdown={p.breakdown} linked={draft ? p.linked : 0} close={() => setOpen(null)} sent={(n) => { setOpen(null); setError(null); setNote(`Sent to ${n} ${n === 1 ? "person" : "people"}.`); }} />}
      {open === "pay" && owing && (
        <div className="card mt-4 p-5">
          <h2 className="mb-1 font-bold">Record a payment</h2>
          <p className="mb-3 text-sm text-slate-600">Does it cover more than one invoice? <Link href={`/invoices/payment?invoice=${p.id}`} className="font-medium text-brand-700 hover:underline">Split it across invoices</Link></p>
          <ActionForm action={recordPayment} submitLabel="Save payment" successMessage="Payment recorded." className="grid gap-3 sm:grid-cols-3">
            <Field label={`Amount (${p.currency})`}><input name={`amount.${p.id}`} aria-label="Amount" inputMode="decimal" className="input" defaultValue={p.balance.toFixed(2)} required /></Field>
            <Field label="Date paid"><input type="date" name="paidDate" aria-label="Date paid" className="input" defaultValue={p.today} required /></Field>
            <Field label="Note (optional)"><input name="notes" aria-label="Note" className="input" placeholder="Cheque 1042, e-transfer" maxLength={500} /></Field>
          </ActionForm>
        </div>
      )}
    </div>
  );
}

/** Recipients always start empty: each message goes only to the people chosen for it. */
function SendPanel(p: { kind: MessageKind; id: string; text: { subject: string; body: string }; people: Person[]; from: string | null; breakdown: boolean; linked: number; close: () => void; sent: (n: number) => void }) {
  const [to, setTo] = useState<string[]>([]), [cc, setCc] = useState<string[] | null>(null), [bcc, setBcc] = useState<string[] | null>(null);
  const [subject, setSubject] = useState(p.text.subject), [body, setBody] = useState(p.text.body), [attach, setAttach] = useState(p.kind !== "thanks"), [sheet, setSheet] = useState(false);
  const [pending, start] = useTransition(), [error, setError] = useState<string | null>(null);
  const taken = [...to, ...(cc ?? []), ...(bcc ?? [])];
  const send = () => start(async () => {
    const r = await emailInvoice(p.id, { kind: p.kind, to, cc: cc ?? [], bcc: bcc ?? [], subject, body, attach, breakdown: sheet });
    if (r.ok) p.sent(taken.length); else setError(r.error ?? "Failed.");
  });
  const add = "text-sm font-medium text-brand-700 hover:underline";
  return (
    <section aria-label={TITLES[p.kind]} className="card mt-4 space-y-4 p-5">
      <h2 className="font-bold">{TITLES[p.kind]}</h2>
      {p.from ? <p className="text-sm text-slate-600">From {p.from}</p> : <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Add the mailbox to send from under <Link href="/manage/connections" className="font-semibold underline">Connections</Link> first.</p>}
      <People label="Recipients" value={to} onChange={setTo} people={p.people} taken={taken} focus />
      <div className="flex gap-4">{!cc && <button type="button" className={add} onClick={() => setCc([])}>Add CC</button>}{!bcc && <button type="button" className={add} onClick={() => setBcc([])}>Add BCC</button>}</div>
      {cc && <People label="CC" value={cc} onChange={setCc} people={p.people} taken={taken} focus />}
      {bcc && <People label="BCC" value={bcc} onChange={setBcc} people={p.people} taken={taken} focus />}
      <Field label="Subject"><input aria-label="Subject" className="input" value={subject} maxLength={300} onChange={(e) => setSubject(e.target.value)} /></Field>
      <Field label="Message"><textarea aria-label="Message" rows={13} className="input" value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} /> Include a PDF of the invoice</label>
      {p.breakdown && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sheet} onChange={(e) => setSheet(e.target.checked)} /> Include the breakdown by project and task (Excel)</label>}
      {p.linked > 0 && <p className="text-sm text-slate-600">Sending locks the {p.linked} time {p.linked === 1 ? "entry or expense" : "entries and expenses"} on this invoice.</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={pending || !p.from || !to.length} onClick={send}>{pending ? "Sending…" : "Send"}</button>
        <a href={`/api/invoices/${p.id}/pdf`} target="_blank" rel="noopener" className="btn-secondary">View PDF</a>
        <button type="button" className="btn-secondary" onClick={p.close}>Cancel</button>
      </div>
    </section>
  );
}

const valid = (v: string) => /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]+$/.test(v);

/** Picks addresses used before for this client, or takes new ones. */
function People(p: { label: string; value: string[]; onChange: (v: string[]) => void; people: Person[]; taken: string[]; focus?: boolean }) {
  const [q, setQ] = useState(""), [open, setOpen] = useState(false);
  const left = p.people.filter((x) => !p.taken.includes(x.email) && `${x.name ?? ""} ${x.email}`.toLowerCase().includes(q.trim().toLowerCase()));
  const add = (text: string) => {
    const all = text.toLowerCase().split(/[,;\s]+/).filter(Boolean), good = all.filter(valid);
    p.onChange([...new Set([...p.value, ...good])]); setQ(all.filter((x) => !valid(x)).join(" "));
  };
  return (
    <div className="relative" onFocus={() => setOpen(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { setOpen(false); if (valid(q.trim())) add(q); } }}>
      <span className="label">{p.label}</span>
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-300 bg-surface p-1.5 focus-within:border-brand-500">
        {p.value.map((v) => <span key={v} className="flex items-center gap-1 rounded bg-slate-100 px-2 py-1 text-sm">{v}<button type="button" aria-label={`Remove ${v}`} className="text-slate-500 hover:text-red-600" onClick={() => p.onChange(p.value.filter((x) => x !== v))}>✕</button></span>)}
        <input autoFocus={p.focus} aria-label={p.label} type="text" inputMode="email" autoComplete="off" className="min-w-56 flex-1 bg-transparent px-1.5 py-1 outline-none!" placeholder="Search contacts or add an email" value={q} onClick={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onPaste={(e) => { const t = e.clipboardData.getData("text"); if (/[,;\n]/.test(t)) { e.preventDefault(); add(t); } }}
          onKeyDown={(e) => { if (["Enter", ",", ";"].includes(e.key)) { e.preventDefault(); if (valid(q.trim())) add(q); else if (q && left[0]) { p.onChange([...p.value, left[0].email]); setQ(""); } } else if (e.key === "Backspace" && !q) p.onChange(p.value.slice(0, -1)); }} />
      </div>
      {open && left.length > 0 && (
        <ul aria-label={`Suggestions for ${p.label}`} className="absolute inset-x-0 z-10 mt-1 max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-surface py-1 text-sm shadow-lg">
          {left.slice(0, 30).map((x) => <li key={x.email}><button type="button" className="block w-full px-3 py-1.5 text-left hover:bg-slate-100 focus-visible:bg-slate-100" onClick={() => { p.onChange([...p.value, x.email]); setQ(""); setOpen(false); }}>{x.name && <span className="font-medium">{x.name} </span>}<span className={x.name ? "text-slate-500" : ""}>{x.email}</span></button></li>)}
        </ul>
      )}
    </div>
  );
}

export function RetryQuickBooks({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return <button type="button" className="font-semibold underline" disabled={pending} onClick={() => start(async () => { await retryQuickBooks(id); })}>{pending ? "Trying…" : "Try again"}</button>;
}

export function Payments(p: { invoiceId: string; status: string; currency: string; payments: { id: string; amount: number; date: string; notes: string | null }[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (p.payments.length === 0) return null;
  return (
    <div className="card mt-5">
      <h2 className="border-b border-slate-100 px-5 py-3 font-bold">Payments</h2>
      {error && <p className="m-3 rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
      <ul className="divide-y divide-slate-100 text-sm">
        {p.payments.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
            <span>{formatDate(x.date)}</span>
            {x.notes && <span className="text-slate-500">{x.notes}</span>}
            <span className="ml-auto font-semibold tabular-nums">{money(x.amount, p.currency)}</span>
            {p.status !== "CLOSED" && (
              <button className="btn-danger-link" disabled={pending}
                onClick={() => confirm("Delete this payment?") && start(async () => { const r = await deletePayment(x.id); setError(r.ok ? null : r.error ?? "Failed."); })}>Delete</button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
