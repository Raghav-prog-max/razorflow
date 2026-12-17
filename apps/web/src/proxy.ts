import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic gate only: without a session cookie there is no point rendering the
 * dashboard. The API checks the session itself on every request, so a forged or
 * revoked cookie still gets nothing.
 */
export function proxy(request: NextRequest) {
  if (!request.cookies.has("rf_session")) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/dashboard/:path*"] };
