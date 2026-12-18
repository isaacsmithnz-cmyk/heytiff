/**
 * @jest-environment node
 */

/* AN ASK IS A NOTE WITH A PERSON — the reads and writes (the notes and wrap-up mock, row 9, boards S12 and S13). A
   small fake database that keeps rows; the push is a stub; nothing reaches ServiceM8. Made-up people: Sam (team)
   asks Jordan (office) on job 3620; Chris is the owner, Alex the team. */

jest.mock("@/lib/integrations/sm8-writes", () => {
  throw new Error("an ask must never reach ServiceM8's write queue: the note goes the usual way");
});

type Row = Record<string, unknown>;
let db: Record<string, Row[]> = {};
let failing: Record<string, { code?: string; message: string }> = {};
let nextId = 0;

function query(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let op: "select" | "insert" | "update" | "delete" = "select";
  let payload: Row | null = null;
  let one: "single" | "maybe" | null = null;
  const q: Record<string, unknown> = {};
  q.select = () => q;
  q.eq = (c: string, v: unknown) => (filters.push((r) => r[c] === v), q);
  q.in = (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), q);
  q.is = (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), q);
  q.insert = (row: Row) => ((op = "insert"), (payload = row), q);
  q.update = (patch: Row) => ((op = "update"), (payload = patch), q);
  q.delete = () => ((op = "delete"), q);
  q.single = () => ((one = "single"), q);
  q.maybeSingle = () => ((one = "maybe"), q);
  const run = () => {
    const fail = failing[`${table}:${op}`];
    if (fail) return { data: null, error: fail };
    const rows = (db[table] ??= []);
    const shape = (list: Row[]) => (one ? (list[0] ?? null) : list);
    if (op === "select") return { data: shape(rows.filter((r) => filters.every((f) => f(r))).map((r) => ({ ...r }))), error: null };
    if (op === "insert") {
      const row: Row = { id: `${table}-${++nextId}`, ...payload };
      if (table === "note_asks" && rows.some((r) => r.org_id === row.org_id && r.note_id === row.note_id)) {
        return { data: null, error: { code: "23505", message: "duplicate key" } };
      }
      rows.push(row);
      return { data: shape([{ id: row.id }]), error: null };
    }
    const hit = rows.filter((r) => filters.every((f) => f(r)));
    if (op === "update") for (const r of hit) Object.assign(r, payload);
    else db[table] = rows.filter((r) => !hit.includes(r));
    return { data: shape(hit.map((r) => ({ ...r }))), error: null };
  };
  q.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej);
  return q;
}
jest.mock("@/lib/supabase-server", () => ({ supabaseAdmin: { from: (t: string) => query(t) } }));

const pushToStaff = jest.fn(async (..._a: unknown[]) => 1);
jest.mock("@/lib/mobile/push", () => ({ pushToStaff: (...a: unknown[]) => pushToStaff(...a) }));
const logTaskEvent = jest.fn(async () => {});
jest.mock("@/lib/dashboard/task-events", () => ({
  logTaskEvent: (...a: unknown[]) => logTaskEvent(...(a as [])),
  missingTable: (code: unknown) => code === "PGRST205" || code === "42P01",
}));

import { answerOnNote, answeredByTick, askOnNote, askPeople, asksOnNotes, asksSeen, reopenedTask } from "../note-asks";

const ORG = "org-1";
const JOB = "j-3620";
const WORDS = "Can you quote the second unit upstairs, 7 kW, same as this one?";
const person = (id: string, first: string, user: string | null, status = "Active") => ({ id, org_id: ORG, user_id: user, first_name: first, last_name: "Example", full_name: null, preferred_name: null, status });

