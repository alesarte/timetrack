import { base, SCOPE } from "@/lib/connector/oauth";

export const dynamic = "force-dynamic";
export function GET(req: Request) {
  const b = base(req);
  return Response.json({
    issuer: b, authorization_endpoint: `${b}/connect`, token_endpoint: `${b}/api/connector/token`, registration_endpoint: `${b}/api/connector/register`,
    response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"], scopes_supported: [SCOPE],
  });
}
