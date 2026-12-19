/**
 * @jest-environment node
 */

/* Writing a note on a job from the phone: only for a member who may write
   on the board, only inside their own workspace (a claim writes on its job),
   and the words, the job and the pen's id handed to the one write the job
   sheet's pen uses. The token check is the real one; the write records what
   it was asked. */

import { generateKeyPairSync, sign } from "node:crypto";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
jest.mock("@/lib/mobile/token", () => ({
  ...jest.requireActual("@/lib/mobile/token"),
  tenantKeys: () => async (kid: string) => (kid === "k1" ? publicKey : null),
}));

type Row = { user_id: string; org_id: string; role: string | null; permissions: unknown };
let members: Row[] = [];
jest.mock("@/lib/supabase-server", () => ({
  supabaseAdmin: {
    from: () => {
      const f: Record<string, unknown> = {};
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => ((f[c] = v), q),
        order: () => q,
        then: (res: (v: unknown) => unknown) => res({ data: members.filter((m) => m.user_id === f.user_id), error: null }),
      };
      return q;
    },
  },
}));

const asked: string[] = [];
jest.mock("@/lib/workboard/all-jobs-query", () => ({
  resolveJobCard: async (orgId: string, id: string) => {
    asked.push(`resolve ${orgId} ${id}`);
    return { parentRemoteId: id === "claim-7" ? "job-3342" : id, focusRemoteId: null };
  },
}));
jest.mock("@/lib/workboard/job-note-write", () => ({
  writeJobNote: async (input: { orgId: string; userId: string; jobUuid: string; body: string; composeId?: string }) => {
    asked.push(`write ${input.orgId} ${input.userId} ${input.jobUuid} "${input.body}" ${input.composeId ?? "-"}`);
    if (input.jobUuid === "not-here") throw new Error("That job isn't on this workspace's board");
    return { id: input.composeId ?? "n1", text: input.body.trim(), at: "2026-10-26 09:12:00", author: "Lyle Irving" };
  },
}));

/* Save's send on to ServiceM8 runs after the answer; the shared gate's own suite has the gates */
const scheduled: (() => unknown)[] = [];
jest.mock("next/server", () => ({ ...jest.requireActual("next/server"), after: (fn: () => unknown) => void scheduled.push(fn) }));
jest.mock("@/lib/integrations/sm8-press", () => ({ sm8PressFromMobile: async () => null }));
let inAlready: "same" | "replaced" | "none" = "none";
jest.mock("@/lib/mobile/wrapup-replace", () => ({
  replaceWrapupNote: async (_ctx: unknown, jobUuid: string, body: string, on: string) => {
    asked.push(`replace ${jobUuid} "${body}" ${on}`);
    return inAlready;
  },
}));
jest.mock("@/lib/integrations/sm8-note-send-on", () => ({
  sendNoteOnToSm8: async (_press: unknown, orgId: string, noteId: string, jobUuid: string) => {
    asked.push(`send on ${orgId} ${noteId} ${jobUuid}`);
  },
}));

/* Tiff's line under the note (lib/mobile/tiff-line has its own plan's suite): read after the answer */
jest.mock("@/lib/mobile/tiff-line", () => ({
  keepTiffLine: async (orgId: string, noteId: string, text: string) => {
    asked.push(`tiff line ${orgId} ${noteId} "${text}"`);
  },
}));

/* an ask on the note (lib/workboard/note-asks has its own suite): what the route hands it */
let askAnswer: { ok: true } | { ok: false; error: string } = { ok: true };
jest.mock("@/lib/fleet/query", () => ({ staffProfileIdFor: async (_org: string, user: string) => (user === "auth0|lyle" ? "s-lyle" : null) }));
jest.mock("@/lib/workboard/note-asks", () => ({
  askOnNote: async (a: { orgId: string; noteId: string; jobUuid: string; asker: string; to: string; words: string }) => {
    asked.push(`ask ${a.orgId} ${a.noteId} ${a.jobUuid} ${a.asker} -> ${a.to} "${a.words}"`);
    return askAnswer;
  },
  answerOnNote: async (a: { orgId: string; askNoteId: string; answerNoteId: string; jobUuid: string; by: string; words: string }) => {
    asked.push(`answer ${a.askNoteId} with ${a.answerNoteId} on ${a.jobUuid} by ${a.by} "${a.words}"`);
    return true;
  },
}));

import { POST } from "../jobs/[id]/notes/route";
import { MOBILE_AUDIENCE } from "@/lib/mobile/token";

