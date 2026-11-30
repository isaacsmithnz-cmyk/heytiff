/* Server-side capability gate.

   Reads role + overrides from memberships PER REQUEST (React cache() = one
   query per request), NOT from the Auth0 session. The session caches orgRole
   until re-login, which is acceptable for a rare role change but wrong for a
   permissions toggle the owner just flipped — can() must reflect it on the
   next request. Side effect: the DB role also wins over a stale session role.

   The session is still the source of WHO (sub) and WHERE (orgId). */

import { cache } from "react";
import { auth0 } from "./auth0";
import { supabaseAdmin } from "./supabase-server";
import { isMasterOwner, resolve, type Capability, type Ownership } from "./permissions";
import type { Role } from "./roles-shared";
import { leftIn } from "./staff/left-team";

type Membership = {
  role: Role | null;
  permissions: unknown;
  userId: string;
  /** organizations.primary_owner_user_id — the master owner of the active org */
  primaryOwnerUserId: string;
  /** organizations.trading_name — drives the sidebar's business chip */
  orgName: string | null;
  /** organizations.state — the org's home state, and so the public-holiday
      calendar anyone without their own override is paid against. Rides the
      query that was already being made. */
  orgState: string | null;
  /** Their card here says they've left (lib/staff/left-team): the session is
      still open but the business is closed to them. */
  left?: boolean;
};

const EMPTY: Membership = {
  role: null,
  permissions: null,
  userId: "",
  // Never equal to a real userId, so isMasterOwner() can't accidentally
  // match when we failed to load anything.
  primaryOwnerUserId: " none",
  orgName: null,
  orgState: null,
};

const getMembership = cache(async (): Promise<Membership> => {
  const session = await auth0.getSession();
  const userId = session?.user.sub as string | undefined;
  const orgId = session?.orgId as string | undefined;
  if (!userId || !orgId) return EMPTY;

  const [membership, org, left] = await Promise.all([
    supabaseAdmin
      .from("memberships")
      .select("role, permissions")
      .eq("user_id", userId)
      .eq("org_id", orgId)
      .maybeSingle(),
    supabaseAdmin
      .from("organizations")
      .select("primary_owner_user_id, trading_name, state")
      .eq("id", orgId)
      .maybeSingle(),
    leftIn(userId, [orgId]),
  ]);

  // Fail closed: an error or missing row resolves to no capabilities.
  if (membership.error || !membership.data) return EMPTY;
  // someone who has left opens nothing, an owner excepted
  if (left.has(orgId) && membership.data.role !== "owner") return { ...EMPTY, left: true };
  return {
    role: (membership.data.role as Role) ?? null,
    permissions: membership.data.permissions,
    userId,
    primaryOwnerUserId:
      (org.data?.primary_owner_user_id as string | undefined) ?? EMPTY.primaryOwnerUserId,
    orgName: (org.data?.trading_name as string | undefined) ?? null,
    orgState: (org.data?.state as string | undefined) ?? null,
  };
});

/** Trading name of the active org — the chip under the sidebar wordmark.
    Null until the owner sets one (the legacy `name` column is a signup-email
    seed and is deliberately never shown). */
export async function getOrgName(): Promise<string | null> {
  return (await getMembership()).orgName;
}

/** The org's home state. The staff card resolves an unset holiday state
    against it, so a card can answer "which state's public holidays?" with a
    state rather than with a sentence about a setting. Null until the owner
    sets one — the caller then shows nothing rather than guessing. */
export async function getOrgState(): Promise<string | null> {
  return (await getMembership()).orgState;
}

/** Role + identity + who the org's master owner is — for ownership checks. */
export async function getOwnership(): Promise<Ownership> {
  const m = await getMembership();
  return { role: m.role, userId: m.userId, primaryOwnerUserId: m.primaryOwnerUserId };
}

/** True only for the org's single master owner (not co-owners). */
export async function isMaster(): Promise<boolean> {
  return isMasterOwner(await getOwnership());
}

/** The signed-in user's effective capabilities in their active org. */
export async function getCapabilities(): Promise<Set<Capability>> {
  const m = await getMembership();
  return resolve(m.role, m.permissions);
}

/** Server-side gate — use this, not hasMinRole, for every feature check. */
export async function can(capability: Capability): Promise<boolean> {
  return (await getCapabilities()).has(capability);
}

/** Fresh role from the DB — for the owner-intrinsic checks (change roles,
    invite/offboard, billing, org settings). Unlike the session-cached
    orgRole this is not stale-able: a demoted admin loses these on the next
    request, not at their next login. */
export async function getDbRole(): Promise<Role | null> {
  return (await getMembership()).role;
}

/** The server actions' shared front door. Server Functions are reachable by
    direct POST, so every action re-checks the session for itself — this is
    that check, plus the feature gate when a capability is named. Leave the
    capability off only where being a signed-in member IS the permission
    (your own staff card); a feature's actions must name the same capability
    that gates the feature's route. */
export async function requireOrg(
  capability?: Capability
): Promise<{ orgId: string; userId: string }> {
  const session = await auth0.getSession();
  if (!session) throw new Error("Not authenticated");
  const orgId = session.orgId as string | undefined;
  if (!orgId) throw new Error("No active organization");
  // a card here that says they have left closes every action (lib/staff/left-team);
  // the session's role keeps an owner in, as getMembership does
  if (session.orgRole !== "owner" && (await leftIn(session.user.sub as string, [orgId])).has(orgId))
    throw new Error("No longer on this team");
  if (capability && !(await can(capability))) throw new Error("Insufficient permissions");
  return { orgId, userId: session.user.sub as string };
}

/** Their card in the open business says they've left: the frame signs them out. */
export async function hasLeftTeam(): Promise<boolean> {
  return !!(await getMembership()).left;
}
