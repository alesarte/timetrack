import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/authz";
import { audit } from "@/lib/audit";
import { connect } from "@/lib/data/quickbooks";

export async function GET(req: NextRequest) {
  const user = await requireRole("ADMIN"), home = process.env.AUTH_URL ?? req.nextUrl.origin, q = req.nextUrl.searchParams;
  const back = (r: string) => {
    const res = NextResponse.redirect(new URL(`/manage/connections?quickbooks=${r}`, home));
    res.cookies.set("tt-qb", "", { path: "/api/quickbooks", maxAge: 0 });
    return res;
  };
  const mine = req.cookies.get("tt-qb")?.value ?? "", theirs = q.get("state") ?? "", code = q.get("code"), realm = q.get("realmId") ?? "";
  if (!mine || mine.length !== theirs.length || !timingSafeEqual(Buffer.from(mine), Buffer.from(theirs))) return back("retry");
  if (!code || !/^\d{1,30}$/.test(realm)) return back("denied");
  try {
    await connect(code, realm, `${home}/api/quickbooks/callback`, user.id);
    await audit(user.id, "connect", "QuickBooks", realm);
    return back("connected");
  } catch (e) {
    console.error("QuickBooks: connecting failed:", e instanceof Error ? e.message : e);
    return back(e instanceof Error && e.message.includes("different QuickBooks company") ? "other" : "retry");
  }
}
