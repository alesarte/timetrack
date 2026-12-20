import { NextResponse, type NextRequest } from "next/server";

// Fast redirect for visitors with no session cookie. This is a convenience only:
// real authorization happens in src/lib/authz.ts on every page and action.
export function proxy(req: NextRequest) {
  const hasSession =
    req.cookies.has("authjs.session-token") || req.cookies.has("__Secure-authjs.session-token");
  if (!hasSession) return NextResponse.redirect(new URL("/login", req.url));
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!login|api/auth|api/health|_next/static|_next/image|favicon.ico).*)"],
};
