import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getSettings } from "@/lib/data/settings";
import { assertUnlocked } from "@/lib/data/submissions";
import { trackableProjects } from "@/lib/data/projects";
import { holidayHoursFor } from "@/lib/data/timeoff";
import { resolveBillableRate } from "@/lib/rates";
import { addDays, parseISODate, startOfWeek, todayIn, toISODate, weekDays } from "@/lib/time";
import { Draft, INSTRUCTIONS, blocker, buildRequest, catalogue, checked, corrections, teamPatterns, type Correction, type Drafted, type Saved } from "./core";
import { dayStart, dropToken, gather, heldToken, localTime } from "./microsoft";

const DAY = 24 * 60 * 60 * 1000;
const RUNS_A_DAY = 25;
const LEARN_FROM_DAYS = 120;

/** The key and model are app settings in Azure; the key sits in Key Vault. An unresolved Key Vault link counts as missing. */
export function claude() {
  const apiKey = process.env.ANTHROPIC_API_KEY, model = process.env.AUTO_MODEL;
  return apiKey && model && !apiKey.startsWith("@Microsoft") ? { apiKey, model } : null;
}

/** Clients an administrator has kept out of AI, with their departments and projects. */
export async function keptOutClients(email: string) {
  const off = await db.client.findMany({ where: { OR: [{ allowAi: false }, { parent: { allowAi: false } }] }, include: { contacts: true, projects: { select: { id: true, name: true } } } });
  return {
    names: off.map((c) => c.name), clientIds: off.map((c) => c.id), projectIds: off.flatMap((c) => c.projects.map((p) => p.id)),
    block: blocker(off.map((c) => ({ name: c.name, emails: c.contacts.map((x) => x.email ?? ""), projects: c.projects.map((p) => p.name) })), email.split("@")[1] ?? ""),
  };
}

type Snapshot = Saved & { isBillable: boolean; billableRate: string | null; costRate: string | null };
type Changes = { added: Drafted[]; changed: { before: Snapshot & { id: string }; after: Drafted }[] };
type User = { id: string; role: string; email: string; timezone: string; province: string };

const saved = (e: { spentDate: Date; projectId: string; taskId: string; hours: unknown; notes: string | null }): Saved => ({ date: toISODate(e.spentDate), projectId: e.projectId, taskId: e.taskId, hours: Number(e.hours), notes: e.notes ?? "" });

/** Everything people have changed or deleted after Auto drafted it. */
async function learned(): Promise<{ userId: string; c: Correction }[]> {
  const runs = await db.autoRun.findMany({ where: { status: "done", createdAt: { gt: new Date(Date.now() - LEARN_FROM_DAYS * DAY) } }, orderBy: { createdAt: "desc" }, take: 400 });
  const all = runs.flatMap((r) => { const c = r.changes as unknown as Changes | null; return c ? [...c.added, ...c.changed.map((x) => x.after)].map((d) => ({ userId: r.userId, d })) : []; });
  if (!all.length) return [];
  const rows = await db.timeEntry.findMany({ where: { id: { in: all.map((x) => x.d.id) } } });
  const now = new Map(rows.map((e) => [e.id, saved(e)]));
  return all.flatMap(({ userId, d }) => corrections([d], now).map((c) => ({ userId, c })));
}

export async function learnedCount(userId: string) {
  const all = await learned();
  return { own: all.filter((x) => x.userId === userId).length, team: all.length };
}

export type AutoResult = { runId: string; added: string[]; changed: string[]; leftOut: { what: string; why: string }[]; read: Record<string, number>; missing: string[]; keptOut: number };

