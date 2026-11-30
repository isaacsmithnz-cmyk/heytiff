/** @jest-environment node */
/* ONE PAGE THAT DRAWS SEVERAL FLOORS (3615, 30 November 2026: an agent's
   picture with the ground floor, the first floor and the site side by side,
   filed as one ground floor without a look, its first floor never read;
   Isaac: "cant split floor plan, why didnt tiff do it?", then "Yes, fix
   Tiff"). A picture is looked at now, and each floor she finds on a page is
   a page of its own, cut out of the page's drawing as a picture of its own.
   The database, the storage, the headless browser and the readers are
   fakes; the pictures are real, so the cutting is. */

import sharp from "sharp";

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};
const uploads = new Map<string, Buffer>();
const removed: string[] = [];
let source: Buffer = Buffer.alloc(0);
let drawn: Buffer = Buffer.alloc(0);
let preview = "";

jest.mock("server-only", () => ({}));
jest.mock("@/lib/supabase-server", () => {
  const query = (table: string) => {
    const filters: [string, unknown][] = [];
    let update: Row | null = null;
    const rows = () => (tables[table] ?? []).filter((r) => filters.every(([c, v]) => r[c] === v));
    const q: Record<string, unknown> = {
      select: () => q,
      eq: (c: string, v: unknown) => (filters.push([c, v]), q),
      or: () => q,
      in: () => q,
      not: () => q,
      order: () => q,
      update: (r: Row) => ((update = r), q),
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => {
        const hit = rows();
        if (update) for (const r of hit) Object.assign(r, update);
        return Promise.resolve({ data: hit, error: null }).then(res, rej);
      },
    };
    return q;
  };
  return {
    supabaseAdmin: {
      from: query,
      storage: {
        from: () => ({
          /* the picture itself, and the page the browser drew of it */
          download: async (ref: string) => ({ data: new Blob([new Uint8Array(ref.endsWith("plan_1.png") ? source : uploads.get(ref) ?? drawn)]), error: null }),
          upload: async (ref: string, body: Buffer) => (uploads.set(ref, body), { error: null }),
          remove: async (refs: string[]) => (removed.push(...refs), { error: null }),
          createSignedUrl: async (ref: string) => ({ data: { signedUrl: `https://store.test/${ref}` }, error: null }),
          createSignedUrls: async () => ({ data: [], error: null }),
          createSignedUploadUrl: async () => ({ data: { token: "tok" }, error: null }),
        }),
      },
    },
  };
});
/* the headless browser draws a picture: its page small, then in full into the slot it was given */
let ticket: { full?: { n: number; ref: string }[] } = {};
const goes: string[] = [];
jest.mock("@/lib/studio/pdf-request", () => ({
  signPlanPagesTicket: (t: typeof ticket) => ((ticket = t), "signed"),
  signPlanReadTicket: () => "read-ticket",
}));
jest.mock("@/lib/studio/pdf-render", () => ({
  printBase: (o: string) => o,
  launchHeadless: async () => ({
    newPage: async () => ({
      setDefaultTimeout: () => {},
      exposeFunction: async () => {},
      on: () => {},
      setRequestInterception: async () => {},
      goto: async () => ({ ok: () => true }),
      waitForFunction: async () => {},
      evaluate: async () => {
        if (ticket.full) {
          goes.push("full");
          return { pages: { full: ticket.full.map((s) => ((uploads.set(s.ref, drawn), { n: s.n, ref: s.ref, width: 1200, height: 800 }))) }, error: null };
        }
        goes.push("previews");
        return { pages: { previews: [{ n: 1, width: 1200, height: 800, jpeg: preview }] }, error: null };
      },
    }),
    close: async () => {},
  }),
}));
jest.mock("@/lib/workboard/job-notes-query", () => ({ staffDisplayNames: async () => new Map() }));
jest.mock("../plan-draw-node", () => ({
  textsInNode: async () => [],
  vectorsInNode: async () => {
    throw new Error("a picture has no file to measure");
  },
  previewsInNode: async () => null,
  fullInNode: async () => null,
  pixelsInNode: async () => null,
}));
const readSheet = jest.fn(async (_o: string, s: { floorId: string; ref?: string }) => ({ sheetId: s.floorId, spaces: [{ name: "Living", written: "", points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }] }] }));
jest.mock("@/lib/studio/reading-server", () => ({
  READING_MODEL: "claude-opus-5-5",
  readSheet: (...a: unknown[]) => readSheet(...(a as [string, { floorId: string; ref?: string }])),
  readRoofSlices: async () => ({ at: [], shape: null, heights: null }),
  readRoof: async () => ({ said: null }),
  readSite: async () => null,
  readDimensions: async () => [],
  readSchedule: async () => ({ items: [] }),
  askWith: async () => ({}),
  pngBlock: (b: Buffer) => b,
}));
global.fetch = jest.fn(async () => new Response("{}")) as unknown as typeof fetch;

