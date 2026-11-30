import { Auth0Client } from "@auth0/nextjs-auth0/server";
import type { SdkError } from "@auth0/nextjs-auth0/errors";
import type { NextResponse } from "next/server";
import { supabaseAdmin } from "./supabase-server";
import { seedNameFor, splitName } from "./staff/name";
import { phoneSession } from "./phone-session";
import { leftIn, stillIn } from "./staff/left-team";

/* Make sure the user has a staff card in this org. Best effort, like the
   profiles upsert: a failure here must never block login — /dashboard/profile
   creates the row on demand as well.

   Exported because the invite-accept route needs it too: `beforeSessionSaved`
   runs only when the SDK saves a session it built, not on `updateSession`, so
   accepting an invite would otherwise leave a member with an org but no staff
   card for the whole of their first session. */
export async function ensureStaffCard(
  orgId: string,
  userId: string,
  session: { user: { name?: unknown; email?: string | null; picture?: unknown } },
  /** What the org already calls this person — today, the name typed on their
      invitation. Beats the identity provider because somebody here decided
      it; see the seed below for why the provider often has nothing. */
  knownAs?: string | null
) {
  try {
    const { data } = await supabaseAdmin
      .from("staff_profiles")
      .select("id")
      .eq("org_id", orgId)
      .eq("user_id", userId)
      .maybeSingle();
    if (data) return;

    /* AN ADDRESS IS NOT A NAME, AND AUTH0'S CLAIM IS OFTEN ONE. For any
       identity that never set a name — every fresh database sign-up — the
       `name` claim IS the sign-in address. The old seed was written to fall
       back to the local part and never got there: `??` only steps past null,
       and the claim is not null, it is the whole address. So production holds
       a card whose full_name reads 'isaacsmithnz+test@gmail.com'.

       THE FALLBACK IS THE LOCAL PART, NOT NULL, AND THAT IS A DELIBERATE
       SECOND CHOICE. Null is the cleaner record — it makes "nobody has ever
       told us this person's name" a state you can see — but only ONE reader
       in the app can survive it. `toStaffRow` splits the address for its own
       display; the other fifteen resolve a card through `displayNameOf` /
       `fullNameOf`, which have no address to fall back to and answer
       "Unnamed". Two nameless people then become two identical rows in every
       assignee picker, on Time & Pay, on the job sheet — indistinguishable,
       which is worse than an ugly handle. `ben` is not their name; it is a
       handle nobody can mistake for one, and it is what those screens have
       always drawn anyway.

       WHAT ACTUALLY FIXES THE NAME IS `knownAs` — the invitation carrying who
       the inviter is inviting. This line is the last resort behind it, and it
       is still reached by the founder at /start and by anyone signing in
       without an invitation. */
    const seedName = seedNameFor(session.user, knownAs);
    /* Seed the holiday state from the org so every calendar consumer — the
       presumption, the approver's screen, submit-time materialisation —
       resolves the same public holidays from this person's first day. An
       admin can point interstate crew at their own state on the staff card. */
    const { data: org } = await supabaseAdmin
      .from("organizations")
      .select("state")
      .eq("id", orgId)
      .maybeSingle();
    await supabaseAdmin.from("staff_profiles").insert({
      org_id: orgId,
      user_id: userId,
      // Auth0 hands us one `name` claim, so the seed splits it best-effort;
      // the person can correct either half on their own card.
      ...splitName(seedName),
      full_name: seedName,
      photo_url: (session.user.picture as string | undefined) ?? null,
      state: (org?.state as string | undefined) ?? null,
    });
  } catch (e) {
    console.error("Failed to ensure staff card:", e);
  }
}

/* A CALLBACK WITH NO TRANSACTION IS NOT A SERVER ERROR.

   The SDK's default answers "The state parameter is invalid." as a bare 500,
   which is what a person sees when /auth/callback arrives without the
   transaction cookie that /auth/login set: the sign-in was started on
   another host (see canonicalHostRedirect in proxy.ts), or the login screen
   sat open past the cookie's hour, or it came back in another browser than
   the one it began in, or the URL is a stale one from history. None of those
   is broken — the sign-in just has to be started again, from here, and Auth0
   still holds their session, so it needs no password. So it is started
   again, once: /signing-in (lib/sign-in-again.ts), which falls back to the
   front page when cookies are blocked or the second go fails too, so it can
   never loop through Auth0. Not `/` straight away: since the front page went
   loud, that put someone who had just signed in on the website, asked to sign
   in again (Isaac, 29 November 2026).

   Every OTHER callback failure keeps the SDK's default — a code exchange
   that fails will fail again, and a redirect would only hide it.

   Matched by `code`, not `instanceof`: `@auth0/nextjs-auth0/errors` ships
   ESM only, and jest leaves node_modules untransformed, so a runtime import
   of it fails to parse in every suite that loads this module (CI, not
   locally — the local node_modules is a symlink jest's ignore pattern does
   not match). The codes are the SDK's own; the test reads them back out of
   its dist to prove the strings are still right. */
