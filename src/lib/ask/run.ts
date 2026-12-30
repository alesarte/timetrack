import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { actAs } from "@/lib/acting";
import { managedProjectIds, requireUser, teamIds } from "@/lib/authz";
import { claude, claudeProblem, keptOutClients } from "@/lib/auto/run";
import { TOOLS, callTool, day, inputSchema, tool, type Tool } from "@/lib/connector/tools";
import { getSettings } from "@/lib/data/settings";
import { earnedLeave, fixedBalances, leaveData, teamCalendar } from "@/lib/data/timeoff";
import { db } from "@/lib/db";
import { addDays, startOfWeek, todayIn } from "@/lib/time";
import { INSTRUCTIONS, forClaude, type Turn } from "./core";

const QUESTIONS_A_DAY = 60, LOOKUPS = 8, LARGEST = 60_000;
type Person = { id: string; role: "ADMIN" | "MANAGER" | "MEMBER"; email: string; firstName: string; lastName: string; timezone: string };

/** Lookups only the panel has. The rest are the connector's own, limited to the ones that read. */
const MORE: Record<string, Tool> = {
  time_off_balances: tool("Time off balances", "read", "Vacation and other time off, in hours: the person's own, or everyone's for administrators.", z.object({}), async () => {
    const u = await requireUser(), today = todayIn(u.timezone), admin = u.role === "ADMIN";
    const data = await leaveData(today, admin ? undefined : u.id);
    const people = admin ? await db.user.findMany({ where: { isActive: true }, orderBy: { firstName: "asc" } }) : [u];
    return { leave_year: data.year.label, as_of: today, people: await Promise.all(people.map(async (p) => {
      const e = data.accruing ? earnedLeave(data, p.id) : null;
      return {
        person: `${p.firstName} ${p.lastName}`,
        [data.accruing?.name ?? "Vacation"]: !e?.now ? "not set up" : e.term?.payType === "HOURLY" ? "hourly, doesn't earn time off" : { available_now: e.now.balance, earned_this_year: e.now.earned, taken: e.now.used, booked_later: e.booked, waiting_for_approval: e.pending, expected_at_year_end: e.yearEnd },
        other: (await fixedBalances(data, p.id)).map((b) => ({ type: b.name, used: b.used, waiting: b.pending, left: b.unlimited ? "no set limit" : b.remaining })),
      };
    })) };
  }),
  who_is_away: tool("Who is away", "read", "Everyone's booked time off, and company holidays, between two dates at most a year apart.", z.object({ from: day, to: day }), async (a) => {
    const u = await requireUser();
    if (a.to < a.from || a.to > addDays(a.from, 366)) throw new Error("Choose at most a year.");
    const c = await teamCalendar(u, u.role === "ADMIN", a.from, a.to);
    return { away: c.requests.map((r) => ({ person: c.people.find((p) => p.id === r.userId)?.name ?? "Someone who has left", from: r.start, to: r.end, what: r.label })), holidays: c.holidays };
  }),
  list_people: tool("List people", "read", "The people whose time the person can look up with list_time, with their IDs.", z.object({}), async () => {
    const u = await requireUser(), ids = await teamIds(u);
    return (await db.user.findMany({ where: { isActive: true, ...(ids ? { id: { in: [...ids, u.id] } } : {}) }, orderBy: { firstName: "asc" } })).map((p) => ({ person_id: p.id, person: `${p.firstName} ${p.lastName}` }));
  }),
};

/** Only lookups, and only the ones this person could use. Each still checks access again when it runs. */
async function lookups(u: Person): Promise<Record<string, Tool>> {
  const runs = await managedProjectIds(u), admin = u.role === "ADMIN", manages = runs === null || runs.length > 0;
  const hidden = new Set(["who_am_i", ...(admin ? [] : ["uninvoiced_work", "list_invoices"]), ...(manages ? [] : ["project_budgets", "time_report"])]);
  return Object.fromEntries(Object.entries({ ...TOOLS, ...MORE }).filter(([name, t]) => t.kind === "read" && !hidden.has(name)));
}

export type AskEvent = { looking: string } | { answer: string } | { error: string };

