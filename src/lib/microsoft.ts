import "server-only";

// Microsoft addresses. Tests outside production can point them at a stand-in.
const local = process.env.NODE_ENV !== "production";
export const GRAPH = (local && process.env.TEST_GRAPH_URL) || "https://graph.microsoft.com/v1.0";
const LOGIN = (local && process.env.TEST_LOGIN_URL) || "https://login.microsoftonline.com";

/** Uses the same app registration people sign in with, so there is no second secret to look after. */
export const microsoftApp = () => {
  const { AUTH_MICROSOFT_ENTRA_ID_ID: id, AUTH_MICROSOFT_ENTRA_ID_SECRET: secret, AUTH_MICROSOFT_ENTRA_ID_TENANT_ID: tenant } = process.env;
  return id && secret && tenant ? { id, secret, base: `${LOGIN}/${tenant}/oauth2/v2.0` } : null;
};

export async function requestToken(params: Record<string, string>): Promise<{ token: string; expiresAt: number }> {
  const app = microsoftApp();
  if (!app) throw new Error("Microsoft 365 isn't set up on this copy of Timetrack.");
  const r = await fetch(`${app.base}/token`, { method: "POST", body: new URLSearchParams({ client_id: app.id, client_secret: app.secret, ...params }), signal: AbortSignal.timeout(15_000), cache: "no-store" });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!r.ok || !j.access_token) { console.error(`Microsoft token request failed: ${r.status} ${j.error ?? ""}`); throw new Error("Microsoft didn't accept the request. Try again, and check the app's client secret if it keeps happening."); }
  return { token: j.access_token, expiresAt: Date.now() + (j.expires_in ?? 3600) * 1000 };
}
