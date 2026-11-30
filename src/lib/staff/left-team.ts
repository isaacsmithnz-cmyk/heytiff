import { supabaseAdmin } from "@/lib/supabase-server";

/* SOMEONE WHO HAS LEFT DOESN'T GET IN.

   Deactivate on a person's card moves them to People who have left and keeps
   everything on it; it used to leave their sign-in alone too, so a login
   whose card said Inactive still opened the business as staff (Isaac, 30
   November 2026: "it should?", then "Yes, fix"). Now a membership whose
   card in that business is Inactive opens nothing: not at sign-in on the
   web, not on the phone, and not on the next request of a session already
   open. The membership row itself stays, with its role and permissions, so
   Reactivate gives back exactly what they had.

   An owner is never shut out this way: deactivating your own card, or an
   owner's, must not lock the business's owner out of it. */

type Seat = { org_id: string; role: string | null };

/** The businesses, of those given, where this login's staff card says they've left. */
export async function leftIn(userId: string, orgIds: string[]): Promise<Set<string>> {
  if (orgIds.length === 0) return new Set();
  // a failed read shuts nobody out: the card read is a refinement of the
  // membership, which has already said yes
  try {
    const { data, error } = await supabaseAdmin
      .from("staff_profiles")
      .select("org_id")
      .eq("user_id", userId)
      .eq("status", "Inactive")
      .in("org_id", orgIds);
    if (error) return new Set();
    return new Set(((data ?? []) as { org_id: string }[]).map((r) => r.org_id));
  } catch {
    return new Set();
  }
}

/** The seats still open: every one but a non-owner's in a business they've left. */
export function stillIn<T extends Seat>(seats: T[], left: Set<string>): T[] {
  return seats.filter((s) => s.role === "owner" || !left.has(s.org_id));
}