import { pictureType, readPlan } from "../plans-server";
import { cutsOf, fileNo, pageCaption, type JobPlanPage } from "../plans";

/* Tiff's look: the answer a test gives, or a failure */
let look: (() => unknown) | null = null;
const create = jest.fn(async () => {
  if (!look) throw new Error("the look failed");
  return { content: [{ type: "text", text: JSON.stringify(look()) }] };
});
const client = { beta: { messages: { create } } } as never;
const plan = () => tables.job_plans![0]!;
const floors = () => (plan().pages as JobPlanPage[]).filter((p) => p.kind === "floor");

/* the ground floor at the left, the first floor in the middle, the site at the right */
const twoFloors = (first: { left: number; right: number } = { left: 45, right: 72 }) => ({
  pages: [
    {
      page: 1,
      kind: "floor",
      level_name: "Ground floor",
      level: 0,
      building: "",
      floors: [
        { level_name: "Ground floor", level: 0, building: "", left: 4, top: 8, right: 36, bottom: 86 },
        { level_name: "First floor", level: 1, building: "", top: 8, bottom: 86, ...first },
      ],
    },
  ],
});

beforeAll(async () => {
  const picture = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: "#ffffff" } });
  source = await picture(1200, 800).png().toBuffer();
  drawn = source;
  preview = `data:image/jpeg;base64,${(await picture(600, 400).jpeg().toBuffer()).toString("base64")}`;
});

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k];
  uploads.clear();
  removed.length = 0;
  goes.length = 0;
  ticket = {};
  look = null;
  create.mockClear();
  readSheet.mockClear();
  tables.documents = [{ org_id: "org-1", id: "d-1", file_name: "Agent's plan.png", storage_ref: "org-1/d-1.png", mime_type: "image/png", size_bytes: 120_000, sm8_job_uuid: "job-3615", uploaded_at: "2026-11-30T01:57:00Z" }];
  tables.job_plans = [
    { id: "jplan_1", org_id: "org-1", job_uuid: "job-3615", document_id: "d-1", attachment_id: null, name: "Agent's plan.png", source_ref: "org/org-1/plan_1.png", source_kind: "image", kind: null, page_count: 0, pages: [], reading: null, state: "reading", said: null, added_by: null, added_at: "2026-11-30T01:57:00Z", read_at: null, claimed_at: null, progress: null },
  ];
});

it("looks at a picture, and makes each floor it draws a page of its own, cut out of it", async () => {
  look = () => twoFloors();
  const out = await readPlan("org-1", "jplan_1", "https://app.test", client);
  expect(out).toMatchObject({ ok: true, finished: { jobUuid: "job-3615" } });
  expect(create).toHaveBeenCalledTimes(1);
  /* the picture drawn once, however many floors are cut from it */
  expect(goes).toEqual(["previews", "full"]);
  expect(ticket.full?.map((s) => s.n)).toEqual([1]);

  const [ground, first] = floors();
  expect([ground!.n, ground!.name, ground!.level, ground!.of]).toEqual([1, "Ground floor", 0, undefined]);
  expect([first!.n, first!.name, first!.level, first!.of]).toEqual([2, "First floor", 1, 1]);
  expect(plan().page_count).toBe(1);

  /* each its own picture, the size of its part of the page, two parts of a hundred round her box */
  expect(ground!.ref).not.toBe(first!.ref);
  expect([ground!.width, ground!.height]).toEqual([Math.round(0.36 * 1200), Math.round(0.82 * 800)]);
  const cutOut = await sharp(uploads.get(first!.ref!)!).metadata();
  expect([cutOut.width, cutOut.height]).toEqual([first!.width, first!.height]);
  expect(first!.trim).toBeUndefined();
  /* the page drawn only to cut them from isn't kept */
  expect(removed).toEqual(ticket.full!.map((s) => s.ref));
  /* their thumbnails cut the same way */
  const thumb = await sharp(uploads.get(first!.preview!)!).metadata();
  expect(thumb.width).toBeLessThan(600);

  /* and each read as a floor of its own */
  expect(readSheet.mock.calls.map((c) => [c[1].floorId, c[1].ref])).toEqual([
    ["p1", ground!.ref],
    ["p2", first!.ref],
  ]);
});

it("shows her a picture that is a PNG as a PNG, which a look named a JPEG is refused", async () => {
  look = () => twoFloors();
  const was = preview;
  preview = `data:image/jpeg;base64,${source.toString("base64")}`;
  await readPlan("org-1", "jplan_1", "https://app.test", client).finally(() => (preview = was));
  const sent = (create.mock.calls[0] as unknown as [{ messages: { content: { type: string; source?: { media_type: string } }[] }[] }])[0];
  expect(sent.messages[0]!.content.find((b) => b.type === "image")!.source!.media_type).toBe("image/png");
  expect(floors()).toHaveLength(2);
  expect(pictureType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString("base64"))).toBe("image/jpeg");
});