export async function runAsk(user: Person, turns: Turn[], signal: AbortSignal, say: (e: AskEvent) => void): Promise<void> {
  const ai = claude();
  if (!ai) throw new Error("Ask Claude isn't switched on yet.");
  const off = await keptOutClients(user.email);
  if (turns.some((t) => off.block.text(t.content))) throw new Error("That question names a client that is kept out of Claude, so it wasn't sent. Start a new conversation to ask about something else.");
  const use = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(724005)`;
    if (await tx.askUse.count({ where: { userId: user.id, kind: "ask", createdAt: { gt: new Date(Date.now() - 24 * 60 * 60 * 1000) } } }) >= QUESTIONS_A_DAY) throw new Error(`You've asked ${QUESTIONS_A_DAY} questions in the last day. Try again tomorrow.`);
    return tx.askUse.create({ data: { userId: user.id } });
  });

  const settings = await getSettings(), today = todayIn(user.timezone), tools = await lookups(user), manages = "time_report" in tools;
  const about = `Today is ${today}. This week started on ${startOfWeek(today, settings.weekStartsOn)}. You are talking with ${user.firstName} ${user.lastName}, ${user.role === "ADMIN" ? "an administrator who can see everything" : manages ? "who can see their own time and the projects they run" : "who can see their own time, projects and time off"}.`;
  const messages: Anthropic.Beta.BetaMessageParam[] = turns.map((t) => ({ role: t.role, content: t.content }));
  const client = new Anthropic({ apiKey: ai.apiKey, timeout: 120_000, maxRetries: 1 });
  let input = 0, output = 0;
  try {
    for (let n = 0; n <= LOOKUPS; n++) {
      const r = await client.beta.messages.create({
        model: ai.model, max_tokens: 8_000, messages,
        system: [{ type: "text", text: INSTRUCTIONS, cache_control: { type: "ephemeral" } }, { type: "text", text: about }],
        tools: Object.entries(tools).map(([name, t]) => ({ name, description: t.description, input_schema: inputSchema(t) as Anthropic.Beta.BetaTool.InputSchema })),
        thinking: { type: "adaptive" }, output_config: { effort: "medium" }, cache_control: { type: "ephemeral" },
        betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      }, { signal });
      input += r.usage.input_tokens + (r.usage.cache_read_input_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0); output += r.usage.output_tokens;

      const calls = r.content.filter((b) => b.type === "tool_use");
      if (r.stop_reason !== "tool_use" || !calls.length) {
        const text = r.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
        if (r.stop_reason === "end_turn" && text && !calls.length) return say({ answer: text });
        console.error(`Ask: no usable answer (${r.stop_reason})`);
        throw new Error(r.stop_reason === "refusal" ? "Claude couldn't answer that one. Try asking it another way." : "Claude's answer was cut short. Try a narrower question.");
      }
      // If another model finished a declined answer, what the first one was doing can't be sent back.
      const from = r.content.findLastIndex((b) => b.type === "fallback");
      const kept = r.content.filter((b, i) => i >= from || b.type === "text" || b.type === "fallback");
      messages.push({ role: "assistant", content: kept as Anthropic.Beta.BetaContentBlockParam[] });
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const c of kept.filter((b) => b.type === "tool_use")) {
        if (Object.hasOwn(tools, c.name)) say({ looking: tools[c.name].title });
        const got = await actAs(user.id, () => callTool(user.id, c.name, c.input, tools));
        const text = got.failed ? (off.block.text(got.text) ? "That lookup didn't work." : got.text) : JSON.stringify(forClaude(JSON.parse(got.text), off));
        const long = text.length > LARGEST;
        results.push({ type: "tool_result", tool_use_id: c.id, is_error: got.failed || long, content: long ? "That is too much to show at once. Narrow it down with dates, a client or a search." : text });
      }
      messages.push({ role: "user", content: results });
    }
    throw new Error("That took too many lookups. Try a narrower question.");
  } catch (e) {
    if (e instanceof Anthropic.APIUserAbortError) throw new Error("That took too long. Try a narrower question.");
    throw e instanceof Anthropic.APIError ? claudeProblem(e) : e;
  } finally {
    await db.askUse.update({ where: { id: use.id }, data: { inputTokens: input, outputTokens: output } });
  }
}
