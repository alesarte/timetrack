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
import { addDays, parseISODate, startOfWeek, todayIn, toISODate } from "@/lib/time";
import { CHECKED, draftDays } from "@/lib/data/drafts";
import { clock } from "@/lib/display";
import { formatDateLong } from "@/lib/time";
import { Draft, INSTRUCTIONS, applyAnswers, blocker, buildRequest, catalogue, checked, confirmed, corrections, evidence, gaps, joinCalls, questionsAbout, teamPatterns, type Answers, type Correction, type Drafted, type Gap, type Item, type Question, type Saved } from "./core";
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

type Snapshot = Saved & { draftFrom?: string | null; draftNote?: string | null; draftMeetings?: string[]; isBillable: boolean; billableRate: string | null; costRate: string | null };
type Changes = { added: Drafted[]; changed: { before: Snapshot & { id: string }; after: Drafted }[] };
type User = { id: string; role: string; email: string; timezone: string; province: string };

const saved = (e: { spentDate: Date; projectId: string; taskId: string; hours: unknown; notes: string | null }): Saved => ({ date: toISODate(e.spentDate), projectId: e.projectId, taskId: e.taskId, hours: Number(e.hours), notes: e.notes ?? "" });

type Lessons = { wrong: { userId: string; c: Correction }[]; right: { userId: string; d: Drafted }[] };
/** What people did with everything Auto drafted: changed or deleted it, or checked it and kept it. */
async function learned(): Promise<Lessons> {
  const runs = await db.autoRun.findMany({ where: { status: "done", createdAt: { gt: new Date(Date.now() - LEARN_FROM_DAYS * DAY) } }, orderBy: { createdAt: "desc" }, take: 400 });
  const all = runs.flatMap((r) => { const c = r.changes as unknown as Changes | null; return c ? [...c.added, ...c.changed.map((x) => x.after)].map((d) => ({ userId: r.userId, d })) : []; });
  if (!all.length) return { wrong: [], right: [] };
  const rows = await db.timeEntry.findMany({ where: { id: { in: all.map((x) => x.d.id) } } });
  const now = new Map(rows.map((e) => [e.id, saved(e)])), unchecked = new Set(rows.filter((e) => e.draftFrom).map((e) => e.id));
  return { wrong: all.flatMap(({ userId, d }) => corrections([d], now).map((c) => ({ userId, c }))), right: all.filter(({ d }) => confirmed([d], now, unchecked).length) };
}

export async function learnedCount(userId: string) {
  const { wrong, right } = await learned(), all = [...wrong, ...right];
  return { own: all.filter((x) => x.userId === userId).length, team: all.length };
}

export type AutoResult = { runId: string; added: string[]; changed: string[]; leftOut: { what: string; why: string }[]; read: Record<string, number>; missing: string[]; keptOut: number };

/** Everything that has to be true before Auto touches a day. */
async function ready(user: User, date: string) {
  const settings = await getSettings(), today = todayIn(user.timezone);
  if (date > today) throw new Error("Auto works from what has already happened. Choose today or an earlier day.");
  // One day at a time, and each is checked before the next, while everyone still remembers it.
  const other = (await draftDays(user.id)).find((d) => d !== date);
  if (other) throw new Error(`Check your drafts for ${formatDateLong(other)} first. Auto fills in another day once those are done.`);
  const weekStart = startOfWeek(date, settings.weekStartsOn);
  const week = await db.timesheetSubmission.findUnique({ where: { userId_weekStart: { userId: user.id, weekStart: parseISODate(weekStart) } } });
  if (week && (week.status === "SUBMITTED" || week.status === "APPROVED")) throw new Error("This week has been submitted. Withdraw it, or ask for it to be sent back, before using Auto.");
  await assertUnlocked(user, user.id, date);
  return { settings, today };
}

const readDay = async (user: User, token: string, date: string) => {
  const activity = await gather(token, dayStart(date, user.timezone), date === todayIn(user.timezone) ? new Date() : dayStart(addDays(date, 1), user.timezone), user.timezone);
  if (activity.missing.length === 3) { dropToken(user.id); throw new Error("Microsoft 365 couldn't be read. Connect it again, then try once more."); }
  return { ...activity, items: joinCalls(activity.items.filter((i) => i.date === date)) };
};

export type DayQuestions = { meetings: Question[]; calls: Question[]; gaps: Gap[]; projects: { id: string; name: string; client: string }[]; missing: string[] };

/** What Auto needs to know about a day before it drafts anything. Nothing goes to Claude here. */
export async function askAbout(user: User, date: string): Promise<DayQuestions> {
  if (!claude()) throw new Error("Auto isn't switched on yet. An administrator can do that under Settings, Connections.");
  await ready(user, date);
  const token = heldToken(user.id);
  if (!token) throw new Error("Connect Microsoft 365 first.");
  const [day, off, projects] = await Promise.all([readDay(user, token, date), keptOutClients(user.email), trackableProjects(user.id)]);
  return {
    ...questionsAbout(day.items.filter((i) => !off.block.item(i))),
    gaps: gaps(day.items), // work for clients kept out of AI still fills time
    projects: projects.filter((p) => !off.projectIds.includes(p.id)).map((p) => ({ id: p.id, name: p.name, client: p.clientName })),
    missing: day.missing,
  };
}

