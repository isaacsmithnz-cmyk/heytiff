/**
 * @jest-environment node
 */

/* The wrap-up read and sent (boards S7 to S11, 18 December 2026). Sam on
   Wednesday 16 December: 3612 Harbour Dental checked in to in HeyTiff, 3620
   Pemberton only in ServiceM8. Every job he was on is a card; his notes as he
   wrote them, HeyTiff's and ServiceM8's; Tiff's read made once and kept; the
   send done once however often it's sent. */

jest.mock("server-only", () => ({}));

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};
const writes: { table: string; op: string; row: Row }[] = [];
jest.mock("@/lib/supabase-server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const tests: ((r: Row) => boolean)[] = [];
      const q: Record<string, unknown> = {};
      let op: { kind: string; row?: Row; conflict?: string } = { kind: "select" };
      const keep = (t: (r: Row) => boolean) => (tests.push(t), q);
      const rows = () => (tables[table] ??= []);
      const run = () => {
        if (op.kind === "insert") {
          rows().push({ ...op.row });
          writes.push({ table, op: "insert", row: op.row! });
          return { data: [op.row], error: null };
        }
        if (op.kind === "upsert") {
          const keys = op.conflict!.split(",");
          const had = rows().find((r) => keys.every((k) => r[k] === op.row![k]));
          if (had) Object.assign(had, op.row);
          else rows().push({ ...op.row });
          writes.push({ table, op: "upsert", row: op.row! });
          return { data: [op.row], error: null };
        }
        const hit = rows().filter((r) => tests.every((t) => t(r)));
        if (op.kind === "update") {
          for (const r of hit) Object.assign(r, op.row);
          writes.push({ table, op: "update", row: op.row! });
        }
        return { data: hit, error: null };
      };
      q.select = () => q;
      q.order = () => q;
      q.limit = () => q;
      q.eq = (c: string, v: unknown) => keep((r) => r[c] === v);
      q.in = (c: string, vs: unknown[]) => keep((r) => vs.includes(r[c]));
      q.gte = (c: string, v: string) => keep((r) => String(r[c]) >= v);
      q.lte = (c: string, v: string) => keep((r) => String(r[c]) <= v);
      q.is = (c: string, v: unknown) => keep((r) => (r[c] ?? null) === v);
      q.insert = (row: Row) => ((op = { kind: "insert", row }), q);
      q.update = (row: Row) => ((op = { kind: "update", row }), q);
      q.upsert = (row: Row, o: { onConflict: string }) => ((op = { kind: "upsert", row, conflict: o.onConflict }), q);
      q.maybeSingle = async () => ({ data: run().data[0] ?? null, error: null });
      q.then = (res: (v: unknown) => unknown) => Promise.resolve(run()).then(res);
      return q;
    },
  },
}));
jest.mock("@/lib/integrations/sm8-booking-zone", () => ({ bookingZone: async () => ({ zone: "Australia/Sydney" }) }));
jest.mock("@/lib/integrations/sm8-writes", () => ({}));
jest.mock("@/lib/integrations/sm8-press", () => ({}));
jest.mock("@/app/actions/sm8-booking-queue", () => ({}));
jest.mock("@/lib/integrations/sm8-drain", () => ({}));
jest.mock("@/lib/integrations/sm8-kinds", () => ({ sm8NotesAllowed: () => false }));
jest.mock("@/lib/integrations/sm8-echo", () => ({ sm8Ours: async () => new Set(), withoutOurs: (r: unknown[]) => r }));
jest.mock("@/lib/fleet/query", () => ({ staffProfileIdFor: async () => "card-sam" }));
jest.mock("@/lib/studio/job-link", () => ({ streetLine: (a: string | null) => (a ?? "").split("\n")[0] }));
const writeJobNote = jest.fn(async (n: { body: string; composeId: string }) => ({ id: n.composeId, text: n.body, at: "x", author: "Sam" }));
jest.mock("@/lib/workboard/job-note-write", () => ({ writeJobNote: (n: { body: string; composeId: string }) => writeJobNote(n) }));
const putUsed = jest.fn(async (..._a: unknown[]) => 1);
jest.mock("@/lib/mobile/used", () => ({
  readUsed: async () => ({ day: "2026-12-16", lines: [], quoted: [{ key: "acme|K4", supplierKey: "acme", code: "K4", name: "Linear 4-zone kit", qty: 1, unit: null, options: [] }] }),
  putUsedFromWrapup: (...a: unknown[]) => (putUsed as unknown as (...a: unknown[]) => Promise<number>)(...a),
}));
const ops = jest.fn(async (..._a: unknown[]) => [] as unknown[]);
jest.mock("@/lib/mobile/wrapups-store", () => ({ applyWrapOps: (...a: unknown[]) => (ops as unknown as (...a: unknown[]) => Promise<unknown>)(...a) }));
const hear = jest.fn();
jest.mock("@/lib/mobile/heard", () => ({ ...jest.requireActual("@/lib/mobile/heard"), hear: (...a: unknown[]) => hear(...a) }));
const A = "a1a1a1a1-0000-4000-8000-000000003612";
const B = "b2b2b2b2-0000-4000-8000-000000003620";
jest.mock("@/lib/mobile/day", () => ({
  readDay: async () => ({
    day: { id: "d1", workDate: "2026-12-16", onAt: "2026-12-15T20:00:00.000Z", offAt: "2026-12-16T05:30:00.000Z" },
    summary: { from: "", until: "", minutes: 570, jobs: [{ jobUuid: A, number: "3612", where: "12 Example St", from: "2026-12-15T20:52:00.000Z", until: "2026-12-16T04:00:00.000Z", minutes: 428, how: "phone" }] },
  }),
}));

