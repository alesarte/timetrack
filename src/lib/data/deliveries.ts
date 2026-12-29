import "server-only";
import { money as amount } from "@/lib/display";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getSettings } from "@/lib/data/settings";
import { payroll, payrollCsv } from "@/lib/data/payroll";
import { renderClaim } from "@/lib/expense-pdf";
import { MAX_ATTACHMENTS, addresses, sendMail, type Attachment } from "@/lib/mail";
import { payPeriod, previousMonth } from "@/lib/payroll";
import { readReceipt } from "@/lib/storage";
import { formatDate, formatDateShort, formatMonth, parseISODate, toISODate, todayIn } from "@/lib/time";

export const OFFICE_ZONE = "America/Edmonton";
/** Expenses before Timetrack went live were handled the old way. */
const DEXT_FROM = "2027-01-01";
const DEXT_DAY = 5;
const QUARTER_HOUR = 15 * 60 * 1000;

type Result = { sent: number; problems: number };

/** Records that a delivery is starting. Null when this one has already gone, or another is still running. */
async function claim(kind: "dext" | "payroll", key: string, period: string) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(724003)`;
    const busy = await tx.delivery.findFirst({ where: { kind, status: "sending", createdAt: { gt: new Date(Date.now() - QUARTER_HOUR) } } });
    if (busy) return null;
    const before = await tx.delivery.findUnique({ where: { key } });
    if (!before) return tx.delivery.create({ data: { kind, key, period } });
    if (before.status === "sent") return null;
    return tx.delivery.update({ where: { key }, data: { status: "sending", problem: null, createdAt: new Date(), finishedAt: null } });
  });
}

async function finish(id: string, kind: string, actorId: string | null, work: () => Promise<Result>): Promise<Result> {
  try {
    const r = await work();
    await db.delivery.update({ where: { id }, data: { status: "sent", items: r.sent, problem: r.problems ? `${r.problems} couldn't be sent` : null, finishedAt: new Date() } });
    await audit(actorId, "send", kind === "dext" ? "Dext" : "Payroll", id, null, r);
    return r;
  } catch (e) {
    const problem = e instanceof Error && !/prisma|sql/i.test(e.message) ? e.message : "Something went wrong.";
    console.error(`[delivery] FAILED ${kind}: ${problem}`);
    await db.delivery.update({ where: { id }, data: { status: "failed", problem, finishedAt: new Date() } });
    throw new Error(problem);
  }
}

// ---------------------------------------------------------------------------
// Dext
// ---------------------------------------------------------------------------

/** Expenses not yet sent, up to a date. When approval is on, only approved ones are ready. */
export async function dextQueue(until: string) {
  const s = await getSettings();
  const rows = await db.expense.findMany({
    where: { dextSentAt: null, spentDate: { gte: s.dextFrom ?? parseISODate(DEXT_FROM), lte: parseISODate(until) }, status: { not: "REJECTED" } },
    include: { user: true, category: true, project: { include: { client: true } } }, orderBy: [{ spentDate: "asc" }, { createdAt: "asc" }],
  });
  const ready = rows.filter((e) => !s.requireTimesheetApproval || e.status === "APPROVED");
  return { ready, waiting: rows.filter((e) => !ready.includes(e)) };
}
type Queued = Awaited<ReturnType<typeof dextQueue>>["ready"][number];

/** Phone photos are often bigger than an email can carry, so large ones are scaled down. PDFs go as they are. */
async function emailable(data: Buffer, type: string, name: string): Promise<Attachment> {
  const image = type.startsWith("image/") && type !== "image/heic" && type !== "image/heif";
  if (image && (data.length > 2_000_000 || type === "image/webp")) {
    const { default: sharp } = await import("sharp");
    const small = await sharp(data).rotate().resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true }).flatten({ background: "#fff" }).jpeg({ quality: 82 }).toBuffer();
    return { name: `${name.replace(/\.\w+$/, "")}.jpg`, type: "image/jpeg", data: small };
  }
  return { name, type, data };
}

const describe = (e: Queued) => [e.category.name, e.units && e.category.unitName ? `${Number(e.units)} ${e.category.unitName}` : null, e.notes].filter(Boolean).join(", ");

