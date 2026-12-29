import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/authz";
import { authorizeUrl, quickBooksApp } from "@/lib/data/quickbooks";

export async function GET(req: NextRequest) {
  await requireRole("ADMIN");
  const home = process.env.AUTH_URL ?? req.nextUrl.origin, app = quickBooksApp();
  if (!app) return NextResponse.redirect(new URL("/manage/connections?quickbooks=unavailable", home));
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(authorizeUrl(app.id, `${home}/api/quickbooks/callback`, state));
  res.cookies.set("tt-qb", state, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api/quickbooks", maxAge: 600 });
  return res;
}
