import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/data/settings";
import { cents } from "@/lib/invoice-math";
import { money } from "@/lib/display";
import { invoicePayload, paymentPayload, quote, type Codes } from "@/lib/quickbooks";
import { seal, unseal } from "@/lib/secret-box";
import { toISODate } from "@/lib/time";

// Intuit's addresses. Tests outside production can point them at a stand-in.
const test = process.env.NODE_ENV !== "production" ? process.env.TEST_QUICKBOOKS_URL : undefined;
const AUTHORIZE = test ? `${test}/authorize` : "https://appcenter.intuit.com/connect/oauth2";
const TOKEN = test ? `${test}/token` : "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
const REVOKE = test ? `${test}/revoke` : "https://developer.api.intuit.com/v2/oauth2/tokens/revoke";
const API = test ?? (process.env.QUICKBOOKS_SANDBOX === "true" ? "https://sandbox-quickbooks.api.intuit.com" : "https://quickbooks.api.intuit.com");
const BOX = "quickbooks", LOCK = 724005;

export const quickBooksApp = () => {
  const { QUICKBOOKS_CLIENT_ID: id, QUICKBOOKS_CLIENT_SECRET: secret } = process.env;
  // Azure hands over the reference itself when a Key Vault secret can't be read.
  return id && secret && !`${id}${secret}`.includes("@Microsoft.KeyVault") ? { id, secret } : null;
};
export const authorizeUrl = (id: string, redirect: string, state: string) =>
  `${AUTHORIZE}?${new URLSearchParams({ client_id: id, response_type: "code", scope: "com.intuit.quickbooks.accounting", redirect_uri: redirect, state })}`;

class Refused extends Error {}
type Tokens = { access_token: string; refresh_token: string; expires_in: number };
async function requestTokens(params: Record<string, string>): Promise<Tokens> {
  const app = quickBooksApp();
  if (!app) throw new Error("The QuickBooks keys aren't set up on this copy of Timetrack.");
  const r = await fetch(TOKEN, { method: "POST", cache: "no-store", signal: AbortSignal.timeout(20_000), headers: { Authorization: `Basic ${Buffer.from(`${app.id}:${app.secret}`).toString("base64")}`, Accept: "application/json" }, body: new URLSearchParams(params) });
  const j = (await r.json().catch(() => ({}))) as Partial<Tokens> & { error?: string };
  if (r.ok && j.access_token && j.refresh_token) return j as Tokens;
  console.error(`QuickBooks token request failed: ${r.status} ${j.error ?? ""}`);
  if (j.error === "invalid_grant") throw new Refused("QuickBooks has ended the connection. Connect it again.");
  throw new Error("QuickBooks couldn't be reached. Timetrack will try again.");
}
const sealed = (t: Tokens) => ({ accessToken: seal(t.access_token, BOX), refreshToken: seal(t.refresh_token, BOX), accessExpiresAt: new Date(Date.now() + t.expires_in * 1000) });

/** Finishes connecting. The invoices of a different company never carry over to this one. */
export async function connect(code: string, realmId: string, redirect: string, userId: string) {
  const t = await requestTokens({ grant_type: "authorization_code", code, redirect_uri: redirect });
  const old = await db.quickBooksConnection.findUnique({ where: { id: 1 } });
  if (old && old.realmId !== realmId) throw new Error("That is a different QuickBooks company. Disconnect the current one first.");
  const data = { realmId, ...sealed(t), problem: null, connectedById: userId, connectedAt: new Date() };
  await db.quickBooksConnection.upsert({ where: { id: 1 }, update: data, create: { id: 1, sendFrom: new Date("2027-01-01T00:00:00Z"), ...data } });
  const info = (await query<{ CompanyName: string }>("select * from CompanyInfo", "CompanyInfo"))[0];
  await db.quickBooksConnection.update({ where: { id: 1 }, data: { companyName: info?.CompanyName ?? null } });
}

export async function disconnect() {
  const c = await db.quickBooksConnection.findUnique({ where: { id: 1 } }), app = quickBooksApp();
  if (!c) return;
  if (app) await fetch(REVOKE, { method: "POST", signal: AbortSignal.timeout(15_000), headers: { Authorization: `Basic ${Buffer.from(`${app.id}:${app.secret}`).toString("base64")}`, "Content-Type": "application/json" }, body: JSON.stringify({ token: unseal(c.refreshToken, BOX) }) }).catch(() => console.error("QuickBooks couldn't be told about the disconnection."));
  await db.quickBooksConnection.delete({ where: { id: 1 } });
}

