import { OAuthError, redeemCode, renew } from "@/lib/connector/oauth";

export async function POST(req: Request) {
  const headers = { "Cache-Control": "no-store", Pragma: "no-cache" };
  try {
    const raw = await req.text(), q = new URLSearchParams(raw.length < 20_000 ? raw : ""), g = (k: string) => q.get(k) ?? "";
    if (g("grant_type") === "authorization_code") return Response.json(await redeemCode({ code: g("code"), clientId: g("client_id"), redirectUri: g("redirect_uri"), verifier: g("code_verifier") }), { headers });
    if (g("grant_type") === "refresh_token") return Response.json(await renew(g("refresh_token"), g("client_id")), { headers });
    throw new OAuthError("unsupported_grant_type", "Unsupported.");
  } catch (e) {
    if (e instanceof OAuthError) return Response.json({ error: e.code, error_description: e.message }, { status: 400, headers });
    console.error("Connector token failed:", e);
    return Response.json({ error: "server_error" }, { status: 500, headers });
  }
}
