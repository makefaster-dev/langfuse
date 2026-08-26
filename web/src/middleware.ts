import { NextResponse, type NextRequest } from "next/server";

/**
 * Signed-out visitors landing on the app root would otherwise download and
 * boot the entire authenticated app bundle just to discover client-side that
 * they must sign in. Redirect them to the sign-in page on the server instead,
 * so their first paint is the sign-in form.
 *
 * The check is presence-only: the session cookie name varies by deployment
 * (secure prefix, region/instance suffix) and its validity is still verified
 * by the auth layer afterwards. A stale cookie simply falls through to the
 * existing client-side guard.
 */
export function middleware(request: NextRequest) {
  const hasSessionCookie = request.cookies
    .getAll()
    .some((cookie) => cookie.name.includes("next-auth.session-token"));

  if (hasSessionCookie) {
    return NextResponse.next();
  }

  const url = request.nextUrl.clone();
  url.pathname = "/auth/sign-in";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  // Root only: deeper routes keep the client-side guard, which also encodes
  // the targetPath to return to after signing in.
  matcher: ["/"],
};