/** A working access token. Each renewal replaces the last one, so only one may run at a time. */
async function access() {
  const read = () => db.quickBooksConnection.findUniqueOrThrow({ where: { id: 1 } });
  const fresh = (c: { accessExpiresAt: Date }) => c.accessExpiresAt.getTime() > Date.now() + 120_000;
  const c = await read();
  if (fresh(c)) return { realm: c.realmId, token: unseal(c.accessToken, BOX) };
  try {
    return await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK})`;
      const now = await tx.quickBooksConnection.findUniqueOrThrow({ where: { id: 1 } });
      if (fresh(now)) return { realm: now.realmId, token: unseal(now.accessToken, BOX) };
      const t = await requestTokens({ grant_type: "refresh_token", refresh_token: unseal(now.refreshToken, BOX) });
      await tx.quickBooksConnection.update({ where: { id: 1 }, data: { ...sealed(t), problem: null } });
      return { realm: now.realmId, token: t.access_token };
    }, { timeout: 40_000, maxWait: 10_000 });
  } catch (e) {
    if (e instanceof Refused) await db.quickBooksConnection.update({ where: { id: 1 }, data: { problem: e.message } });
    throw e;
  }
}

async function call<T>(path: string, body?: unknown, requestId?: string): Promise<T> {
  const a = await access(), q = new URLSearchParams({ minorversion: "75", ...(requestId ? { requestid: requestId } : {}) });
  const r = await fetch(`${API}/v3/company/${a.realm}/${path}${path.includes("?") ? "&" : "?"}${q}`, {
    method: body ? "POST" : "GET", cache: "no-store", signal: AbortSignal.timeout(30_000),
    headers: { Authorization: `Bearer ${a.token}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined,
  });
  const j = (await r.json().catch(() => ({}))) as T & { Fault?: { Error?: { Message?: string; Detail?: string }[] } };
  if (r.ok && !j.Fault) return j;
  const why = j.Fault?.Error?.[0];
  console.error(`QuickBooks refused ${path.split("?")[0]}: ${r.status} ${why?.Message ?? ""}`);
  if (r.status === 401) throw new Refused("QuickBooks didn't accept the connection. Connect it again.");
  throw new Error(why ? `QuickBooks said: ${(why.Detail || why.Message || "").slice(0, 300)}` : "QuickBooks couldn't be reached. Timetrack will try again.");
}
async function query<T>(sql: string, entity: string): Promise<T[]> {
  const j = await call<{ QueryResponse?: Record<string, T[]> }>(`query?${new URLSearchParams({ query: sql })}`);
  return j.QueryResponse?.[entity] ?? [];
}
/** The same request sent twice is only carried out once. */
const once = (body: unknown) => createHash("sha256").update(JSON.stringify(body)).digest("hex").slice(0, 40);

/** The items and tax codes to choose from when setting up. */
export async function quickBooksChoices() {
  const [items, codes] = await Promise.all([
    query<{ Id: string; Name: string; FullyQualifiedName?: string; Type: string }>("select * from Item where Active = true maxresults 1000", "Item"),
    query<{ Id: string; Name: string; Description?: string }>("select * from TaxCode where Active = true maxresults 100", "TaxCode"),
  ]);
  return {
    items: items.filter((i) => i.Type !== "Category" && i.Type !== "Group").map((i) => ({ id: i.Id, name: i.FullyQualifiedName ?? i.Name })).sort((a, b) => a.name.localeCompare(b.name)),
    codes: codes.map((c) => ({ id: c.Id, name: c.Name })),
  };
}

type QbInvoice = { Id: string; SyncToken: string; TotalAmt: number; Balance: number; CustomerRef: { value: string; name?: string } };
const byNumber = async (n: string) => (await query<QbInvoice>(`select * from Invoice where DocNumber = ${quote(n)}`, "Invoice"))[0];
const same = (a: number, b: number) => cents(a) === cents(b);