const DOMAIN = "tenant.example.auth0.com";
const PEN = "8f2b6c1e-3d4a-4b5c-9e7f-0a1b2c3d4e5f";
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const mint = (sub: string) => {
  const h = b64({ alg: "RS256", kid: "k1" });
  const p = b64({ iss: `https://${DOMAIN}/`, aud: MOBILE_AUDIENCE, sub, exp: Math.floor(Date.now() / 1000) + 3600 });
  return `${h}.${p}.${sign("RSA-SHA256", Buffer.from(`${h}.${p}`), privateKey).toString("base64url")}`;
};
const post = (job: string, body: unknown, sub?: string, org?: string) =>
  POST(
    new Request(`https://go.hey-tiff.com/api/mobile/jobs/${job}/notes`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(sub ? { authorization: `Bearer ${mint(sub)}` } : {}), ...(org ? { "x-heytiff-org": org } : {}) },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: job }) },
  );

const env = process.env;
beforeEach(() => {
  process.env = { ...env, AUTH0_DOMAIN: DOMAIN };
  asked.length = 0;
  members = [
    { user_id: "auth0|lyle", org_id: "org-diamond", role: "staff", permissions: {} },
    { user_id: "auth0|otto", org_id: "org-other", role: "owner", permissions: {} },
  ];
});
afterAll(() => {
  process.env = env;
});

describe("refused before anything is written", () => {
  test("without a token", async () => {
    expect((await post("job-3342", { body: "Pipe run is 14 m" })).status).toBe(401);
    expect(asked).toEqual([]);
  });

  test("on another business's job, named by its workspace", async () => {
    expect((await post("otto-job", { body: "hello" }, "auth0|lyle", "org-other")).status).toBe(403);
    expect(asked).toEqual([]);
  });

  test("without the board", async () => {
    members[0]!.permissions = { workboard: false };
    expect((await post("job-3342", { body: "Pipe run is 14 m" }, "auth0|lyle")).status).toBe(403);
    expect(asked).toEqual([]);
  });

  test("with nothing to say, or a body that isn't JSON words", async () => {
    expect((await post("job-3342", { body: "   " }, "auth0|lyle")).status).toBe(400);
    expect((await post("job-3342", "not json", "auth0|lyle")).status).toBe(400);
    expect((await post("job-3342", { body: 42 }, "auth0|lyle")).status).toBe(400);
    expect((await post("job-3342", { body: "hi", id: 7 }, "auth0|lyle")).status).toBe(400);
    expect(asked).toEqual([]);
  });
});

test("a note is written by the member, in their workspace, on the job a claim belongs to, under the pen's id", async () => {
  const res = await post("claim-7", { body: "Pipe run is 14 m", id: PEN }, "auth0|lyle");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ id: PEN, text: "Pipe run is 14 m", at: "2026-10-26 09:12:00", author: "Lyle Irving" });
  expect(asked).toEqual(["resolve org-diamond claim-7", `write org-diamond auth0|lyle job-3342 "Pipe run is 14 m" ${PEN}`]);
});

test("a job the workspace's mirror doesn't hold is refused with the write's own sentence", async () => {
  const res = await post("not-here", { body: "hello" }, "auth0|lyle");
  expect(res.status).toBe(400);
  expect((await res.json()).error).toBe("That job isn't on this workspace's board");
});

/* Save in the phone's box (Isaac, 6 November 2026: "Save creates a raw
   note"): the words as written, then on to ServiceM8 behind the gate Tiff's
   filing has. Only when asked, so the day's wrap-up keeps its own send. */
test("Save's note goes on to ServiceM8 when the box asks, and only then", async () => {
  scheduled.length = 0;
  expect((await post("claim-7", { body: "Rough-in done upstairs", id: PEN, sendOn: true }, "auth0|lyle")).status).toBe(200);
  /* answered before the send: Saved never waits on ServiceM8 */
  expect(asked).toEqual(["resolve org-diamond claim-7", `write org-diamond auth0|lyle job-3342 "Rough-in done upstairs" ${PEN}`]);
  await Promise.all(scheduled.map((fn) => fn()));
  expect(asked).toContain(`send on org-diamond ${PEN} job-3342`);
  asked.length = 0;
  scheduled.length = 0;
  expect((await post("claim-7", { body: "Rough-in done upstairs", id: PEN }, "auth0|lyle")).status).toBe(200);
  await Promise.all(scheduled.map((fn) => fn()));
  expect(asked.some((a) => a.startsWith("send on"))).toBe(false);
});

/* The notes and wrap-up mock, board S1 (Isaac, 19 December 2026: "just the symbol and her summary in bold"): once
   Saved has gone back, Tiff reads the note alone for her line under it; not a wrap-up's note. */