export async function runAuto(user: User, date: string, typed: string, answers: Answers): Promise<AutoResult> {
  const ai = claude();
  if (!ai) throw new Error("Auto isn't switched on yet. An administrator can do that under Settings, Connections.");
  const { settings } = await ready(user, date), days = [date];
  const details = [typed, ...answers.gaps.filter((g) => g.text.trim()).map((g) => `From ${g.from} to ${g.to}: ${g.text.trim()}`)].join("\n");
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
    const [off, projects, current, history, lessons, holidays, away, habits] = await Promise.all([
      keptOutClients(user.email),
      trackableProjects(user.id),
      db.timeEntry.findMany({ where: { userId: user.id, holidayId: null, spentDate: { gte: parseISODate(first), lte: parseISODate(last) } } }),
      db.timeEntry.findMany({ where: { userId: user.id, holidayId: null, proposalId: null, draftFrom: null, notes: { not: null }, spentDate: { gte: parseISODate(addDays(first, -60)), lt: parseISODate(first) } }, orderBy: { spentDate: "desc" }, take: 120 }),
      learned(),
      holidayHoursFor([user.id], first, last),
      db.timeOffRequest.findMany({ where: { userId: user.id, status: "APPROVED", startDate: { lte: parseISODate(last) }, endDate: { gte: parseISODate(first) } } }),
      db.meetingHabit.findMany({ where: { userId: user.id, updatedAt: { gt: new Date(Date.now() - 180 * DAY) } } }),
    ]);

    // Clients kept out of AI: their projects, messages, meetings and past entries all stay here.
    const offProjects = new Set(off.projectIds), block = off.block;
    const open = <T extends { projectId: string; notes: string }>(xs: T[]) => xs.filter((x) => !offProjects.has(x.projectId) && !block.text(x.notes));
    const cat = catalogue(projects.filter((p) => !offProjects.has(p.id)));
    if (!cat.lines.length) throw new Error("You aren't assigned to any projects Auto can use.");
    const lines = details.split(/\n|(?<=[.!?])\s+/), kept = lines.filter((l) => !block.text(l));

    const activity = token ? await readDay(user, token, date) : { items: [] as Item[], counts: {}, missing: [] };
    const allowed = activity.items.filter((i) => !block.item(i));
    const keptOut = activity.items.length - allowed.length + lines.length - kept.length;
    const mine = new Set(projects.filter((p) => !offProjects.has(p.id)).map((p) => p.id));
    const { items, unplaced } = applyAnswers(allowed, { ...answers, calls: answers.calls.map((c) => ({ ...c, projects: c.projects.filter((p) => mine.has(p)) })) });
    const usual = (i: Item) => { const h = i.kind === "meeting" ? habits.find((x) => x.title === i.title.trim().toLowerCase().slice(0, 200)) : null; return h && !offProjects.has(h.projectId) ? cat.ref(h.projectId, h.taskId) : null; };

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
      usual, named: (id) => { const p = projects.find((x) => x.id === id), r = p?.tasks[0] && cat.ref(p.id, p.tasks[0].id); return r ? r.split("/")[0] : null; },
      right: lessons.right.filter((x) => x.userId === user.id && !offProjects.has(x.d.projectId) && !block.text(x.d.notes)).slice(0, 30).map((x) => x.d),
      own: lessons.wrong.filter((x) => x.userId === user.id && !offProjects.has(x.c.drafted.projectId) && !block.text(`${x.c.drafted.notes} ${x.c.kept?.notes ?? ""}`) && !(x.c.kept && offProjects.has(x.c.kept.projectId))).slice(0, 40).map((x) => x.c),
      team: teamPatterns(lessons.wrong.map((x) => x.c), label),
    });

    const { draft, usage } = await ask(ai, content);
    await db.autoRun.update({ where: { id: run.id }, data: { inputTokens: usage.input, outputTokens: usage.output } });
    const hoursOn = new Map(days.map((d) => [d, existing.filter((e) => e.date === d).reduce((s, e) => s + e.hours, 0)]));
    const good = checked(draft, { days, items, typed: kept.join("").trim() !== "", find: cat.find, editable, hoursOn });
    const changes = await save(user, run.id, good, activity.counts);
    return { runId: run.id, added: changes.added.map((x) => x.id), changed: changes.changed.map((x) => x.after.id), leftOut: [...unplaced.map((i) => ({ what: `Teams call at ${clock(Number(i.start.slice(0, 2)), Number(i.start.slice(3)))}, ${i.minutes} minutes`, why: "you didn't choose a project" })), ...draft.leftOut].slice(0, 15).map((x) => ({ what: x.what.slice(0, 200), why: x.why.slice(0, 200) })), read: activity.counts, missing: activity.missing, keptOut };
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
      thinking: { type: "adaptive" }, output_config: { effort: "high", format: betaZodOutputFormat(Draft) },
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    });
    if (r.stop_reason !== "end_turn" || !r.parsed_output) { console.error(`Auto: no usable answer (${r.stop_reason})`); throw new Error("Claude couldn't work out this time. Try again, or add more detail."); }
    return { draft: r.parsed_output, usage: { input: r.usage.input_tokens, output: r.usage.output_tokens } };
  } catch (e) {
    if (!(e instanceof Anthropic.APIError)) throw e instanceof SyntaxError || e instanceof Anthropic.AnthropicError ? new Error("Claude's answer was cut short. Try again.") : e;
    throw claudeProblem(e);
  }
}