async function customer(c: { id: string; name: string; quickbooksId: string | null; address: string | null }, currency: string | null) {
  if (c.quickbooksId) return c.quickbooksId;
  // QuickBooks doesn't allow colons, tabs or new lines in a name.
  const name = c.name.replace(/[:\t\n]+/g, " ").trim().slice(0, 500);
  const found = (await query<{ Id: string }>(`select * from Customer where DisplayName = ${quote(name)}`, "Customer"))[0];
  const body = { DisplayName: name, CompanyName: name.slice(0, 100), ...(currency ? { CurrencyRef: { value: currency } } : {}), ...(c.address ? { BillAddr: Object.fromEntries(c.address.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 5).map((l, i) => [`Line${i + 1}`, l.slice(0, 500)])) } : {}) };
  const id = found?.Id ?? (await call<{ Customer: { Id: string } }>("customer", body, once(body))).Customer.Id;
  await db.client.update({ where: { id: c.id }, data: { quickbooksId: id } });
  return id;
}

async function sendInvoice(id: string, codes: Codes, home: string) {
  const inv = await db.invoice.findUniqueOrThrow({ where: { id }, include: { client: { include: { parent: { select: { address: true } } } }, lineItems: { orderBy: { sortOrder: "asc" } } } }), total = Number(inv.total);
  let was: QbInvoice | undefined;
  if (inv.quickbooksId) was = (await call<{ Invoice: QbInvoice }>(`invoice/${inv.quickbooksId}`)).Invoice;
  else {
    const found = await byNumber(inv.number);
    if (found) {
      if (!same(found.TotalAmt, total)) throw new Error(`QuickBooks already has an invoice numbered ${inv.number}, for ${money(found.TotalAmt, inv.currency)}. Change one of the numbers, then try again.`);
      await db.invoice.update({ where: { id }, data: { quickbooksId: found.Id, quickbooksAt: new Date(), quickbooksProblem: null } });
      return;
    }
  }
  const currency = inv.currency === home ? null : inv.currency;
  const body = {
    ...invoicePayload({
      number: inv.number, poNumber: inv.poNumber, issueDate: toISODate(inv.issueDate), dueDate: toISODate(inv.dueDate), notes: inv.notes, currency,
      discountPercent: inv.discountPercent === null ? null : Number(inv.discountPercent),
      lines: inv.lineItems.map((l) => ({ kind: l.kind, description: l.description, quantity: Number(l.quantity), unitPrice: Number(l.unitPrice), amount: Number(l.amount), taxed: l.taxed && Number(inv.taxPercent) > 0, taxed2: l.taxed2 && Number(inv.tax2Percent) > 0 })),
    }, was?.CustomerRef.value ?? (await customer({ ...inv.client, address: inv.client.address ?? inv.client.parent?.address ?? null }, currency)), codes),
    ...(was ? { Id: was.Id, SyncToken: was.SyncToken } : {}),
  };
  const qb = (await call<{ Invoice: QbInvoice }>("invoice", body, once(body))).Invoice;
  const problem = same(qb.TotalAmt, total) ? null : `QuickBooks worked this out as ${money(qb.TotalAmt, inv.currency)}, but it is ${money(total, inv.currency)} here. Check the tax codes under Connections, then send it again.`;
  await db.invoice.update({ where: { id }, data: { quickbooksId: qb.Id, quickbooksAt: new Date(), quickbooksProblem: problem } });
}

