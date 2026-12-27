import { createHash, randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/lib/authz";
import { microsoftApp } from "@/lib/microsoft";
import { SCOPES } from "@/lib/auto/microsoft";

/** Asks Microsoft for this person's own calendar, email and Teams. Once an administrator has agreed for the company, nobody sees a prompt. */
export async function GET(req: NextRequest) {
  const home = process.env.AUTH_URL ?? req.nextUrl.origin, user = await currentUser(), app = microsoftApp();
  if (!user) return NextResponse.redirect(new URL("/login", home));
  if (!app) return NextResponse.redirect(new URL("/time?auto=unavailable", home));
  const date = /^20\d{2}-\d{2}-\d{2}$/.test(req.nextUrl.searchParams.get("date") ?? "") ? req.nextUrl.searchParams.get("date")! : "";
  const view = req.nextUrl.searchParams.get("view") === "week" ? "week" : "day";
  const state = randomBytes(24).toString("base64url"), verifier = randomBytes(48).toString("base64url");
  const to = new URL(`${app.base}/authorize`);
  to.search = new URLSearchParams({
    client_id: app.id, response_type: "code", redirect_uri: `${home}/api/auto/callback`, response_mode: "query", scope: SCOPES, login_hint: user.email,
    state, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  }).toString();
  const res = NextResponse.redirect(to);
  res.cookies.set("tt-auto", JSON.stringify({ state, verifier, date, view }), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api/auto", maxAge: 600 });
  return res;
}