export async function runAuto(user: User, scope: "day" | "week", date: string, details: string): Promise<AutoResult> {
  const ai = claude();
  if (!ai) throw new Error("Auto isn't switched on yet. An administrator can do that under Manage, Connections.");
  const settings = await getSettings(), today = todayIn(user.timezone);
  const weekStart = startOfWeek(date, settings.weekStartsOn);
  const days = (scope === "week" ? weekDays(weekStart) : [date]).filter((d) => d <= today);
  if (!days.length) throw new Error("Auto works from what has already happened. Choose today or an earlier day.");
  const week = await db.timesheetSubmission.findUnique({ where: { userId_weekStart: { userId: user.id, weekStart: parseISODate(weekStart) } } });
  if (week && (week.status === "SUBMITTED" || week.status === "APPROVED")) throw new Error("This week has been submitted. Withdraw it, or ask for it to be sent back, before using Auto.");
  for (const d of days) await assertUnlocked(user, user.id, d);
  const token = heldToken(user.id);
  if (!token && !details.trim()) throw new Error("Connect Microsoft 365, or describe what you worked on.");

  const run = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(724004)`;
    const recent = await tx.autoRun.findMany({ where: { userId: user.id, createdAt: { gt: new Date(Date.now() - DAY) } } });
    if (recent.some((r) => r.status === "running" && r.createdAt.getTime() > Date.now() - 4 * 60 * 1000)) throw new Error("Auto is already working on your time. Give it a minute.");
    if (recent.length >= RUNS_A_DAY) throw new Error(`You've used Auto ${RUNS_A_DAY} times in the last day. Try again tomorrow.`);
    return tx.autoRun.create({ data: { userId: user.id, startDate: parseISODate(days[0]), endDate: parseISODate(days[days.length - 1]) } });
  });

  try {
    const first = days[0], last = days[days.length - 1];
    const [off, projects, current, history, lessons, holidays, away] = await Promise.all([
      keptOutClients(user.email),
      trackableProjects(user.id),
      db.timeEntry.findMany({ where: { userId: user.id, holidayId: null, spentDate: { gte: parseISODate(first), lte: parseISODate(last) } } }),
      db.timeEntry.findMany({ where: { userId: user.id, holidayId: null, proposalId: null, notes: { not: null }, spentDate: { gte: parseISODate(addDays(first, -60)), lt: parseISODate(first) } }, orderBy: { spentDate: "desc" }, take: 120 }),
      learned(),
      holidayHoursFor([user.id], first, last),
      db.timeOffRequest.findMany({ where: { userId: user.id, status: "APPROVED", startDate: { lte: parseISODate(last) }, endDate: { gte: parseISODate(first) } } }),
    ]);

    // Clients kept out of AI: their projects, messages, meetings and past entries all stay here.
    const offProjects = new Set(off.projectIds), block = off.block;
    const open = <T extends { projectId: string; notes: string }>(xs: T[]) => xs.filter((x) => !offProjects.has(x.projectId) && !block.text(x.notes));
    const cat = catalogue(projects.filter((p) => !offProjects.has(p.id)));
    if (!cat.lines.length) throw new Error("You aren't assigned to any projects Auto can use.");
    const lines = details.split(/\n|(?<=[.!?])\s+/), kept = lines.filter((l) => !block.text(l));

    const end = days.includes(today) ? new Date() : dayStart(addDays(last, 1), user.timezone);
    const activity = token ? await gather(token, dayStart(first, user.timezone), end, user.timezone) : { items: [], counts: {}, missing: [] };
    if (token && activity.missing.length === 3) { dropToken(user.id); throw new Error("Microsoft 365 couldn't be read. Connect it again, then try once more."); }
    const items = activity.items.filter((i) => days.includes(i.date) && !block.item(i));
    const keptOut = activity.items.length - items.length + lines.length - kept.length;

    const editable = new Map<string, { id: string; hours: number; date: string }>();
    const existing = current.map((e, i) => {
      const locked = Boolean(e.invoiceId || e.timerStartedAt || e.proposalId || offProjects.has(e.projectId) || e.status === "SUBMITTED" || (e.status === "APPROVED" && settings.lockApprovedTime));
      const s = saved(e), ref = `e${i + 1}`;
      if (!locked) editable.set(ref, { id: e.id, hours: s.hours, date: s.date });
      return { ...s, ref, locked, notes: offProjects.has(e.projectId) || block.text(s.notes) ? "other work" : s.notes };
    });
    const label = (projectId: string, taskId: string) => { const p = projects.find((x) => x.id === projectId && !offProjects.has(x.id)), t = p?.tasks.find((x) => x.id === taskId); return p && t ? `${cat.ref(projectId, taskId)} (${p.name}, ${t.name})` : null; };
    const now = localTime(new Date().toISOString(), user.timezone);
    const content = buildRequest({
      days, zone: user.timezone, now: `${now.date} ${now.time}`, cat, items, details: kept.join("\n"), existing,
      away: [...holidays.map((h) => `${h.date}: ${h.name}`), ...away.map((r) => `${toISODate(r.startDate)} to ${toISODate(r.endDate)}: day off`)],
      history: open(history.map(saved)).filter((h) => cat.ref(h.projectId, h.taskId)).slice(0, 80),
      own: lessons.filter((x) => x.userId === user.id && !offProjects.has(x.c.drafted.projectId) && !block.text(`${x.c.drafted.notes} ${x.c.kept?.notes ?? ""}`) && !(x.c.kept && offProjects.has(x.c.kept.projectId))).slice(0, 40).map((x) => x.c),
      team: teamPatterns(lessons.map((x) => x.c), label),
    });

    const { draft, usage } = await ask(ai, content);
    await db.autoRun.update({ where: { id: run.id }, data: { inputTokens: usage.input, outputTokens: usage.output } });
    const hoursOn = new Map(days.map((d) => [d, existing.filter((e) => e.date === d).reduce((s, e) => s + e.hours, 0)]));
    const good = checked(draft, { days, find: cat.find, editable, hoursOn });
    const changes = await save(user, run.id, good, activity.counts);
    return { runId: run.id, added: changes.added.map((x) => x.id), changed: changes.changed.map((x) => x.after.id), leftOut: draft.leftOut.slice(0, 12).map((x) => ({ what: x.what.slice(0, 200), why: x.why.slice(0, 200) })), read: activity.counts, missing: activity.missing, keptOut };
  } catch (e) {
    await db.autoRun.update({ where: { id: run.id }, data: { status: "failed", finishedAt: new Date() } });
    throw e;
  }
}

