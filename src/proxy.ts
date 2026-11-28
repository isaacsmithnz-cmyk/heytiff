import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { auth0 } from "./lib/auth0";
import { INVITEE_HINT_COOKIE, clearInviteeHint, hintedLoginUrl } from "./lib/invite-hint";
import { SIGN_IN_AGAIN_COOKIE, clearSignInAgain, signInAgain } from "./lib/sign-in-again";

// Login gate only (optimistic, per Next 16 proxy guidance). Fine-grained HQ
// staff authorization (the HQ_USER_IDS allowlist → 404) lives in the /hq layout,
// pages and every /hq server action — never here.
const protectedRoutes = ["/dashboard", "/hq", "/welcome", "/start"];

/* Routes that need a WORKSPACE, not just a login.

   Signing in no longer founds a company (lib/auth0.ts), so "signed in with no
   org" is now a normal state rather than a failure — and every screen below
   reads org-scoped data, so landing there without one is a page of nothing.
   /start is where those people go.

   THIS IS STILL NOT A DATA READ. orgId is already in the session the login
   gate above just fetched, so the check costs nothing and the rule the file
   header sets — no DB in the proxy — holds.

   /hq is deliberately absent: it is HeyTiff's own portal, gated by an email
   allowlist, and belonging to a customer workspace is not what qualifies you
   for it. /start is absent for the obvious reason. */
const orgRoutes = ["/dashboard", "/welcome"];

/* THE APP HAS ONE ADDRESS, AND SIGN-IN ONLY WORKS FROM IT.

   The Auth0 SDK builds the callback from APP_BASE_URL — `go.hey-tiff.com` —
   whichever host served the page. The transaction cookie that proves the
   callback is ours is set on the host that STARTED the sign-in. So a sign-in
   begun on `www.hey-tiff.com` or `heytiff.vercel.app` (both still answer, one
   is an old bookmark, one is the future marketing site) sets its cookie
   there, comes back to `go.`, finds nothing, and the SDK answers "The state
   parameter is invalid." — a 500 with a sentence on it. Isaac read that as
   the website being down (2026-09-08).

   Send every other host to the canonical one first, path and query intact,
   before the SDK sees the request. Production only: preview deployments share
   the same APP_BASE_URL and would otherwise redirect themselves to prod. 308
   so the method survives, and so browsers cache the move. */
function canonicalHostRedirect(request: NextRequest): NextResponse | null {
  if (process.env.VERCEL_ENV !== "production") return null;
  const base = process.env.APP_BASE_URL;
  if (!base) return null;
  let canonical: URL;
  try {
    canonical = new URL(base);
  } catch {
    return null;
  }
  const host = request.headers.get("host");
  if (!host || host === canonical.host) return null;
  const to = new URL(request.nextUrl.pathname + request.nextUrl.search, canonical);
  return NextResponse.redirect(to, 308);
}

/* THE SCHEDULED ROUTES ARE LET STRAIGHT THROUGH. Vercel's scheduler calls a
   cron on the deployment's own `*.vercel.app` address, not on
   `go.hey-tiff.com`, and it does not follow redirects: "the job completes
   without further requests" (Vercel's Managing Cron Jobs page, read
   2026-09-26). So the canonical-host move above answered every scheduled call
   with a 308 and the route never ran: the nightly ServiceM8 sync, the
   reminder letters and the Xero drift sweep all stopped on 8 September, when
   the move shipped, and nothing logged it (a redirected cron leaves no log
   line). Seen 2026-09-26: a triggered run met a 308 on
   heytiff-<id>.vercel.app.

   Nothing here protects them anyway: they need no session and no workspace,
   and each checks CRON_SECRET itself (lib/integrations/cron-auth), which is
   the whole gate whichever host the call arrived on. */
const CRON_PATH = "/api/cron/";

/* SERVICEM8'S PINGS ARE LET STRAIGHT THROUGH TOO (two-way phase 4). The
   address we subscribe at is APP_BASE_URL's, so a ping should already
   arrive on the canonical host; but a 308 answering a machine's POST is a
   ping lost (ServiceM8 wants a 2xx inside 10 s, and retries, then turns
   the subscription off), and the session middleware has nothing to do on
   a call no person makes. The route's own check of the secret in the path
   (api/integrations/servicem8/webhook/[hook]) is the whole gate. The same
   string as sm8-hook-plan's HOOK_PATH, which proxy.test holds; spelled out
   here so the proxy loads nothing of ServiceM8's. */
const HOOK_PATH = "/api/integrations/servicem8/webhook/";