beforeEach(() => {
  nextId = 0;
  failing = {};
  pushToStaff.mockClear();
  pushToStaff.mockImplementation(async () => 1);
  logTaskEvent.mockClear();
  db = {
    staff_profiles: [
      person("s-sam", "Sam", "auth|sam"),
      person("s-jordan", "Jordan", "auth|jordan"),
      person("s-chris", "Chris", "auth|chris"),
      person("s-alex", "Alex", "auth|alex"),
      person("s-gone", "Gone", "auth|gone", "Inactive"),
      person("s-nologin", "Nologin", null),
    ],
    memberships: [
      { org_id: ORG, user_id: "auth|sam", role: "staff", permissions: null },
      { org_id: ORG, user_id: "auth|jordan", role: "admin", permissions: null },
      { org_id: ORG, user_id: "auth|chris", role: "owner", permissions: null },
      { org_id: ORG, user_id: "auth|alex", role: "staff", permissions: null },
      { org_id: ORG, user_id: "auth|gone", role: "staff", permissions: null },
    ],
    sm8_jobs: [{ org_id: ORG, uuid: JOB, generated_job_id: "3620" }],
    note_asks: [],
    tasks: [],
  };
});

const ask = (over: Partial<Parameters<typeof askOnNote>[0]> = {}) =>
  askOnNote({ orgId: ORG, noteId: "n-ask", jobUuid: JOB, asker: "s-sam", to: "s-jordan", words: WORDS, ...over });

describe("who a note can ask", () => {
  it("is the active members with a login: the office, the owner, then the team, never you", async () => {
    expect((await askPeople(ORG, "s-sam")).map((p) => [p.first, p.role])).toEqual([
      ["Jordan", "Office"],
      ["Chris", "Owner"],
      ["Alex", "Team"],
    ]);
  });
});

describe("asking", () => {
  it("puts the note's words on their list, from you, on the job, and their phone hears it at the note", async () => {
    expect(await ask()).toEqual({ ok: true });
    expect(db.tasks).toEqual([
      expect.objectContaining({ title: WORDS, detail: null, assigned_to: "s-jordan", created_by: "s-sam", status: "open", sm8_job_uuid: JOB }),
    ]);
    expect(db.note_asks[0]).toMatchObject({ note_id: "n-ask", asked_by: "s-sam", asked_to: "s-jordan", task_id: db.tasks[0].id });
    expect(pushToStaff).toHaveBeenCalledWith(ORG, ["s-jordan"], {
      title: "Sam asked you on 3620",
      body: WORDS,
      path: `/job?id=${JOB}&note=n-ask`,
    });
  });

  it("makes one task when the same note comes again (the phone's resend)", async () => {
    await ask();
    expect(await ask()).toEqual({ ok: true });
    expect(db.tasks).toHaveLength(1);
    expect(db.note_asks).toHaveLength(1);
    expect(pushToStaff).toHaveBeenCalledTimes(1);
  });

  it("keeps every word of a long ask, under a short title", async () => {
    const long = `Can you quote the second unit upstairs. ${"It needs a longer run of pipe and a new isolator. ".repeat(6)}`.trim();
    await ask({ words: long });
    expect(db.tasks[0]).toMatchObject({ title: "Can you quote the second unit upstairs.", detail: long });
  });

  it("asks nobody it can't: yourself, someone gone, someone with no login", async () => {
    for (const to of ["s-sam", "s-gone", "s-nologin", "s-other"]) {
      expect(await ask({ to })).toEqual({ ok: false, error: "That person can't be asked here." });
    }
    expect(db.tasks).toEqual([]);
  });

  it("says so, and makes nothing, before the table is there", async () => {
    failing = { "note_asks:insert": { code: "PGRST205", message: "no table" } };
    expect(await ask()).toEqual({ ok: false, error: "Asking isn't on yet. The note is saved." });
    expect(db.tasks).toEqual([]);
  });
});