import { readWrapDay, sendWrapDay } from "@/lib/mobile/wrapup-day";

const ctx = { userId: "auth0|sam", orgId: "org-1", role: null, caps: new Set(["workboard"]), orgIds: ["org-1"] } as never;

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k];
  writes.length = 0;
  hear.mockReset();
  writeJobNote.mockClear();
  ops.mockClear();
  putUsed.mockClear();
  tables.staff_profiles = [{ org_id: "org-1", user_id: "auth0|sam", id: "card-sam", first_name: "Sam" }];
  tables.integration_links = [{ org_id: "org-1", provider: "servicem8", kind: "staff", staff_profile_id: "card-sam", remote_id: "sm8-sam" }];
  tables.sm8_job_activities = [
    { org_id: "org-1", staff_uuid: "sm8-sam", active: 1, activity_was_scheduled: 0, job_uuid: B, start_date: "2026-12-16 11:10:00", end_date: "2026-12-16 13:40:00" },
    /* HeyTiff's own time, sent on to ServiceM8: the job is HeyTiff's already */
    { org_id: "org-1", staff_uuid: "sm8-sam", active: 1, activity_was_scheduled: 0, job_uuid: A, start_date: "2026-12-16 07:52:00", end_date: "2026-12-16 15:00:00" },
    /* a booking isn't a check-in */
    { org_id: "org-1", staff_uuid: "sm8-sam", active: 1, activity_was_scheduled: 1, job_uuid: "c3", start_date: "2026-12-16 16:00:00", end_date: "2026-12-16 17:00:00" },
  ];
  tables.sm8_jobs = [
    { org_id: "org-1", uuid: A, generated_job_id: "3612", job_address: "12 Example St", geo_city: "Sampleton", status: "Work Order", company_uuid: "co1", category_uuid: null },
    { org_id: "org-1", uuid: B, generated_job_id: "3620", job_address: "8 Sample Rd", geo_city: "Sampleton", status: "Work Order", company_uuid: "co2", category_uuid: null },
  ];
  tables.sm8_companies = [
    { org_id: "org-1", uuid: "co1", name: "Harbour Dental" },
    { org_id: "org-1", uuid: "co2", name: "Pemberton" },
  ];
  tables.workboard_notes = [
    { org_id: "org-1", author_id: "card-sam", target_kind: "job", target_id: A, transcript: "Back Thursday to run the new duct.", created_at: "2026-12-15T23:42:00.000Z", removed_at: null },
    /* an old wrap-up's line is never read as something said */
    { org_id: "org-1", author_id: "card-sam", target_kind: "job", target_id: A, transcript: "Sam, 7:52 to 3:00 · 6 photos", created_at: "2026-12-16T05:00:00.000Z", removed_at: null },
    /* the day before isn't this day */
    { org_id: "org-1", author_id: "card-sam", target_kind: "job", target_id: A, transcript: "Tuesday's note", created_at: "2026-12-14T23:00:00.000Z", removed_at: null },
  ];
  tables.sm8_job_notes = [
    { org_id: "org-1", uuid: "n1", related_object_uuid: B, edit_by_staff_uuid: "sm8-sam", active: 1, note: "Contactor burnt out, needs a new one. Back next week.", create_date: "2026-12-16 13:35:00" },
    { org_id: "org-1", uuid: "n2", related_object_uuid: B, edit_by_staff_uuid: "sm8-alex", active: 1, note: "Alex's note", create_date: "2026-12-16 13:36:00" },
  ];
  tables.documents = [1, 2].map((n) => ({ org_id: "org-1", id: `p${n}`, uploaded_by: "card-sam", kind: "job_photo", sm8_job_uuid: A, created_at: `2026-12-16T0${n}:00:00.000Z` }));
});