/** What went wrong with Claude, in words anyone can act on. */
export function claudeProblem(e: InstanceType<typeof Anthropic.APIError>): Error {
  console.error(`Claude returned ${e.status ?? "no answer"} ${e.type ?? ""}`);
  if (e.type === "billing_error" || e.status === 402) return new Error("This month's Claude credits are used up. They come back at the start of the next billing month.");
  if (e.status === 401 || e.status === 403) return new Error("Claude didn't accept Timetrack's key. An administrator needs to replace it.");
  if (e.status === 429 || e.status === 529) return new Error("Claude is busy. Try again in a minute.");
  return new Error("Claude couldn't be reached, or this month's credits are used up. Try again in a few minutes.");
}

async function ask(ai: { apiKey: string; model: string }, content: string): Promise<{ draft: Draft; usage: { input: number; output: number } }> {
  const client = new Anthropic({ apiKey: ai.apiKey, timeout: 180_000, maxRetries: 1 });
  try {
    const r = await client.beta.messages.parse({
      model: ai.model, max_tokens: 16_000, system: INSTRUCTIONS, messages: [{ role: "user", content }],
      thinking: { type: "adaptive" }, output_config: { effort: "medium", format: betaZodOutputFormat(Draft) },
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    });
    if (r.stop_reason !== "end_turn" || !r.parsed_output) { console.error(`Auto: no usable answer (${r.stop_reason})`); throw new Error("Claude couldn't work out this time. Try again, or add more detail."); }
    return { draft: r.parsed_output, usage: { input: r.usage.input_tokens, output: r.usage.output_tokens } };
  } catch (e) {
    if (!(e instanceof Anthropic.APIError)) throw e instanceof SyntaxError || e instanceof Anthropic.AnthropicError ? new Error("Claude's answer was cut short. Try again.") : e;
    throw claudeProblem(e);
  }
}

