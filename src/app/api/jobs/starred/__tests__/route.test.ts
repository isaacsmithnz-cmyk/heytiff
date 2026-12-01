/**
 * @jest-environment node
 */

/* The Schedule card's star, read with a plain request so it never waits
   behind a server action (Isaac, 1 December 2026: "fix the star button"). */

const getSession = jest.fn();
jest.mock("@/lib/auth0", () => ({ auth0: { getSession: () => getSession() } }));
const can = jest.fn();
jest.mock("@/lib/permissions-server", () => ({ can: (...a: unknown[]) => can(...a) }));
const isStarred = jest.fn();
jest.mock("@/lib/jobs/job-stars", () => ({ isStarred: (...a: unknown[]) => isStarred(...a) }));

import { GET } from "../route";

const ask = (q: string) => GET(new Request(`https://example.test/api/jobs/starred${q}`));

beforeEach(() => {
  getSession.mockReset().mockResolvedValue({ orgId: "org-1", user: { sub: "auth0|sam" } });
  can.mockReset().mockResolvedValue(true);
  isStarred.mockReset().mockResolvedValue(true);
});

it("says whether you starred the job, yours alone", async () => {
  const r = await ask("?job=%20j-1%20");
  expect(await r.json()).toEqual({ starred: true });
  expect(isStarred).toHaveBeenCalledWith({ orgId: "org-1", userId: "auth0|sam" }, "j-1");
  expect(can).toHaveBeenCalledWith("workboard");
});

it("answers false where it can't say: a read that fails, no job named, no session, or no access to jobs", async () => {
  isStarred.mockRejectedValue(new Error("down"));
  expect(await (await ask("?job=j-1")).json()).toEqual({ starred: false });
  const none = await ask("");
  expect(none.status).toBe(400);
  getSession.mockResolvedValue(null);
  expect((await ask("?job=j-1")).status).toBe(403);
  getSession.mockResolvedValue({ orgId: "org-1", user: { sub: "auth0|sam" } });
  can.mockResolvedValue(false);
  const r = await ask("?job=j-1");
  expect(r.status).toBe(403);
  expect(await r.json()).toEqual({ starred: false });
});
