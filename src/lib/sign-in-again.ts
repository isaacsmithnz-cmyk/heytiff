import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

/* A SIGN-IN THAT CAME BACK WITHOUT ITS PROOF IS STARTED AGAIN, ONCE.

   A callback that arrives without the transaction cookie /auth/login set
   (lib/auth0 onCallback: the login screen sat open past the cookie's hour, it
   came back in another browser than the one it started in, as a phone's
   home-screen app and its browser are) used to be sent to `/`. That was the
   white door with its Sign in button; since 27 November `/` signed out is the
   front page, so a person who had just signed in found themselves on the
   website and was asked to sign in again (Isaac, 29 November 2026: "I've just
   signed into TIFF and it brought me to the website instead of to my portal.
   Then it makes me sign in again").

   Auth0 still holds their session, so starting the sign-in again here, from
   this browser, takes them straight in with no password. It is guarded so it
   can never loop through Auth0:

   - `/signing-in` sets the cookie to "1" and asks for it straight back
     (`?probe=1`). A browser that does not keep it blocks cookies outright and
     could never sign in this way: it goes to `/` as before.
   - Kept, the cookie becomes "2" and the sign-in starts again.
   - Another failure that finds "2" has already had its second go: `/`.
   - A completed callback clears it (proxy). It lives five minutes. */

export const SIGN_IN_AGAIN_PATH = "/signing-in";
export const SIGN_IN_AGAIN_COOKIE = "ht_again";
const MAX_AGE_SEC = 300;

function mark(res: NextResponse, value: string): NextResponse {
  res.cookies.set(SIGN_IN_AGAIN_COOKIE, value, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: MAX_AGE_SEC });
  return res;
}

export function clearSignInAgain(res: NextResponse): NextResponse {
  res.cookies.set(SIGN_IN_AGAIN_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}

/** The answer at /signing-in, or null on any other path. */
export function signInAgain(request: NextRequest): NextResponse | null {
  if (request.nextUrl.pathname !== SIGN_IN_AGAIN_PATH) return null;
  const at = (path: string) => new URL(path, request.nextUrl.origin);
  const was = request.cookies.get(SIGN_IN_AGAIN_COOKIE)?.value;
  if (request.nextUrl.searchParams.get("probe") === "1") {
    if (was !== "1") return clearSignInAgain(NextResponse.redirect(at("/")));
    return mark(NextResponse.redirect(at("/auth/login")), "2");
  }
  if (was === "2") return clearSignInAgain(NextResponse.redirect(at("/")));
  return mark(NextResponse.redirect(at(`${SIGN_IN_AGAIN_PATH}?probe=1`)), "1");
}
