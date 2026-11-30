/**
 * @jest-environment node
 */

/* A job's shop drawings from the phone: only for a member with the board, only
   inside their own workspace, on the job a claim belongs to; a stale save hands
   back what is stored. The token check is the real one; the store records what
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
const D = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
const drawing = (v = 1) => ({ id: D, jobUuid: "job-3342", pieces: [], note: "", sketchUrl: null, sharedAt: null, sharedState: null, version: v, updatedAt: "2026-11-30T01:00:00Z" });
jest.mock("@/lib/shop-drawing/store", () => ({
  listAllDrawings: async (orgId: string, q: string) => {
    asked.push(`all ${orgId} ${q || "-"}`);
    return [{ id: D, pieceCount: 2, toCheck: 1, sharedAt: null, changedSinceShared: false, updatedAt: "x", jobUuid: "job-3342", jobNumber: "3342", client: "Cole Building Group", street: "Harbour Rd, Manly", first: null }];
  },
  listDrawings: async (orgId: string, job: string) => {
    asked.push(`list ${orgId} ${job}`);
    return [{ id: D, pieceCount: 2, toCheck: 4, sharedAt: null, changedSinceShared: false, updatedAt: "x" }];
  },
  createDrawing: async (who: { orgId: string; userId: string }, job: string, id: string, sketch: string | null) => {
    asked.push(`create ${who.orgId} ${who.userId} ${job} ${id} ${sketch ?? "-"}`);
    return { ok: true, value: drawing() };
  },
  readDrawing: async (orgId: string, job: string, id: string) => {
    asked.push(`read ${orgId} ${job} ${id}`);
    return id === D ? drawing() : null;
  },
  saveDrawing: async (orgId: string, job: string, id: string, input: { version: unknown }) => {
    asked.push(`save ${orgId} ${job} ${id} v${String(input.version)}`);
    if (input.version !== 1) return { ok: false, status: 409, error: "Someone else saved this first.", drawing: drawing(2) };
    return { ok: true, value: drawing(2) };
  },
  markShared: async (orgId: string, job: string, id: string) => {
    asked.push(`shared ${orgId} ${job} ${id}`);
    return { ok: true, value: { ...drawing(), sharedAt: "2026-11-30T02:00:00Z" } };
  },
  fillFromSketch: async (orgId: string, job: string, id: string, _fetch: unknown, readIt: (b: Buffer) => Promise<unknown>) => {
    asked.push(`fill ${orgId} ${job} ${id}`);
    if (id !== D) return { ok: false, status: 422, error: "Tiff couldn't read the sketch. Too blurred to read the numbers." };
    await readIt(Buffer.from("photo"));
    return { ok: true, value: { drawing: drawing(2), said: "2 pieces read off the sketch." } };
  },
  deleteDrawing: async (orgId: string, job: string, id: string) => {
    asked.push(`delete ${orgId} ${job} ${id}`);
    return id === D;
  },
}));

jest.mock("@/lib/shop-drawing/read-server", () => ({
  fetchSketch: async () => null,
  readSketch: async () => {
    asked.push("tiff reads");
    return { ok: true, pieces: [], note: "", skipped: [] };
  },
}));

import { GET as list, POST as create } from "../jobs/[id]/shop-drawings/route";
import { GET as listAll } from "../shop-drawings/route";
import { POST as readSketchRoute } from "../jobs/[id]/shop-drawings/[drawing]/read/route";
import { GET as read, PATCH as save, DELETE as remove } from "../jobs/[id]/shop-drawings/[drawing]/route";
import { POST as shared } from "../jobs/[id]/shop-drawings/[drawing]/shared/route";
import { MOBILE_AUDIENCE } from "@/lib/mobile/token";

const DOMAIN = "tenant.example.auth0.com";
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const mint = (sub: string) => {
  const h = b64({ alg: "RS256", kid: "k1" });
  const p = b64({ iss: `https://${DOMAIN}/`, aud: MOBILE_AUDIENCE, sub, exp: Math.floor(Date.now() / 1000) + 3600 });
  return `${h}.${p}.${sign("RSA-SHA256", Buffer.from(`${h}.${p}`), privateKey).toString("base64url")}`;
};
const req = (method: string, path: string, body?: unknown, sub?: string, org?: string) =>
  new Request(`https://go.hey-tiff.com/api/mobile/jobs/${path}`, {
    method,
    headers: { "content-type": "application/json", ...(sub ? { authorization: `Bearer ${mint(sub)}` } : {}), ...(org ? { "x-heytiff-org": org } : {}) },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
const jp = (id: string) => ({ params: Promise.resolve({ id }) });
const dp = (id: string, d: string) => ({ params: Promise.resolve({ id, drawing: d }) });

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

describe("refused before anything is read or written", () => {
  test("without a token", async () => {
    expect((await list(req("GET", "job-3342/shop-drawings"), jp("job-3342"))).status).toBe(401);
    expect((await save(req("PATCH", `job-3342/shop-drawings/${D}`, { pieces: [] }), dp("job-3342", D))).status).toBe(401);
    expect(asked).toEqual([]);
  });
  test("in another business's workspace", async () => {
    expect((await list(req("GET", "x/shop-drawings", undefined, "auth0|lyle", "org-other"), jp("x"))).status).toBe(403);
    expect(asked).toEqual([]);
  });
  test("without the board", async () => {
    members[0]!.permissions = { workboard: false };
    expect((await create(req("POST", "job-3342/shop-drawings", { id: D }, "auth0|lyle"), jp("job-3342"))).status).toBe(403);
    expect(asked).toEqual([]);
  });
  test("a new drawing with no id, or a sketch that isn't an id", async () => {
    expect((await create(req("POST", "job-3342/shop-drawings", {}, "auth0|lyle"), jp("job-3342"))).status).toBe(400);
    expect((await create(req("POST", "job-3342/shop-drawings", { id: D, sketchDocumentId: 7 }, "auth0|lyle"), jp("job-3342"))).status).toBe(400);
    expect((await create(req("POST", "job-3342/shop-drawings", "not json", "auth0|lyle"), jp("job-3342"))).status).toBe(400);
    expect(asked).toEqual([]);
  });
});

test("lists and makes them on the job a claim belongs to, by the member", async () => {
  const l = await list(req("GET", "claim-7/shop-drawings", undefined, "auth0|lyle"), jp("claim-7"));
  expect(l.status).toBe(200);
  expect((await l.json()).drawings[0]).toMatchObject({ pieceCount: 2, toCheck: 4 });
  const c = await create(req("POST", "claim-7/shop-drawings", { id: D, sketchDocumentId: null }, "auth0|lyle"), jp("claim-7"));
  expect(c.status).toBe(200);
  expect(asked).toEqual(["resolve org-diamond claim-7", "list org-diamond job-3342", "resolve org-diamond claim-7", `create org-diamond auth0|lyle job-3342 ${D} -`]);
});

test("reads one, and says when it isn't there", async () => {
  expect((await read(req("GET", `job-3342/shop-drawings/${D}`, undefined, "auth0|lyle"), dp("job-3342", D))).status).toBe(200);
  expect((await read(req("GET", "job-3342/shop-drawings/nope", undefined, "auth0|lyle"), dp("job-3342", "nope"))).status).toBe(404);
});

test("a save at the stored version lands; a stale one is 409 with what is stored", async () => {
  const okRes = await save(req("PATCH", `job-3342/shop-drawings/${D}`, { pieces: [], note: "", version: 1 }, "auth0|lyle"), dp("job-3342", D));
  expect(okRes.status).toBe(200);
  expect((await okRes.json()).drawing.version).toBe(2);
  const stale = await save(req("PATCH", `job-3342/shop-drawings/${D}`, { pieces: [], note: "", version: 1 + 5 }, "auth0|lyle"), dp("job-3342", D));
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ error: "Someone else saved this first.", drawing: { version: 2 } });
});

test("shared, and taken off", async () => {
  const s = await shared(req("POST", `job-3342/shop-drawings/${D}/shared`, undefined, "auth0|lyle"), dp("job-3342", D));
  expect((await s.json()).drawing.sharedAt).toBe("2026-11-30T02:00:00Z");
  expect((await remove(req("DELETE", `job-3342/shop-drawings/${D}`, undefined, "auth0|lyle"), dp("job-3342", D))).status).toBe(200);
  expect((await remove(req("DELETE", "job-3342/shop-drawings/other", undefined, "auth0|lyle"), dp("job-3342", "other"))).status).toBe(404);
});

test("the sketch read once, on the job a claim belongs to, by a member with the board; her words when she can't", async () => {
  expect((await readSketchRoute(req("POST", `job-3342/shop-drawings/${D}/read`), dp("job-3342", D))).status).toBe(401);
  members[0]!.permissions = { workboard: false };
  expect((await readSketchRoute(req("POST", `job-3342/shop-drawings/${D}/read`, undefined, "auth0|lyle"), dp("job-3342", D))).status).toBe(403);
  expect(asked).toEqual([]);
  members[0]!.permissions = {};
  const r = await readSketchRoute(req("POST", `claim-7/shop-drawings/${D}/read`, undefined, "auth0|lyle"), dp("claim-7", D));
  expect(r.status).toBe(200);
  expect(await r.json()).toMatchObject({ said: "2 pieces read off the sketch.", drawing: { version: 2 } });
  expect(asked).toEqual(["resolve org-diamond claim-7", `fill org-diamond job-3342 ${D}`, "tiff reads"]);
  const no = await readSketchRoute(req("POST", "job-3342/shop-drawings/blur/read", undefined, "auth0|lyle"), dp("job-3342", "blur"));
  expect(no.status).toBe(422);
  expect((await no.json()).error).toMatch(/Too blurred/);
});

test("every job's drawing, for More: only for a member with the board, in their workspace, narrowed by what's searched", async () => {
  const at = (q = "", sub?: string, org?: string) =>
    new Request(`https://go.hey-tiff.com/api/mobile/shop-drawings${q ? `?q=${encodeURIComponent(q)}` : ""}`, { headers: { ...(sub ? { authorization: `Bearer ${mint(sub)}` } : {}), ...(org ? { "x-heytiff-org": org } : {}) } });
  expect((await listAll(at())).status).toBe(401);
  expect((await listAll(at("", "auth0|lyle", "org-other"))).status).toBe(403);
  members[0]!.permissions = { workboard: false };
  expect((await listAll(at("", "auth0|lyle"))).status).toBe(403);
  expect(asked).toEqual([]);
  members[0]!.permissions = {};
  const r = await listAll(at("marsh", "auth0|lyle"));
  expect(r.status).toBe(200);
  expect((await r.json()).drawings[0]).toMatchObject({ jobNumber: "3342", street: "Harbour Rd, Manly", toCheck: 1 });
  expect(asked).toEqual(["all org-diamond marsh"]);
});
