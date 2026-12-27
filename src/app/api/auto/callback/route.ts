import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { requestToken } from "@/lib/microsoft";
import { SCOPES, graph, holdToken } from "@/lib/auto/microsoft";

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function GET(req: NextRequest) {
  const home = process.env.AUTH_URL ?? req.nextUrl.origin, user = await currentUser(), q = req.nextUrl.searchParams;
  if (!user) return NextResponse.redirect(new URL("/login", home));
  let saved: { state?: string; verifier?: string; date?: string; view?: string } = {};
  try { saved = JSON.parse(req.cookies.get("tt-auto")?.value ?? "{}"); } catch {}
  const back = (auto: string) => {
    const to = new URL("/time", home);
    if (saved.date && /^20\d{2}-\d{2}-\d{2}$/.test(saved.date)) to.searchParams.set("date", saved.date);
    to.searchParams.set("view", saved.view === "week" ? "week" : "day");
    to.searchParams.set("auto", auto);
    const res = NextResponse.redirect(to);
    res.cookies.set("tt-auto", "", { path: "/api/auto", maxAge: 0 });
    return res;
  };
  const code = q.get("code");
  if (!saved.state || !saved.verifier || !same(saved.state, q.get("state") ?? "")) return back("retry");
  if (!code) { console.error(`Auto: Microsoft said ${q.get("error")}`); return back("denied"); }
  try {
    const t = await requestToken({ grant_type: "authorization_code", code, redirect_uri: `${home}/api/auto/callback`, code_verifier: saved.verifier, scope: SCOPES });
    // The account they picked must be the one they use Timetrack with.
    const me = await graph<{ mail?: string | null; userPrincipalName?: string }>(t.token, "/me?$select=mail,userPrincipalName");
    if (![me.mail, me.userPrincipalName].some((x) => x?.toLowerCase() === user.email.toLowerCase())) return back("other");
    holdToken(user.id, t);
    await audit(user.id, "connect", "Microsoft365", null);
    return back("open");
  } catch (e) {
    console.error("Auto: connecting to Microsoft failed:", e instanceof Error ? e.message : e);
    return back("retry");
  }
}