describe("Tiff's line under the note", () => {
  test("is read after the answer, from the note as saved", async () => {
    scheduled.length = 0;
    const res = await post("claim-7", { body: "Back Thursday to run the new duct.", id: PEN, sendOn: true }, "auth0|lyle");
    expect(res.status).toBe(200);
    expect(asked.some((a) => a.startsWith("tiff line"))).toBe(false);
    await Promise.all(scheduled.map((fn) => fn()));
    expect(asked).toContain(`tiff line org-diamond ${PEN} "Back Thursday to run the new duct."`);
  });

  test("a wrap-up's note gone back to gets none", async () => {
    scheduled.length = 0;
    inAlready = "replaced";
    await post("job-3342", { body: "Sam, 8:45 to 2:45\n\nUnit commissioned.", id: PEN, replaces: { on: "2026-11-10" } }, "auth0|lyle");
    inAlready = "none";
    await Promise.all(scheduled.map((fn) => fn()));
    expect(asked.some((a) => a.startsWith("tiff line"))).toBe(false);
  });
});

/* Isaac, 11 November 2026: "I accidentally tapped something ... and I couldn't go back to it to edit it" */
describe("a wrap-up note gone back to and changed", () => {
  afterEach(() => {
    inAlready = "none";
  });

  test("the one in is taken back before the changed words are written", async () => {
    inAlready = "replaced";
    const res = await post("job-3342", { body: "Lyle, 8:45 to 2:45\n\nUnit commissioned.", id: PEN, replaces: { on: "2026-11-10" } }, "auth0|lyle");
    expect(res.status).toBe(200);
    expect(asked).toEqual([
      "resolve org-diamond job-3342",
      'replace job-3342 "Lyle, 8:45 to 2:45\n\nUnit commissioned." 2026-11-10',
      `write org-diamond auth0|lyle job-3342 "Lyle, 8:45 to 2:45\n\nUnit commissioned." ${PEN}`,
    ]);
  });

  test("the same words again write nothing", async () => {
    inAlready = "same";
    const res = await post("job-3342", { body: "Lyle, 8:45 to 2:45\n\nUnit commissioned.", id: PEN, replaces: { on: "2026-11-10" } }, "auth0|lyle");
    expect(await res.json()).toEqual({ same: true });
    expect(asked.some((a) => a.startsWith("write"))).toBe(false);
  });

  test("a plain note asks nothing of it", async () => {
    await post("job-3342", { body: "Pipe run is 14 m", id: PEN }, "auth0|lyle");
    expect(asked.some((a) => a.startsWith("replace"))).toBe(false);
  });
});

/* The notes and wrap-up mock, boards S12 and S13: an ask is a note with a person. */
describe("a note that asks someone", () => {
  afterEach(() => {
    askAnswer = { ok: true };
  });

  test("is written and sent on as any note, then put on their list, from you, on the job", async () => {
    scheduled.length = 0;
    const res = await post("claim-7", { body: "Can you quote the second unit?", id: PEN, sendOn: true, askTo: "s-jordan" }, "auth0|lyle");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: PEN, text: "Can you quote the second unit?", at: "2026-10-26 09:12:00", author: "Lyle Irving" });
    expect(asked).toEqual([
      "resolve org-diamond claim-7",
      `write org-diamond auth0|lyle job-3342 "Can you quote the second unit?" ${PEN}`,
      `ask org-diamond ${PEN} job-3342 s-lyle -> s-jordan "Can you quote the second unit?"`,
    ]);
    await Promise.all(scheduled.map((fn) => fn()));
    expect(asked).toContain(`send on org-diamond ${PEN} job-3342`);
  });

  test("still saves the note when the ask can't be made, and says why", async () => {
    askAnswer = { ok: false, error: "Asking isn't on yet. The note is saved." };
    const res = await post("job-3342", { body: "Can you quote it?", id: PEN, askTo: "s-jordan" }, "auth0|lyle");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: PEN, askError: "Asking isn't on yet. The note is saved." });
  });

  test("answered: the words are a note, and they answer the ask", async () => {
    const res = await post("job-3342", { body: "Quote's going out tonight.", id: PEN, sendOn: true, answers: "n-ask" }, "auth0|lyle");
    expect(res.status).toBe(200);
    expect(asked.at(-1)).toBe(`answer n-ask with ${PEN} on job-3342 by s-lyle "Quote's going out tonight."`);
  });

  test("a plain note asks no one and answers nothing", async () => {
    await post("job-3342", { body: "Pipe run is 14 m", id: PEN }, "auth0|lyle");
    expect(asked.some((a) => a.startsWith("ask ") || a.startsWith("answer "))).toBe(false);
  });
});