it("parts two floors whose boxes nearly meet halfway between them", async () => {
  look = () => twoFloors({ left: 38, right: 72 });
  await readPlan("org-1", "jplan_1", "https://app.test", client);
  const [ground, first] = floors();
  expect(ground!.cut!.x + ground!.cut!.w).toBeCloseTo(0.37, 5);
  expect(first!.cut!.x).toBeCloseTo(0.37, 5);
});

it("reads a picture whole, as the ground floor, when her look fails", async () => {
  const out = await readPlan("org-1", "jplan_1", "https://app.test", client);
  expect(out).toMatchObject({ ok: true });
  expect(floors().map((p) => [p.n, p.name, p.level, p.cut])).toEqual([[1, "Ground floor", 0, undefined]]);
  expect(removed).toEqual([]);
});

it("reads a picture whole, by the name she gives it, when she sees one floor, or boxes that overlap", async () => {
  look = () => ({ pages: [{ page: 1, kind: "floor", level_name: "First floor", level: 1, building: "", floors: [] }] });
  await readPlan("org-1", "jplan_1", "https://app.test", client);
  expect(floors().map((p) => [p.n, p.name, p.level, p.cut])).toEqual([[1, "First floor", 1, undefined]]);

  beforeEachAgain();
  look = () => twoFloors({ left: 30, right: 72 });
  await readPlan("org-1", "jplan_1", "https://app.test", client);
  expect(floors().map((p) => [p.n, p.name, p.cut])).toEqual([[1, "Ground floor", undefined]]);
});

it("reads a picture she says is no floor plan as the ground floor, as a sketch always was", async () => {
  look = () => ({ pages: [{ page: 1, kind: "other", level_name: "", level: 0, building: "", floors: [] }] });
  await readPlan("org-1", "jplan_1", "https://app.test", client);
  expect(floors().map((p) => [p.n, p.name, p.level])).toEqual([[1, "Ground floor", 0]]);
});

function beforeEachAgain() {
  const row = plan();
  Object.assign(row, { pages: [], page_count: 0, reading: null, state: "reading", read_at: null, claimed_at: null, progress: null });
  ticket = {};
  removed.length = 0;
}

describe("where each floor is cut", () => {
  const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
  it("pads each box and keeps it to the page", () => {
    expect(cutsOf([box(0, 0.1, 0.4, 0.9), box(0.6, 0.1, 1, 0.9)])).toEqual([
      { x: 0, y: expect.closeTo(0.08, 5), w: expect.closeTo(0.42, 5), h: expect.closeTo(0.84, 5) },
      { x: expect.closeTo(0.58, 5), y: expect.closeTo(0.08, 5), w: expect.closeTo(0.42, 5), h: expect.closeTo(0.84, 5) },
    ]);
  });
  it("parts floors drawn one over the other halfway between them", () => {
    const [up, down] = cutsOf([box(0.1, 0.05, 0.9, 0.45), box(0.1, 0.47, 0.9, 0.95)])!;
    expect(up!.y + up!.h).toBeCloseTo(0.46, 5);
    expect(down!.y).toBeCloseTo(0.46, 5);
  });
  it("parts two boxes she drew a hair wide, so they touch, in the middle of where they meet", () => {
    /* 3615's third look: the ground floor and its garage to 50%, the first floor from 49% */
    const [ground, first] = cutsOf([box(0.05, 0.1, 0.5, 0.86), box(0.49, 0.1, 0.76, 0.86)])!;
    expect(ground!.x + ground!.w).toBeCloseTo(0.495, 5);
    expect(first!.x).toBeCloseTo(0.495, 5);
  });
  it("cuts nothing from one box, a sliver, or boxes she drew over each other", () => {
    expect(cutsOf([box(0.1, 0.1, 0.5, 0.9)])).toBeNull();
    expect(cutsOf([box(0.1, 0.1, 0.5, 0.9), box(0.6, 0.1, 0.62, 0.9)])).toBeNull();
    expect(cutsOf([box(0.1, 0.1, 0.5, 0.9), box(0.4, 0.1, 0.9, 0.9)])).toBeNull();
  });
  it("says a floor cut from a page by that page's number", () => {
    const p = { n: 4, of: 1, kind: "floor", name: "First floor", level: 1, ref: null, preview: null, width: 1, height: 1, mmPerPx: null, scale: null } as const;
    expect(fileNo(p)).toBe(1);
    expect(pageCaption(p)).toBe("First floor, page 1");
  });
});
