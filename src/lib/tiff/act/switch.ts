/* WHO HAS TIFF'S NEW BRAIN — the per-person switch.

   Isaac first (2 December 2026: "Yes build" to the cards, the old Tiff
   staying live for everyone else until he says). TIFF_ACT_USER_IDS is a
   comma-separated list of Auth0 user ids (the session's `sub`), read as
   HQ_USER_IDS is (lib/hq/allow: an id, never an email). Fails closed: an
   unset list or a missing id is the old Tiff. */

export function isActUser(userId: string | null | undefined, raw: string | undefined = process.env.TIFF_ACT_USER_IDS): boolean {
  if (!userId) return false;
  return (raw ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean)
    .includes(userId.trim());
}