test("every job he was on, HeyTiff's and ServiceM8's, with his own notes as written and what Tiff heard", async () => {
  hear.mockImplementation(async (notes: { text: string }[]) => ({ ending: { answer: "coming_back", at: [], words: notes[0]!.text.slice(0, 4) }, used: [], toOrder: [] }));
  const day = await readWrapDay(ctx, "2026-12-16", Date.parse("2026-12-18T00:00:00Z"));
  expect(day.on).toBe("2026-12-16");
  expect(day.jobs.map((j) => [j.number, j.client, j.via, j.head, j.photos])).toEqual([
    ["3612", "Harbour Dental", "heytiff", "Sam, 7:52 to 3:00", 2],
    ["3620", "Pemberton", "servicem8", "Sam, 11:10 to 1:40", 0],
  ]);
  expect(day.jobs[0]!.notes.map((n) => [n.from, n.text])).toEqual([["heytiff", "Back Thursday to run the new duct."]]);
  expect(day.jobs[1]!.notes.map((n) => [n.from, n.text])).toEqual([["servicem8", "Contactor burnt out, needs a new one. Back next week."]]);
  expect(day.jobs[0]!.quoted.map((q) => q.name)).toEqual(["Linear 4-zone kit"]);
  expect(hear).toHaveBeenCalledTimes(2);

  /* read again, the notes the same: what she heard is kept, not paid for twice */
  const again = await readWrapDay(ctx, "2026-12-16", Date.parse("2026-12-18T00:00:00Z"));
  expect(hear).toHaveBeenCalledTimes(2);
  expect(again.jobs[1]!.heard.ending).toEqual({ answer: "coming_back", at: [], words: "Cont" });
});

test("sent: how it ended, what was used, what's to order and the one line; sent again, done once; the day settled", async () => {
  const send = {
    on: "2026-12-16",
    whole: true,
    jobs: [
      {
        jobUuid: A,
        ending: { answer: "coming_back" as const, waiting: "parts" as const },
        used: [{ name: "R32 refrigerant", qty: 2, unit: "kg", supplierKey: null, code: null, words: "2 kg of R32" }],
        toOrder: [{ what: "2 parts", words: "2 x drain traps; 20 cable ties", items: ["Drain traps", "Cable ties"] }],
        words: "",
      },
      { jobUuid: B, ending: { answer: "finished" as const }, used: [], toOrder: [], words: "Left the remote on the bench" },
      /* a job he wasn't on that day isn't his to wrap up */
      { jobUuid: "d4d4d4d4-0000-4000-8000-000000009999", ending: { answer: "finished" as const }, used: [], toOrder: [], words: "" },
    ],
  };
  const first = await sendWrapDay(ctx, send, Date.parse("2026-12-18T00:00:00Z"));
  expect(first.jobs.map((j) => [j.jobUuid, j.already])).toEqual([[A, false], [B, false]]);
  expect(writeJobNote.mock.calls.map((c) => c[0].body)).toEqual(["Sam, 7:52 to 3:00 · 2 photos · Coming back, waiting on parts", "Sam, 11:10 to 1:40 · Finished\n\nLeft the remote on the bench"]);
  expect(putUsed).toHaveBeenCalledWith(ctx, A, "2026-12-16", send.jobs[0]!.used);
  expect(tables.visit_endings!.map((r) => [r.sm8_job_uuid, r.answer, (r.detail as { needed?: string }).needed ?? null])).toEqual([
    [A, "coming_back", "2 x drain traps; 20 cable ties"],
    [B, "finished", null],
  ]);
  expect(ops.mock.calls[0]![2]).toEqual([
    { do: "wrapped", on: "2026-12-16", job: A, jobs: [A, B] },
    { do: "wrapped", on: "2026-12-16", job: B, jobs: [A, B] },
    { do: "settle", on: "2026-12-16" },
  ]);

  const second = await sendWrapDay(ctx, send, Date.parse("2026-12-18T00:10:00Z"));
  expect(second.jobs.map((j) => j.already)).toEqual([true, true]);
  expect(writeJobNote).toHaveBeenCalledTimes(2);
  expect(putUsed).toHaveBeenCalledTimes(2);
  expect(tables.visit_endings).toHaveLength(2);
});

test("one job on its own is done without settling the day", async () => {
  await sendWrapDay(ctx, { on: "2026-12-16", whole: false, jobs: [{ jobUuid: B, ending: { answer: "finished" }, used: [], toOrder: [], words: "" }] }, Date.parse("2026-12-18T00:00:00Z"));
  expect(ops.mock.calls[0]![2]).toEqual([{ do: "wrapped", on: "2026-12-16", job: B, jobs: [] }]);
});