/** Adds the entries as drafts and records exactly what changed, all or nothing. */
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
      return { projectId: s.projectId, taskId: s.taskId, spentDate: parseISODate(s.date), hours: s.hours, notes: s.notes || null, isBillable, billableRate: rate, costRate: owner.costRate };
    };
    const plain = (s: Saved): Saved => ({ date: s.date, projectId: s.projectId, taskId: s.taskId, hours: s.hours, notes: s.notes });
    const draft = (s: (typeof good.add)[number]) => ({ draftFrom: "auto", draftNote: evidence(s.sources, s.fromNotes, (t) => clock(Number(t.slice(0, 2)), Number(t.slice(3)))), draftMeetings: s.sources.filter((i) => i.kind === "meeting").map((i) => i.title.slice(0, 200)) });
    for (const s of good.add) {
      const data = await price(s);
      if (data) out.added.push({ ...plain(s), id: (await tx.timeEntry.create({ data: { userId: user.id, ...data, ...draft(s) } })).id });
    }
    for (const s of good.change) {
      const before = await tx.timeEntry.findFirst({ where: { id: s.id, userId: user.id, invoiceId: null, timerStartedAt: null, status: { in: ["UNSUBMITTED", "REJECTED"] } } }), data = await price(s);
      if (!before || !data) continue;
      await tx.timeEntry.update({ where: { id: s.id }, data: { ...data, ...draft(s) } });
      out.changed.push({ before: { id: s.id, ...saved(before), draftFrom: before.draftFrom, draftNote: before.draftNote, draftMeetings: before.draftMeetings, isBillable: before.isBillable, billableRate: before.billableRate?.toString() ?? null, costRate: before.costRate?.toString() ?? null }, after: { ...plain(s), id: s.id } });
    }
    await tx.autoRun.update({ where: { id: runId }, data: { status: "done", finishedAt: new Date(), sources: counts, changes: JSON.parse(JSON.stringify(out)) } });
    return out;
  }, { timeout: 30_000 });
  await audit(user.id, "auto", "TimeEntry", runId, null, { added: changes.added, changed: changes.changed });
  return changes;
}

/** Puts things back as they were before one use of Auto. Anything checked or edited since is left alone. */
export async function undoAuto(userId: string, runId: string): Promise<{ undone: number; left: number }> {
  const r = await db.$transaction(async (tx) => {
    const run = await tx.autoRun.findFirst({ where: { id: runId, userId, status: "done" } });
    if (!run) throw new Error("There is nothing to undo.");
    const c = run.changes as unknown as Changes;
    let undone = 0, left = 0;
    const untouched = async (d: Drafted) => {
      const e = await tx.timeEntry.findFirst({ where: { id: d.id, userId, draftFrom: "auto", invoiceId: null, timerStartedAt: null, status: { in: ["UNSUBMITTED", "REJECTED"] } } });
      return e && corrections([d], new Map([[e.id, saved(e)]])).length === 0;
    };
    for (const d of c.added) if (await untouched(d)) { await tx.timeEntry.delete({ where: { id: d.id } }); undone++; } else left++;
    for (const { before, after } of c.changed) {
      if (!(await untouched(after))) { left++; continue; }
      await tx.timeEntry.update({ where: { id: before.id }, data: { spentDate: parseISODate(before.date), projectId: before.projectId, taskId: before.taskId, hours: before.hours, notes: before.notes || null, isBillable: before.isBillable, billableRate: before.billableRate, costRate: before.costRate, ...CHECKED, ...(before.draftFrom ? { draftFrom: before.draftFrom, draftNote: before.draftNote, draftMeetings: before.draftMeetings } : {}) } });
      undone++;
    }
    await tx.autoRun.update({ where: { id: runId }, data: { status: "undone", finishedAt: new Date() } });
    return { undone, left };
  });
  await audit(userId, "auto_undo", "TimeEntry", runId, null, r);
  return r;
}

