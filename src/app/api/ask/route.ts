import { currentUser } from "@/lib/authz";
import { readTurns } from "@/lib/ask/core";
import { runAsk, type AskEvent } from "@/lib/ask/run";

/** One question to Claude. Replies with a line of JSON for each lookup, then the answer. */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return new Response(null, { status: 401 });
  // Only Timetrack's own pages may ask, so another site can't spend our credits through someone's browser.
  if (req.headers.get("sec-fetch-site") !== "same-origin") return new Response(null, { status: 403 });
  const raw = await req.text();
  let turns = null;
  if (raw.length <= 400_000) try { turns = readTurns(JSON.parse(raw)?.turns); } catch { /* not JSON */ }
  if (!turns) return new Response(null, { status: 400 });
  const asked = turns, signal = AbortSignal.any([req.signal, AbortSignal.timeout(180_000)]);

  const line = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(out) {
      const say = (e: AskEvent) => { try { out.enqueue(line.encode(`${JSON.stringify(e)}\n`)); } catch { /* the panel was closed */ } };
      try { await runAsk(user, asked, signal, say); } catch (e) {
        const known = e instanceof Error && e.constructor === Error && !/prisma|sql|constraint|invalid `/i.test(e.message);
        if (!known) console.error("Ask:", e);
        say({ error: known ? e.message : "Something went wrong in Timetrack. Try again." });
      }
      try { out.close(); } catch { /* already closed */ }
    },
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
}
