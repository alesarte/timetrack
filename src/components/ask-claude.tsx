"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { LONGEST_QUESTION, blocks, bold, type Turn } from "@/lib/ask/core";

const Words = ({ text }: { text: string }) => bold(text).map((p, i) => (p.strong ? <strong key={i} className="font-semibold">{p.text}</strong> : <span key={i}>{p.text}</span>));
const isNumber = (s: string) => /^[^a-z]*\d[\d,.]*\s*(h|%|[A-Z]{3})?$/i.test(s.replaceAll("**", ""));

function Answer({ text }: { text: string }) {
  return (
    <div className="space-y-2.5 text-sm leading-relaxed">
      {blocks(text).map((b, i) => {
        if (b.kind === "text") return <p key={i} className="whitespace-pre-line"><Words text={b.text} /></p>;
        if (b.kind === "list") { const L = b.ordered ? "ol" : "ul"; return <L key={i} className={`space-y-1 pl-5 ${b.ordered ? "list-decimal" : "list-disc"}`}>{b.items.map((t, n) => <li key={n}><Words text={t} /></li>)}</L>; }
        const right = b.head.map((_, n) => n > 0 && b.rows.every((r) => !r[n] || isNumber(r[n])));
        return (
          <div key={i} className="overflow-x-auto rounded-md border border-slate-200">
            <table className="w-full text-[13px]">
              <thead className="bg-slate-50 text-left text-slate-600"><tr>{b.head.map((h, n) => <th key={n} className={`px-2.5 py-1.5 font-semibold ${right[n] ? "text-right" : ""}`}><Words text={h} /></th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">{b.rows.map((r, m) => <tr key={m}>{r.map((c, n) => <td key={n} className={`px-2.5 py-1.5 align-top ${right[n] ? "whitespace-nowrap text-right tabular-nums" : ""}`}><Words text={c} /></td>)}</tr>)}</tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}

/** Questions to Claude beside whatever page is open. The conversation lives only here and goes when the page is reloaded. */
export function AskClaude({ suggestions, onClose, hidden }: { suggestions: string[]; onClose: () => void; hidden: boolean }) {
  const router = useRouter();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [asking, setAsking] = useState<string | null>(null); // the question on its way
  const [looking, setLooking] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null), end = useRef<HTMLDivElement>(null), current = useRef<AbortController | null>(null);

  useEffect(() => { if (!hidden) box.current?.focus(); }, [hidden]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [turns, asking, looking, error]);
  useEffect(() => () => current.current?.abort(), []);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || asking) return;
    const stop = current.current = new AbortController(), next: Turn[] = [...turns, { role: "user", content: q }];
    setAsking(q); setText(""); setError(null); setLooking([]);
    const failed = (m: string) => { setError(m); setText(q); };
    try {
      const res = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ turns: next }), signal: stop.signal });
      if (res.redirected || res.status === 401) { router.refresh(); return failed("You've been signed out. Sign in and ask again."); }
      if (!res.ok || !res.body) return failed("That couldn't be sent. Start a new conversation and try again.");
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let held = "", finished = false;
      for (;;) {
        const { done, value } = await reader.read();
        held += value ?? "";
        const lines = held.split("\n"); held = lines.pop() ?? "";
        for (const l of lines) {
          const e = JSON.parse(l) as { looking?: string; answer?: string; error?: string };
          if (e.looking) { const what = e.looking; setLooking((x) => (x.includes(what) ? x : [...x, what])); }
          if (e.answer) { finished = true; setTurns([...next, { role: "assistant", content: e.answer }]); }
          if (e.error) { finished = true; failed(e.error); }
        }
        if (done) break;
      }
      if (!finished) failed("The answer didn't arrive. Try again.");
    } catch {
      if (stop.signal.aborted) { if (current.current === stop) setText(q); } else failed("The connection dropped. Try again.");
    } finally {
      if (current.current === stop) { setAsking(null); setLooking([]); }
    }
  }
  const fresh = () => { current.current?.abort(); current.current = null; setTurns([]); setAsking(null); setLooking([]); setError(null); setText(""); box.current?.focus(); };

  return (
    <aside aria-label="Ask Claude" hidden={hidden} onKeyDown={(e) => e.key === "Escape" && onClose()}
      className={`fixed inset-y-0 right-0 z-40 w-full flex-col border-l border-slate-200 bg-surface shadow-xl sm:w-[420px] xl:sticky xl:top-0 xl:h-screen xl:shrink-0 xl:shadow-none ${hidden ? "hidden" : "flex"}`}>
      <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
        <Icon name="sparkle" className="h-5 w-5 text-brand-700" />
        <h2 className="font-bold">Ask Claude</h2>
        {(turns.length > 0 || asking || error) && <button type="button" className="ml-auto rounded-md px-2 py-1 text-sm font-medium text-slate-600 hover:bg-slate-100" onClick={fresh}>New conversation</button>}
        <button type="button" aria-label="Close Ask Claude" className={`grid h-9 w-9 place-items-center rounded-md text-slate-600 hover:bg-slate-100 ${turns.length || asking || error ? "" : "ml-auto"}`} onClick={onClose}><Icon name="close" /></button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4" aria-live="polite">
        {!turns.length && !asking && (
          <>
            <p className="text-sm text-slate-600">Ask about anything you can see in Timetrack. Claude looks it up but can&apos;t change anything.</p>
            <div className="space-y-2">{suggestions.map((s) => <button key={s} type="button" onClick={() => ask(s)} className="block w-full rounded-md border border-slate-200 px-3 py-2 text-left text-sm hover:border-slate-300 hover:bg-slate-50">{s}</button>)}</div>
          </>
        )}
        {[...turns, ...(asking ? [{ role: "user" as const, content: asking }] : [])].map((t, i) => t.role === "user"
          ? <p key={i} className="ml-8 whitespace-pre-line break-words rounded-lg bg-slate-100 px-3 py-2 text-sm">{t.content}</p>
          : <Answer key={i} text={t.content} />)}
        {asking && (
          <div role="status" className="space-y-1 text-sm text-slate-500">
            {looking.map((l) => <div key={l} className="flex items-center gap-1.5"><Icon name="search" className="h-4 w-4" />{l}</div>)}
            <div className="animate-pulse">Working on it…</div>
          </div>
        )}
        {error && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <div ref={end} />
      </div>

      <form className="border-t border-slate-200 p-3" onSubmit={(e) => { e.preventDefault(); void ask(text); }}>
        <textarea ref={box} rows={2} maxLength={LONGEST_QUESTION} aria-label="Your question" placeholder="Ask a question" className="input resize-none" value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(text); } }} />
        <div className="mt-2 flex items-center gap-3">
          <p className="text-xs text-slate-500">Claude can make mistakes. Check figures before you use them.</p>
          {/* The keys keep these two apart. As one button, a click on Stop would turn into Ask and send the question again. */}
          {asking ? <button key="stop" type="button" className="btn-secondary ml-auto" onClick={() => current.current?.abort()}>Stop</button>
            : <button key="ask" className="btn-primary ml-auto" disabled={!text.trim()}>Ask</button>}
        </div>
      </form>
    </aside>
  );
}