/* THE PHONE'S ROUTES ARE LET THROUGH TOO (native app, phase 1). The phone
   carries no cookie, only Auth0's access token, which the route itself
   checks (lib/mobile/auth): there is no session here to roll and nothing to
   redirect to sign-in. And not moved to the canonical host either: a
   redirected fetch drops its Authorization header on the way, so a 308 here
   would answer every call from the phone with a 401 it could not explain. */
export const MOBILE_PATH = "/api/mobile/";

/* EMAIL TO TIFF IS LET THROUGH TOO (28 October 2026). Resend posts each email
   sent to a business's Tiff address here; it is a machine's call, signed,
   and the route's own check of that signature (api/email/in) is the whole
   gate. A 308 would lose the post, and there is no session to roll. */
export const EMAIL_IN_PATH = "/api/email/in";

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;

  if (path.startsWith(CRON_PATH)) return NextResponse.next();
  if (path.startsWith(HOOK_PATH)) return NextResponse.next();
  if (path.startsWith(MOBILE_PATH)) return NextResponse.next();
  if (path === EMAIL_IN_PATH) return NextResponse.next();

  const moved = canonicalHostRedirect(request);
  if (moved) return moved;

  /* The sign-in straight after a new invitee sets their password arrives
     bare; fill their address in before the SDK starts it (lib/invite-hint.ts). */
  const hinted = hintedLoginUrl(request);
  if (hinted) return NextResponse.redirect(hinted);

  /* A sign-in that came back without its proof is started again, once (lib/sign-in-again.ts). */
  const again = signInAgain(request);
  if (again) return again;

  /* A SERVER ACTION ISN'T A VISIT. Next reads any cookie the proxy sets on
     an action as the action changing it, answers "revalidated", and the
     page is drawn again on the server and every link on it fetched again.
     The session's rolling cookie is set on every request, so the bell's two
     reads a minute redrew whatever page was open, every minute, and a quote
     page whose redraw failed a check was sent back to the Workboard
     (Isaac, 2026-10-06: "it keeps reloading and going back to Workboard").
     The session still rolls on every page and every fetch; an action only
     reads it. */
  const isAction = request.method === "POST" && request.headers.has("next-action");

  // Auth0 handles /auth/* routes and maintains rolling sessions on all routes
  const authResponse = isAction && !path.startsWith("/auth/") ? NextResponse.next() : await auth0.middleware(request);

  if (path.startsWith("/auth/")) {
    // one sign-in has now completed; the hint was for that one only
    if (path === "/auth/callback" && request.cookies.has(INVITEE_HINT_COOKIE)) {
      clearInviteeHint(authResponse);
    }
    if (path === "/auth/callback" && request.cookies.has(SIGN_IN_AGAIN_COOKIE)) {
      clearSignInAgain(authResponse);
    }
    return authResponse;
  }

  /* `/` IS HOME WHEN YOU ARE SIGNED IN (v2, Isaac, 17 October 2026: "Home
     address, that's fine"). The door stays at `/` for everyone else. Home's
     page lives at /dashboard until the frame's routes move, so a signed-in
     visit to `/` goes there; the session read is the cookie the SDK just
     handled, no database. */
  if (path === "/") {
    const session = await auth0.getSession(request);
    if (session) return NextResponse.redirect(new URL(session.orgId ? "/dashboard" : "/start", request.url));
    return authResponse;
  }

  if (protectedRoutes.some((route) => path.startsWith(route))) {
    const session = await auth0.getSession(request);
    if (!session) {
      return NextResponse.redirect(new URL("/auth/login", request.url));
    }
    if (!session.orgId && orgRoutes.some((route) => path.startsWith(route))) {
      return NextResponse.redirect(new URL("/start", request.url));
    }
  }

  return authResponse;
}

export const config = {
  /* `brand` joins the exclusions because Auth0 and every mail client fetch
     those files — the logo, the font — while nobody is signed in, from their
     own servers. Running the session middleware on a PNG request achieved
     nothing except doing it on every one of them.

     ServiceM8's pings (HOOK_PATH above) are left out too, so the proxy never
     runs on a machine's call at all, and so are the phone's routes
     (MOBILE_PATH); the checks at the top of proxy() stay, for a matcher that
     ever drifts. proxy.test holds both. */
  matcher: [
    "/((?!_next/static|_next/image|brand/|favicon.ico|sitemap.xml|robots.txt|api/integrations/servicem8/webhook/|api/mobile/|api/email/in$).*)",
  ],
};