/** Adds the entries and records exactly what changed, all or nothing. */
async function save(user: User, runId: string, good: ReturnType<typeof checked>, counts: Record<string, number>): Promise<Changes> {
  const changes = await db.$transaction(async (tx) => {
    const out: Changes = { added: [], changed: [] };
    const owner = await tx.user.findUniqueOrThrow({ where: { id: user.id } });
    const price = async (s: Saved) => {
      const [pu, pt] = await Promise.all([
        tx.projectUser.findUnique({ where: { projectId_userId: { projectId: s.projectId, userId: user.id } }, include: { project: true } }),
        tx.projectTask.findUnique({ where: { projectId_taskId: { projectId: s.projectId, taskId: s.taskId } }, include: { task: true } }),
      ]);
      if (!pu?.isActive || !pu.project.isActive || !pt?.isActive) return null;
      const { isBillable, rate } = resolveBillableRate({ billBy: pu.project.billBy, projectIsBillable: pu.project.isBillable, taskIsBillable: pt.isBillable, projectRate: pu.project.hourlyRate, taskAssignmentRate: pt.hourlyRate, taskDefaultRate: pt.task.defaultHourlyRate, userAssignmentRate: pu.hourlyRate, userDefaultRate: owner.defaultHourlyRate });
      return { projectId: s.projectId, taskId: s.taskId, spentDate: parseISODate(s.date), hours: s.hours, notes: s.notes, isBillable, billableRate: rate, costRate: owner.costRate };
    };
    for (const s of good.add) {
      const data = await price(s);
      if (data) out.added.push({ ...s, id: (await tx.timeEntry.create({ data: { userId: user.id, ...data } })).id });
    }
    for (const s of good.change) {
      const before = await tx.timeEntry.findFirst({ where: { id: s.id, userId: user.id, invoiceId: null, timerStartedAt: null, status: { in: ["UNSUBMITTED", "REJECTED"] } } }), data = await price(s);
      if (!before || !data) continue;
      await tx.timeEntry.update({ where: { id: s.id }, data });
      out.changed.push({ before: { id: s.id, ...saved(before), isBillable: before.isBillable, billableRate: before.billableRate?.toString() ?? null, costRate: before.costRate?.toString() ?? null }, after: s });
    }
    await tx.autoRun.update({ where: { id: runId }, data: { status: "done", finishedAt: new Date(), sources: counts, changes: JSON.parse(JSON.stringify(out)) } });
    return out;
  }, { timeout: 30_000 });
  await audit(user.id, "auto", "TimeEntry", runId, null, { added: changes.added, changed: changes.changed });
  return changes;
}

/** Puts things back as they were before one use of Auto. Anything edited since is left alone. */
export async function undoAuto(userId: string, runId: string): Promise<{ undone: number; left: number }> {
  const r = await db.$transaction(async (tx) => {
    const run = await tx.autoRun.findFirst({ where: { id: runId, userId, status: "done" } });
    if (!run) throw new Error("There is nothing to undo.");
    const c = run.changes as unknown as Changes;
    let undone = 0, left = 0;
    const untouched = async (d: Drafted) => {
      const e = await tx.timeEntry.findFirst({ where: { id: d.id, userId, invoiceId: null, timerStartedAt: null, status: { in: ["UNSUBMITTED", "REJECTED"] } } });
      return e && corrections([d], new Map([[e.id, saved(e)]])).length === 0;
    };
    for (const d of c.added) if (await untouched(d)) { await tx.timeEntry.delete({ where: { id: d.id } }); undone++; } else left++;
    for (const { before, after } of c.changed) {
      if (!(await untouched(after))) { left++; continue; }
      await tx.timeEntry.update({ where: { id: before.id }, data: { spentDate: parseISODate(before.date), projectId: before.projectId, taskId: before.taskId, hours: before.hours, notes: before.notes || null, isBillable: before.isBillable, billableRate: before.billableRate, costRate: before.costRate } });
      undone++;
    }
    await tx.autoRun.update({ where: { id: runId }, data: { status: "undone", finishedAt: new Date() } });
    return { undone, left };
  });
  await audit(userId, "auto_undo", "TimeEntry", runId, null, r);
  return r;
}

