import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { claude, keptOutClients } from "@/lib/auto/run";
import { db } from "@/lib/db";
import { addDays, parseISODate, toISODate } from "@/lib/time";
import { INSTRUCTIONS, Verdict, buildRequest, keyOf, lookedAt, rules, usable, type Facts, type Past, type Query } from "./core";

const CHECKS_A_DAY = 60;

async function pastExpenses(ownerId: string, today: string, except: string | null): Promise<Past[]> {
  const rows = await db.expense.findMany({
    where: { spentDate: { gte: parseISODate(addDays(today, -365)) }, ...(except ? { id: { not: except } } : {}) },
    include: { project: true, category: true }, orderBy: { spentDate: "desc" }, take: 3000,
  });
  // Harvest doesn't always say who was paid back. If it never did, its expenses prove nothing either way.
  const said = rows.some((e) => e.harvestId && e.isReimbursable);
  return rows.map((e) => ({
    own: e.userId === ownerId, date: toISODate(e.spentDate), project: e.project.name, projectId: e.projectId, category: e.category.name, categoryId: e.categoryId,
    amount: Number(e.totalCost), notes: e.notes ?? "", billable: e.isBillable, projectBillable: e.project.isBillable, reimbursable: e.harvestId && !said ? null : e.isReimbursable,
  }));
}

/** Claude's own questions. It is an extra pair of eyes: if it can't answer quickly, the expense goes ahead on the rules alone. */
async function askClaude(user: { id: string; email: string }, f: Facts, past: Past[], already: Query[]): Promise<Query[]> {
  const ai = claude();
  if (!ai) return [];
  const off = await keptOutClients(user.email), closed = new Set(off.projectIds);
  if (closed.has(f.projectId) || off.block.text(f.notes)) return [];
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  if (await db.askUse.count({ where: { userId: user.id, kind: "expense", createdAt: { gt: since } } }) >= CHECKS_A_DAY) return [];
  const use = await db.askUse.create({ data: { userId: user.id, kind: "expense" } });
  try {
    const r = await new Anthropic({ apiKey: ai.apiKey, timeout: 20_000, maxRetries: 0 }).beta.messages.parse({
      model: ai.model, max_tokens: 4_000, system: INSTRUCTIONS, messages: [{ role: "user", content: buildRequest(f, past.filter((p) => !closed.has(p.projectId) && !off.block.text(p.notes))) }],
      thinking: { type: "adaptive" }, output_config: { effort: "low", format: betaZodOutputFormat(Verdict) },
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    });
    await db.askUse.update({ where: { id: use.id }, data: { inputTokens: r.usage.input_tokens, outputTokens: r.usage.output_tokens } });
    return r.stop_reason === "end_turn" && r.parsed_output ? usable(r.parsed_output, f, already) : [];
  } catch (e) {
    console.error(`Expense check: Claude gave no answer (${e instanceof Anthropic.APIError ? e.status ?? "no connection" : e instanceof Error ? e.name : "unknown"})`);
    return [];
  }
}

/** Everything still to ask about an expense. Empty means it can be saved. */
export async function checkExpense(user: { id: string; email: string }, ownerId: string, expenseId: string | null, f: Facts, confirmed: Query[], seen: string): Promise<{ questions: Query[]; seen: string }> {
  const past = await pastExpenses(ownerId, f.today, expenseId), told = new Set(confirmed.map(keyOf)), found = rules(f, past);
  const more = seen === lookedAt(f) ? [] : await askClaude(user, f, past, found);
  return { questions: [...found, ...more].filter((q) => !told.has(keyOf(q))), seen: lookedAt(f) };
}
