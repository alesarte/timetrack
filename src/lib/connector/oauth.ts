import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";

// Lets each person connect their own Claude to Timetrack. Claude never sees a password, and every request
// runs with that person's own permissions.

/** Where Claude returns people after they agree. Nothing else may connect. */
export const CALLBACKS = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"];
export const SCOPE = "timetrack";
const HOUR = 60 * 60 * 1000, ACCESS = HOUR, REFRESH = 60 * 24 * HOUR, CODE = 5 * 60 * 1000;
/** A renewal whose reply got lost may be asked for again this soon after. */
const GRACE = 2 * 60 * 1000;

export const base = (req: { url: string }) => (process.env.AUTH_URL ?? new URL(req.url).origin).replace(/\/$/, "");
export const hash = (v: string) => createHash("sha256").update(v).digest("base64url");
const fresh = () => randomBytes(32).toString("base64url");

export class OAuthError extends Error { constructor(public code: string, message: string) { super(message); } }

/** The same return addresses always get the same ID, so registering can't fill the database. */
export async function register(name: unknown, redirectUris: unknown) {
  const uris = Array.isArray(redirectUris) ? [...new Set(redirectUris)].filter((u): u is string => typeof u === "string").sort() : [];
  if (!uris.length || uris.length !== (redirectUris as unknown[]).length || uris.some((u) => !CALLBACKS.includes(u))) throw new OAuthError("invalid_redirect_uri", "Only Claude can connect.");
  const id = `claude-${hash(uris.join(" ")).slice(0, 24)}`;
  await db.connectorClient.upsert({ where: { id }, update: {}, create: { id, name: "Claude", redirectUris: uris } });
  return { id, name: "Claude", uris };
}

export type Ask = { clientId: string; redirectUri: string; challenge: string; state: string };
/** Checks a request to connect. Throws rather than redirecting when it can't be trusted. */
export async function readAsk(q: Record<string, string | undefined>, resource: string): Promise<Ask> {
  const client = q.client_id ? await db.connectorClient.findUnique({ where: { id: q.client_id } }) : null;
  if (!client || !q.redirect_uri || !client.redirectUris.includes(q.redirect_uri) || !CALLBACKS.includes(q.redirect_uri)) throw new OAuthError("invalid_client", "This request didn't come from Claude.");
  if (q.response_type !== "code" || q.code_challenge_method !== "S256" || !/^[\w-]{43}$/.test(q.code_challenge ?? "")) throw new OAuthError("invalid_request", "Claude sent an incomplete request. Start again from Claude.");
  if (q.resource && q.resource.replace(/\/$/, "") !== resource) throw new OAuthError("invalid_target", "This request is for a different app.");
  return { clientId: client.id, redirectUri: q.redirect_uri, challenge: q.code_challenge!, state: (q.state ?? "").slice(0, 2000) };
}

export async function issueCode(userId: string, a: Ask) {
  const code = fresh();
  await db.connectorCode.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await db.connectorCode.create({ data: { hash: hash(code), clientId: a.clientId, userId, redirectUri: a.redirectUri, challenge: a.challenge, expiresAt: new Date(Date.now() + CODE) } });
  return code;
}

const tokens = () => {
  const access = fresh(), refresh = fresh(), now = Date.now();
  return { access, refresh, data: { accessHash: hash(access), accessExpiresAt: new Date(now + ACCESS), refreshHash: hash(refresh), refreshExpiresAt: new Date(now + REFRESH) } };
};
const reply = (t: { access: string; refresh: string }) => ({ access_token: t.access, token_type: "Bearer", expires_in: ACCESS / 1000, refresh_token: t.refresh, scope: SCOPE });

export async function redeemCode(p: { code: string; clientId: string; redirectUri: string; verifier: string }) {
  // Deleting it is what claims it, so a code works once even if two requests race.
  const row = await db.connectorCode.delete({ where: { hash: hash(p.code) } }).catch(() => null);
  const proof = Buffer.from(hash(p.verifier)), wanted = Buffer.from(row?.challenge ?? "");
  if (!row || row.expiresAt < new Date() || row.clientId !== p.clientId || row.redirectUri !== p.redirectUri || proof.length !== wanted.length || !timingSafeEqual(proof, wanted)) throw new OAuthError("invalid_grant", "That code has expired or was already used.");
  const t = tokens();
  await db.connectorGrant.deleteMany({ where: { userId: row.userId, refreshExpiresAt: { lt: new Date() } } });
  await db.connectorGrant.create({ data: { clientId: row.clientId, userId: row.userId, ...t.data } });
  return reply(t);
}

export async function renew(refresh: string, clientId: string) {
  const h = hash(refresh), dead = new OAuthError("invalid_grant", "Connect again.");
  const g = await db.connectorGrant.findFirst({ where: { OR: [{ refreshHash: h }, { previousRefresh: h }] }, include: { user: true } });
  if (!g || g.clientId !== clientId || g.refreshExpiresAt < new Date() || !g.user.isActive) throw dead;
  const renewedAt = g.accessExpiresAt.getTime() - ACCESS;
  if (g.refreshHash !== h && Date.now() - renewedAt > GRACE) {
    // An old token coming back means someone else may hold it, so the connection ends for everyone.
    await db.connectorGrant.delete({ where: { id: g.id } });
    throw dead;
  }
  const t = tokens();
  const { count } = await db.connectorGrant.updateMany({ where: { id: g.id, refreshHash: g.refreshHash }, data: { ...t.data, previousRefresh: h } });
  if (!count) throw dead;
  return reply(t);
}

/** Whose request this is, or null when the token is unknown, expired or belongs to someone who has left. */
export async function holder(header: string | null) {
  const token = header?.match(/^Bearer ([\w-]{43})$/i)?.[1];
  if (!token) return null;
  const g = await db.connectorGrant.findUnique({ where: { accessHash: hash(token) }, include: { user: true } });
  if (!g || g.accessExpiresAt < new Date() || !g.user.isActive) return null;
  if (!g.lastUsedAt || Date.now() - g.lastUsedAt.getTime() > 60_000) await db.connectorGrant.update({ where: { id: g.id }, data: { lastUsedAt: new Date() } });
  return g.user;
}
