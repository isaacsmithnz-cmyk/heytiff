/**
 * @jest-environment node
 */

/* Someone who only ever signs in on the phone gets the profile row the web's
   sign-in writes, once, from Auth0's own answer; a row already there is never
   touched, and nothing here can fail the phone's call. */

let existing: { user_id: string } | null = null;
let readError: unknown = null;
const upserts: { row: Record<string, unknown>; opts: Record<string, unknown> }[] = [];

jest.mock("@/lib/supabase-server", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: existing, error: readError }) }) }),
      upsert: async (row: Record<string, unknown>, opts: Record<string, unknown>) => {
        upserts.push({ row, opts });
        return { error: null };
      },
    }),
  },
}));
jest.mock("../identity", () => ({ requireMobileIdentity: async () => new Response(null, { status: 401 }) }));

import { ensureProfileRow } from "../profile-row";

const req = new Request("https://x/api/mobile/me");
const who = (over: Partial<{ userId: string; shownEmail: string | null; name: string | null }> = {}) => async () => ({
  userId: "auth0|a",
  email: "sam@example.com",
  shownEmail: "sam@example.com",
  name: "Sam Lee",
  ...over,
});

beforeEach(() => {
  existing = null;
  readError = null;
  upserts.length = 0;
});

test("no row yet: one is written with the address and name Auth0 holds", async () => {
  await ensureProfileRow(req, "auth0|a", who());
  expect(upserts).toHaveLength(1);
  expect(upserts[0]!.row).toMatchObject({ user_id: "auth0|a", email: "sam@example.com", name: "Sam Lee" });
  expect(upserts[0]!.opts).toMatchObject({ onConflict: "user_id", ignoreDuplicates: true });
});

test("a row already there is the web's and is left alone, without asking Auth0", async () => {
  existing = { user_id: "auth0|a" };
  const identify = jest.fn(who());
  await ensureProfileRow(req, "auth0|a", identify);
  expect(identify).not.toHaveBeenCalled();
  expect(upserts).toHaveLength(0);
});

test("a failed read writes nothing rather than guessing", async () => {
  readError = { message: "down" };
  await ensureProfileRow(req, "auth0|a", who());
  expect(upserts).toHaveLength(0);
});

test("Auth0 unreachable, or answering for someone else: nothing written", async () => {
  await ensureProfileRow(req, "auth0|a", async () => new Response(null, { status: 503 }));
  await ensureProfileRow(req, "auth0|a", who({ userId: "auth0|b" }));
  expect(upserts).toHaveLength(0);
});

test("never throws into the phone's call", async () => {
  await expect(
    ensureProfileRow(req, "auth0|a", async () => {
      throw new Error("boom");
    })
  ).resolves.toBeUndefined();
});
