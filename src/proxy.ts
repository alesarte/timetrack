import { NextResponse, type NextRequest } from "next/server";

// Fast redirect for visitors with no session cookie. This is a convenience only:
// real authorization happens in src/lib/authz.ts on every page and action.
export function proxy(req: NextRequest) {
  // A large session is split across "...session-token.0", ".1" and so on. Missing those
  // here while the login page accepts them sends the browser round in circles.
  const hasSession = req.cookies.getAll().some((c) => /^(__Secure-)?authjs\.session-token(\.\d+)?$/.test(c.name));
  if (!hasSession && req.nextUrl.pathname === "/connect") return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(`/connect${req.nextUrl.search}`)}`, req.url));
  if (!hasSession) return NextResponse.redirect(new URL("/login", req.url));
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!login|api/auth|api/health|_next/static|_next/image|favicon.ico|apple-icon.png|api/mcp|api/connector/register|api/connector/token|\\.well-known).*)"],
};