describe("seen, answered, told", () => {
  it("is seen when the person asked opens the notes, and only by them; its task has their Got it", async () => {
    await ask();
    expect(await asksSeen(ORG, JOB, "s-alex")).toBe(0);
    expect(await asksSeen(ORG, JOB, "s-jordan")).toBe(1);
    expect(db.note_asks[0].seen_at).toEqual(expect.any(String));
    expect(db.tasks[0].acknowledged_at).toEqual(expect.any(String));
    const first = db.note_asks[0].seen_at;
    expect(await asksSeen(ORG, JOB, "s-jordan")).toBe(0);
    expect(db.note_asks[0].seen_at).toBe(first);
  });

  it("answering on the note ticks the task off and tells the asker, opening at the answer", async () => {
    await ask();
    pushToStaff.mockClear();
    expect(await answerOnNote({ orgId: ORG, askNoteId: "n-ask", answerNoteId: "n-answer", jobUuid: JOB, by: "s-jordan", words: "Quote's going out tonight." })).toBe(true);
    expect(db.tasks[0]).toMatchObject({ status: "done", done_by: "s-jordan" });
    expect(db.note_asks[0]).toMatchObject({ answer_note_id: "n-answer", answered_at: expect.any(String), told_at: expect.any(String), seen_at: expect.any(String) });
    expect(pushToStaff).toHaveBeenCalledWith(ORG, ["s-sam"], { title: "Jordan answered on 3620", body: "Quote's going out tonight.", path: `/job?id=${JOB}&note=n-answer` });
    expect(logTaskEvent).toHaveBeenCalledWith(ORG, db.tasks[0].id, "s-jordan", { kind: "done" });
  });

  it("is answered only by the person asked, on its own job, once", async () => {
    await ask();
    const answer = (by: string, jobUuid = JOB) => answerOnNote({ orgId: ORG, askNoteId: "n-ask", answerNoteId: "n-x", jobUuid, by, words: "x" });
    expect(await answer("s-alex")).toBe(false);
    expect(await answer("s-jordan", "j-other")).toBe(false);
    expect(db.tasks[0].status).toBe("open");
    expect(await answer("s-jordan")).toBe(true);
    expect(await answer("s-jordan")).toBe(false);
  });

  it("says the asker wasn't told when no phone of theirs took it", async () => {
    await ask();
    pushToStaff.mockImplementation(async () => 0);
    await answerOnNote({ orgId: ORG, askNoteId: "n-ask", answerNoteId: "n-answer", jobUuid: JOB, by: "s-jordan", words: "Done" });
    expect(db.note_asks[0].told_at ?? null).toBeNull();
  });

  it("ticking the task answers it, and opening it again asks again", async () => {
    await ask();
    pushToStaff.mockClear();
    const taskId = String(db.tasks[0].id);
    await answeredByTick(ORG, taskId, "s-jordan");
    expect(db.note_asks[0]).toMatchObject({ answered_at: expect.any(String), told_at: expect.any(String) });
    expect(db.note_asks[0].answer_note_id ?? null).toBeNull();
    expect(pushToStaff).toHaveBeenCalledWith(ORG, ["s-sam"], { title: "Jordan answered on 3620", body: WORDS, path: `/job?id=${JOB}&note=n-ask` });
    await reopenedTask(ORG, taskId);
    expect(db.note_asks[0]).toMatchObject({ answered_at: null, told_at: null });
  });

  it("an answer on the note stays answered when its task is opened again", async () => {
    await ask();
    await answerOnNote({ orgId: ORG, askNoteId: "n-ask", answerNoteId: "n-answer", jobUuid: JOB, by: "s-jordan", words: "Done" });
    await reopenedTask(ORG, String(db.tasks[0].id));
    expect(db.note_asks[0].answered_at).toEqual(expect.any(String));
  });
});

describe("the notes, read", () => {
  it("say the ask on its note and the answer on its own, for each viewer", async () => {
    await ask();
    await answerOnNote({ orgId: ORG, askNoteId: "n-ask", answerNoteId: "n-answer", jobUuid: JOB, by: "s-jordan", words: "Done" });
    const forSam = await asksOnNotes(ORG, JOB, "s-sam");
    expect(forSam.get("n-ask")?.ask).toMatchObject({ to: { id: "s-jordan", first: "Jordan", role: "Office" }, toYou: false, answerId: "n-answer", task: { done: true } });
    expect(forSam.get("n-answer")?.answers).toEqual({ askId: "n-ask", asker: "Sam", told: true });
    expect((await asksOnNotes(ORG, JOB, "s-jordan")).get("n-ask")?.ask?.toYou).toBe(true);
  });

  it("are as they were where the table isn't there", async () => {
    failing = { "note_asks:select": { code: "PGRST205", message: "no table" } };
    expect((await asksOnNotes(ORG, JOB, "s-sam")).size).toBe(0);
  });
});
