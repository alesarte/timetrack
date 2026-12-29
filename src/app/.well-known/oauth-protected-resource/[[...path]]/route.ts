import { base, SCOPE } from "@/lib/connector/oauth";

export const dynamic = "force-dynamic";
export const GET = (req: Request) => Response.json({ resource: `${base(req)}/api/mcp`, authorization_servers: [base(req)], scopes_supported: [SCOPE], bearer_methods_supported: ["header"], resource_name: "Timetrack" });
