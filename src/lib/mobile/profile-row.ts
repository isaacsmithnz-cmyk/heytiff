import { supabaseAdmin } from "@/lib/supabase-server";
import { requireMobileIdentity, type MobileIdentity } from "./identity";

/* A PHONE SIGN-IN HAS A PROFILE ROW TOO (Isaac, 29 November 2026: "yes fix
   it", to a team member invited that morning who joined and finished their
   first run on the phone alone, and had no `profiles` row).

   The web writes that row on every sign-in (lib/auth0's beforeSessionSaved).
   The phone never passes through there, so someone who only ever signs in on
   the phone had none, and everything that finds a person's address by their
   login came up empty for them: their email on Team, Xero's payroll match by
   address, a card made for them from Team.

   Written once, the first time the phone asks who it is (GET /me) and finds
   no row: the address and name come from Auth0's /userinfo with the phone's
   own token, as the first door reads them. A row already there is the web's
   and is left alone. Best effort, like the web's: a failure here never stands
   between someone and their day. */
export async function ensureProfileRow(
  request: Request,
  userId: string,
  identify: (r: Request) => Promise<MobileIdentity | Response> = requireMobileIdentity
): Promise<void> {
  try {
    const { data, error } = await supabaseAdmin.from("profiles").select("user_id").eq("user_id", userId).maybeSingle();
    if (error || data) return;
    const who = await identify(request);
    if (who instanceof Response || who.userId !== userId) return;
    await supabaseAdmin.from("profiles").upsert(
      {
        user_id: userId,
        email: who.shownEmail,
        name: who.name,
        last_login_at: new Date().toISOString(),
      },
      { onConflict: "user_id", ignoreDuplicates: true }
    );
  } catch (e) {
    console.error("[mobile] profile row:", e);
  }
}