async function sendPayment(ids: string[], home: string) {
  const rows = await db.invoicePayment.findMany({ where: { id: { in: ids } }, include: { invoice: true }, orderBy: { id: "asc" } });
  const parts: { invoiceId: string; amount: number }[] = [];
  let who = "";
  for (const p of rows) {
    const inv = p.invoice;
    let qb = inv.quickbooksId ? (await call<{ Invoice: QbInvoice }>(`invoice/${inv.quickbooksId}`)).Invoice : undefined;
    // Invoices from before Timetrack are already in QuickBooks under the same number.
    if (!qb) {
      qb = await byNumber(inv.number);
      if (!qb) throw new Error(`Invoice ${inv.number} isn't in QuickBooks yet, so its payment can't be recorded there.`);
      if (!same(qb.TotalAmt, Number(inv.total))) throw new Error(`Invoice ${inv.number} is for a different amount in QuickBooks. Record this payment there by hand.`);
      await db.invoice.update({ where: { id: inv.id }, data: { quickbooksId: qb.Id, quickbooksAt: new Date() } });
    }
    if (cents(qb.Balance) < cents(Number(p.amount))) throw new Error(`QuickBooks shows ${money(qb.Balance, inv.currency)} owing on invoice ${inv.number}. This payment may already be recorded there.`);
    if (who && who !== qb.CustomerRef.value) throw new Error("These invoices belong to different customers in QuickBooks. Record this payment there by hand.");
    who = qb.CustomerRef.value;
    parts.push({ invoiceId: qb.Id, amount: Number(p.amount) });
  }
  const f = rows[0], body = paymentPayload(who, toISODate(f.paidDate), f.notes, parts, f.invoice.currency === home ? null : f.invoice.currency);
  // Keyed on our own records, so two real payments of the same amount on the same day are both kept.
  const made = await call<{ Payment: { Id: string } }>("payment", body, once([ids, body]));
  await db.invoicePayment.updateMany({ where: { id: { in: ids } }, data: { quickbooksId: made.Payment.Id, quickbooksProblem: null } });
}

const text = (e: unknown) => (e instanceof Error && !/prisma/i.test(e.message) ? e.message : "Something went wrong. Timetrack will try again.");
const local = globalThis as unknown as { timetrackQuickBooks?: Promise<void>; timetrackQuickBooksAgain?: boolean };

/** Copies sent invoices and their payments to QuickBooks. Anything that fails is noted on the invoice and tried again. */
export async function syncQuickBooks(): Promise<void> {
  // One at a time. A request that arrives during a run gets a run of its own afterwards.
  if (local.timetrackQuickBooks) { local.timetrackQuickBooksAgain = true; return local.timetrackQuickBooks; }
  local.timetrackQuickBooks = (async () => {
    do { local.timetrackQuickBooksAgain = false; await run(); } while (local.timetrackQuickBooksAgain);
  })().finally(() => { local.timetrackQuickBooks = undefined; });
  return local.timetrackQuickBooks;
}
async function run() {
  const c = await db.quickBooksConnection.findUnique({ where: { id: 1 } });
  if (!c || !quickBooksApp() || c.problem || !c.serviceItemId || !c.expenseItemId || !c.taxCodeId || !c.noTaxCodeId) return;
  const codes: Codes = { serviceItemId: c.serviceItemId, expenseItemId: c.expenseItemId, taxCodeId: c.taxCodeId, taxCode2Id: c.taxCode2Id, noTaxCodeId: c.noTaxCodeId };
  const home = (await getSettings()).currency;
  const invoices = await db.invoice.findMany({ where: { status: { in: ["OPEN", "PAID"] }, harvestId: null, quickbooksAt: null, issueDate: { gte: c.sendFrom } }, orderBy: { issueDate: "asc" }, take: 50, select: { id: true } });
  for (const i of invoices) {
    try { await sendInvoice(i.id, codes, home); } catch (e) {
      if (e instanceof Refused) return void (await db.quickBooksConnection.updateMany({ where: { id: 1 }, data: { problem: e.message } }));
      await db.invoice.update({ where: { id: i.id }, data: { quickbooksProblem: text(e) } });
    }
  }
  const payments = await db.invoicePayment.findMany({ where: { quickbooksId: null, harvestId: null, paidDate: { gte: c.sendFrom }, invoice: { OR: [{ quickbooksId: { not: null } }, { harvestId: { not: null } }] } }, orderBy: { createdAt: "asc" }, take: 100 });
  const groups = new Map<string, string[]>();
  for (const p of payments) groups.set(p.groupId ?? p.id, [...(groups.get(p.groupId ?? p.id) ?? []), p.id]);
  for (const [group, ids] of groups) {
    // A shared payment waits until every invoice it covers is there.
    if ((await db.invoicePayment.count({ where: { groupId: group } })) > ids.length) continue;
    try { await sendPayment(ids.sort(), home); } catch (e) {
      if (e instanceof Refused) return void (await db.quickBooksConnection.updateMany({ where: { id: 1 }, data: { problem: e.message } }));
      await db.invoicePayment.updateMany({ where: { id: { in: ids } }, data: { quickbooksProblem: text(e) } });
    }
  }
}
