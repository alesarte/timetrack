import { OAuthError, register } from "@/lib/connector/oauth";

export async function POST(req: Request) {
  const headers = { "Cache-Control": "no-store" };
  try {
    const raw = await req.text(), b = raw.length < 20_000 ? JSON.parse(raw) : {};
    const c = await register(b?.client_name, b?.redirect_uris);
    return Response.json({ client_id: c.id, client_name: c.name, redirect_uris: c.uris, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none", scope: "timetrack" }, { status: 201, headers });
  } catch (e) {
    const known = e instanceof OAuthError;
    if (!known && !(e instanceof SyntaxError)) console.error("Connector registration failed:", e);
    return Response.json({ error: known ? e.code : "invalid_client_metadata", error_description: known ? e.message : "Unreadable request." }, { status: 400, headers });
  }
}