const NO_TRANSACTION_CODES = new Set(["invalid_state", "missing_state"]);
export async function onCallback(
  error: SdkError | null,
  ctx: { returnTo?: string; appBaseUrl?: string }
): Promise<NextResponse> {
  /* Loaded here, not at the top: `next/server` reaches for the `Request`
     global on import, which jsdom does not have, and this module is imported
     by jsdom suites that only want ensureStaffCard. */
  const { NextResponse } = await import("next/server");
  const base = process.env.APP_BASE_URL ?? ctx.appBaseUrl ?? "/";
  if (error && NO_TRANSACTION_CODES.has(error.code)) {
    /* lib/sign-in-again's SIGN_IN_AGAIN_PATH, written out: that module loads next/server, which this one may not at import (the test holds them equal) */
    return NextResponse.redirect(new URL("/signing-in", base));
  }
  if (error) return new NextResponse(error.message, { status: 500 });
  return NextResponse.redirect(new URL(ctx.returnTo || "/", base));
}

export const auth0 = new Auth0Client({
  signInReturnToPath: "/dashboard",
  onCallback,
  beforeSessionSaved: async (session) => {
    const userId = session.user.sub;

    // Keep a per-user profile row current — created_at (first login) and
    // last_login_at power the HQ portal's user lists / tenure / activity. Best
    // effort: a profiles failure must never block login (same posture as the
    // org-creation error handling below).
    try {
      await supabaseAdmin.from("profiles").upsert(
        {
          user_id: userId,
          email: session.user.email ?? null,
          name: (session.user.name as string | undefined) ?? null,
          picture: (session.user.picture as string | undefined) ?? null,
          last_login_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );
    } catch (e) {
      console.error("Failed to sync profile:", e);
    }

    /* ORDERED, because one person can hold several memberships and this pick
       decides which workspace they open in. Unordered `limit(1)` let Postgres
       answer with whatever row it reached first, so somebody who had been
       invited to a second org could sign in to a different one than they did
       yesterday. Oldest first — the workspace they have had longest — with id
       as the tiebreak so two rows written in the same tick still resolve the
       same way every time. */
    const { data: memberships } = await supabaseAdmin
      .from("memberships")
      .select("org_id, role")
      .eq("user_id", userId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true });

    /* A business whose card says they've left opens nothing (lib/staff/left-team). */
    const seats = (memberships ?? []) as { org_id: string; role: string | null }[];
    const existing = stillIn(seats, await leftIn(userId, seats.map((m) => m.org_id)))[0];

    if (existing) {
      await ensureStaffCard(existing.org_id, userId, session);
      return { ...session, orgId: existing.org_id, orgRole: existing.role };
    }

    /* NO MEMBERSHIP, NO ORG — and signing in does not mint one.

       This used to call create_org_for_owner for anyone who arrived without a
       membership, which made "sign in" and "found a company" the same act. The
       cost was paid by invited people: whoever signed up BEFORE their invite
       existed became the owner of an empty company named after their gmail,
       and the invite then made them a member of a second one. A guard read the
       invitations table to spot that case, which only narrowed the window — it
       could not close it, because an invite that has not been created yet
       cannot be found. So the order in which two people did two things decided
       whether the product worked, and nothing on screen said so.

       An org is founded on /start now, by pressing a button that says it. A
       session with no orgId is a real, supported state: the proxy sends it to
       /start, which offers the invite waiting for this address or the door to
       create a company. */
    return session;
  },
});

/* A PHONE ROUTE ACTING FOR SOMEONE (lib/phone-session): while one runs the
   web's code for a person its token check verified, the app router's
   `getSession()` answers with that person. Nowhere else does anything
   change: outside a phone route there is no phone session, and a call with
   a request in hand is the SDK's own. */
const sdkGetSession = typeof auth0.getSession === "function" ? auth0.getSession.bind(auth0) : null;
if (sdkGetSession) {
  auth0.getSession = ((...args: unknown[]) => {
    const phone = args.length === 0 ? phoneSession() : null;
    if (phone) return Promise.resolve(phone);
    return (sdkGetSession as (...a: unknown[]) => ReturnType<typeof auth0.getSession>)(...args);
  }) as typeof auth0.getSession;
}
