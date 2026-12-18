import { type NextRequest, NextResponse } from "next/server";

// Navigation convenience only: requests for workspace pages without any session cookie go
// straight to sign-in. Real authentication happens on the server for every page and API route.
const SESSION_COOKIES = ["__Host-docket_session", "docket_session"];

export function proxy(request: NextRequest) {
  if (SESSION_COOKIES.some((name) => request.cookies.has(name))) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(request.nextUrl.pathname + request.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/dashboard/:path*", "/matters/:path*", "/clients/:path*"],
};
