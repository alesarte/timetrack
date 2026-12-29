"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { disconnect, syncQuickBooks } from "@/lib/data/quickbooks";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { bool, num, optDate, optStr, safeError, type FormState } from "@/lib/form";
import { addresses, isEmail, sendMail } from "@/lib/mail";
import { newKey, rangeName, sendPayroll, sendToDext } from "@/lib/data/deliveries";
import { firstPayday } from "@/lib/data/payroll";
import { payPeriod } from "@/lib/payroll";
import { todayIn } from "@/lib/time";

type Said = { ok?: string; error?: string };

export async function saveConnections(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN");
    const data = {
      mailFrom: optStr(fd, "mailFrom", 200), dextAddress: optStr(fd, "dextAddress", 200), dextAutomatic: bool(fd, "dextAutomatic"), dextFrom: optDate(fd, "dextFrom"),
      payrollTo: optStr(fd, "payrollTo", 500), payrollCc: optStr(fd, "payrollCc", 500), payrollDay: num(fd, "payrollDay", { min: 1, max: 28 }),
    };
    for (const v of [data.mailFrom, data.dextAddress].filter((x) => x !== null)) if (!isEmail(v)) return { error: `“${v}” isn't an email address.` };
    for (const v of [...addresses(data.payrollTo), ...addresses(data.payrollCc)]) if (!isEmail(v)) return { error: `“${v}” isn't an email address.` };
    if (data.dextAutomatic && !(data.mailFrom && data.dextAddress)) return { error: "Add the mailbox and the Dext address before turning on automatic sending." };
    if (data.payrollDay && !(data.mailFrom && data.payrollTo)) return { error: "Add the mailbox and who gets payroll before choosing a day." };
    if (data.payrollDay && !Number.isInteger(data.payrollDay)) return { error: "Choose a whole day of the month." };
    const before = await db.companySettings.findUnique({ where: { id: 1 } });
    const after = await db.companySettings.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
    await audit(user.id, "update", "CompanySettings", "1", before, after);
  } catch (e) {
    return safeError(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function saveQuickBooks(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const user = await requireRole("ADMIN"), pick = (k: string) => { const v = optStr(fd, k, 30); if (v && !/^\d+$|^[A-Z]{2,10}$/.test(v)) throw new Error("Choose from the lists."); return v; };
    const sendFrom = optDate(fd, "sendFrom");
    if (!sendFrom) return { error: "Enter the date to start from." };
    const data = { serviceItemId: pick("serviceItemId"), expenseItemId: pick("expenseItemId"), taxCodeId: pick("taxCodeId"), taxCode2Id: pick("taxCode2Id"), noTaxCodeId: pick("noTaxCodeId"), sendFrom };
    if (!data.serviceItemId || !data.expenseItemId || !data.taxCodeId || !data.noTaxCodeId) return { error: "Choose both items and both tax codes." };
    await db.quickBooksConnection.update({ where: { id: 1 }, data });
    await audit(user.id, "update", "QuickBooks", null, null, data);
  } catch (e) {
    return safeError(e);
  }
  after(syncQuickBooks);
  revalidatePath("/manage/connections");
  return { ok: true };
}

export async function disconnectQuickBooks() {
  const user = await requireRole("ADMIN");
  await disconnect();
  await audit(user.id, "disconnect", "QuickBooks", null);
  revalidatePath("/manage/connections");
}

async function said(f: () => Promise<string>): Promise<Said> {
  try { return { ok: await f() }; } catch (e) { return { error: safeError(e)?.error }; } finally { revalidatePath("/manage/connections"); }
}

/** Sends a short note from the mailbox to the person asking, to prove the permission works. */
export async function testMailbox(): Promise<Said> {
  return said(async () => {
    const user = await requireRole("ADMIN"), s = await db.companySettings.findUnique({ where: { id: 1 } });
    if (!s?.mailFrom) throw new Error("Save the mailbox to send from first.");
    await sendMail({ from: s.mailFrom, to: [user.email], subject: "Timetrack can send email", text: "This is a test from Timetrack. Receipts and payroll reports will come from this mailbox." });
    await audit(user.id, "test", "Mailbox", null);
    return "Sent. Check your inbox.";
  });
}

export async function sendDextNow(): Promise<Said> {
  return said(async () => {
    const user = await requireRole("ADMIN"), today = todayIn(user.timezone);
    const r = await sendToDext({ until: today, period: `up to ${rangeName(today, today)}`, key: newKey("dext"), actorId: user.id });
    if (!r) throw new Error("Another send is still running. Try again in a few minutes.");
    return `${r.sent} expense${r.sent === 1 ? "" : "s"} sent.${r.problems ? ` ${r.problems} couldn't be sent; see the list.` : ""}`;
  });
}

export async function emailPayroll(by: string, date: string): Promise<Said> {
  return said(async () => {
    const user = await requireRole("ADMIN");
    if (!/^20\d{2}-\d{2}-\d{2}$/.test(date)) throw new Error("Choose a period.");
    const p = payPeriod(by === "two-weeks" ? "two-weeks" : "month", date, await firstPayday());
    const r = await sendPayroll({ from: p.from, to: p.to, period: rangeName(p.from, p.to), key: newKey("payroll"), actorId: user.id });
    if (!r) throw new Error("Another send is still running. Try again in a few minutes.");
    return "Sent.";
  });
}