export async function sendToDext(opts: { until: string; period: string; key: string; actorId: string | null }): Promise<Result | null> {
  const s = await getSettings();
  if (!s.mailFrom || !s.dextAddress) throw new Error("Add the mailbox to send from and the Dext address first.");
  const from = s.mailFrom, to = [s.dextAddress];
  const run = await claim("dext", opts.key, opts.period);
  if (!run) return null;
  return finish(run.id, "dext", opts.actorId, async () => {
    const { ready } = await dextQueue(opts.until);
    const result = { sent: 0, problems: 0 };
    const money = (n: unknown) => amount(Number(n), s.currency);
    const done = async (ids: string[]) => { await db.expense.updateMany({ where: { id: { in: ids } }, data: { dextSentAt: new Date(), dextProblem: null } }); result.sent += ids.length; };
    const failed = async (ids: string[], dextProblem: string) => { await db.expense.updateMany({ where: { id: { in: ids } }, data: { dextProblem } }); result.problems += ids.length; };

    // One email for each receipt, so each becomes its own item in Dext.
    for (const e of ready.filter((x) => x.receiptBlobPath)) {
      let file: Attachment;
      try {
        file = await emailable(await readReceipt(e.receiptBlobPath!), e.receiptContentType ?? "application/octet-stream", e.receiptFileName ?? "receipt");
      } catch (err) {
        console.error("Receipt could not be read:", err instanceof Error ? err.message : err);
        await failed([e.id], "The receipt file couldn't be read."); continue;
      }
      if (file.data.length > MAX_ATTACHMENTS) { await failed([e.id], "The receipt is too large to email. Add it to Dext by hand."); continue; }
      const who = `${e.user.firstName} ${e.user.lastName}`, date = toISODate(e.spentDate);
      // A refusal from Microsoft stops the run: the rest would fail the same way, and what went is already marked.
      await sendMail({
        from, to, attachments: [file], subject: `Receipt ${date}, ${who}, ${money(e.totalCost)}`,
        text: [`Person: ${who}`, `Date: ${date}`, `Amount: ${money(e.totalCost)}`, `Category: ${e.category.name}`, `Client: ${e.project.client.name}`, `Project: ${e.project.name}${e.project.code ? ` (${e.project.code})` : ""}`, `Paid back to the person: ${e.isReimbursable ? "yes" : "no"}`, e.notes ? `Notes: ${e.notes}` : ""].filter(Boolean).join("\n"),
      });
      await done([e.id]);
    }

    // Mileage and anything else with no receipt goes as one claim for each person.
    const bare = ready.filter((x) => !x.receiptBlobPath);
    for (const userId of new Set(bare.map((e) => e.userId))) {
      const own = bare.filter((e) => e.userId === userId), who = `${own[0].user.firstName} ${own[0].user.lastName}`;
      const total = own.reduce((t, e) => t + Number(e.totalCost), 0);
      const pdf = await renderClaim({
        company: s.companyName, person: who, period: opts.period, currency: s.currency,
        lines: own.map((e) => ({ date: toISODate(e.spentDate), category: e.category.name, project: `${e.project.client.name}: ${e.project.name}`, detail: describe(e), amount: Number(e.totalCost) })),
      });
      await sendMail({ from, to, subject: `Expense claim ${opts.period}, ${who}, ${money(total)}`, text: `Mileage and other expenses with no receipt for ${who}.`, attachments: [{ name: `Expense claim ${who}.pdf`, type: "application/pdf", data: pdf }] });
      await done(own.map((e) => e.id));
    }
    return result;
  });
}

// ---------------------------------------------------------------------------
// Payroll
// ---------------------------------------------------------------------------

export async function sendPayroll(opts: { from: string; to: string; period: string; key: string; actorId: string | null }): Promise<Result | null> {
  const s = await getSettings();
  const to = addresses(s.payrollTo);
  if (!s.mailFrom || !to.length) throw new Error("Add the mailbox to send from and who gets payroll first.");
  const mailFrom = s.mailFrom;
  const run = await claim("payroll", opts.key, opts.period);
  if (!run) return null;
  return finish(run.id, "payroll", opts.actorId, async () => {
    const p = await payroll(opts.from, opts.to), csv = payrollCsv(p), waiting = p.people.reduce((t, x) => t + x.waiting, 0);
    const file = (name: string, text: string): Attachment => ({ name, type: "text/csv", data: Buffer.from(text, "utf8") });
    await sendMail({
      from: mailFrom, to, cc: addresses(s.payrollCc), subject: `${s.companyName} payroll hours, ${opts.period}`,
      text: [
        `Payroll hours for ${opts.period} are attached: one file with each person's hours, and one with every holiday by person and date.`,
        p.drafts.length ? `\nNot counted, because they are drafts nobody has checked: ${p.drafts.map((d) => `${d.name} ${d.hours} hours`).join(", ")}.` : "",
        waiting ? `\n${Math.round(waiting * 100) / 100} hours in this period haven't been approved yet, so the totals may still change.` : "",
      ].join("\n").trim(),
      attachments: [file(`Payroll ${opts.from} to ${opts.to}.csv`, csv.summary), file(`Payroll holidays ${opts.from} to ${opts.to}.csv`, csv.holidays)],
    });
    return { sent: p.people.length, problems: 0 };
  });
}

// ---------------------------------------------------------------------------
// Schedule
// ---------------------------------------------------------------------------

export const newKey = (kind: string) => `${kind}:by hand:${randomUUID()}`;
/** "January 2027" for a whole month, otherwise the dates. */
export const rangeName = (from: string, to: string) => {
  const month = payPeriod("month", from, null), day = (d: string) => formatDate(d);
  return month.from === from && month.to === to ? formatMonth(from) : from === to ? day(to) : `${from.slice(0, 4) === to.slice(0, 4) ? formatDateShort(from) : day(from)} to ${day(to)}`;
};

/** Sends whatever is due. Each month has one key, so it can be run as often as you like. A failed one is tried again after six hours. */
export async function runDeliveries(today = todayIn(OFFICE_ZONE)) {
  const s = await getSettings(), month = previousMonth(today), day = Number(today.slice(8)), period = formatMonth(month.from);
  const due = async (key: string) => { const d = await db.delivery.findUnique({ where: { key } }); return !d || (d.status !== "sent" && (d.finishedAt ?? d.createdAt).getTime() < Date.now() - 6 * 60 * 60 * 1000); };
  const dext = `dext:${month.from.slice(0, 7)}`, pay = `payroll:${month.from.slice(0, 7)}`;
  if (s.dextAutomatic && s.dextAddress && s.mailFrom && day >= DEXT_DAY && month.to >= DEXT_FROM && (await due(dext))) {
    await sendToDext({ until: month.to, period, key: dext, actorId: null }).catch(() => {}); // recorded, and shown on the Connections page
  }
  if (s.payrollDay && s.payrollTo && s.mailFrom && day >= s.payrollDay && month.to >= DEXT_FROM && (await due(pay))) {
    await sendPayroll({ from: month.from, to: month.to, period, key: pay, actorId: null }).catch(() => {});
  }
}
