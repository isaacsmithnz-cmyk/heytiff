/**
 * @jest-environment node
 */

/* ONE TASK PER ASK — the settle (H18). Since 18 December 2026 an ask made in
   ServiceM8 makes no task (the notes and wrap-up mock, row 9): what is left
   is the strip's answers recorded, and the tasks asks made before hearing
   your replies. What could go wrong, each held by a test seen failing
   without its guard (the ask's own reading went with it):
     - two tasks for one ask (a second run, a stale claim, a row that
       wouldn't take its task id, another run that won the row mid-read, a
       task the job card's strip already made);
     - a task for somebody the new Home isn't on yet, or who isn't linked,
       or can't see the board — the crew's old Tasks face would show it —
       or a task a manager's team list picks up as delegated work;
     - a task for an ask that asks nothing, is older than 30 days, or is on
       a job its business deleted;
     - a run that reads past its cap or its function's end;
     - a failure that wasn't the note's doing used against it, or one that
       was read again for ever;
     - anything at all going to ServiceM8;
     - your replies making a second task, moving the wrong one, or one
       hiding another, instead of moving or ticking the one.
   The people and jobs are the real ones the design was drawn from (Lyle's
   asks of Isaac, September 2026); the replies are examples. The database
   is a small fake that keeps rows and records every write; the model is a
   stub; nothing here reaches ServiceM8. */

/* NOTHING HERE MAY REACH THE WRITE QUEUE: requiring it at all fails. */
jest.mock("@/lib/integrations/sm8-writes", () => {
  throw new Error("the settle must never reach ServiceM8's write queue");
});

type Row = Record<string, unknown>;
type Write = { table: string; op: "insert" | "update" | "delete"; row?: Row; patch?: Row };

let db: Record<string, Row[]> = {};
const writes: Write[] = [];
/** A read or write of `${table}:${op}` fails with this error. */
let failing: Record<string, { code?: string; message: string }> = {};
/** The same, once each. */
let failOnce: Record<string, { code?: string; message: string }> = {};
/** Run just before the next `${table}:${op}`, once: another run's write. */
let before: Record<string, () => void> = {};
let nextId = 0;

function query(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let op: "select" | "insert" | "update" | "delete" = "select";
  let payload: Row | null = null;
  let returning = false;
  let single = false;
  const q: Record<string, unknown> = {};
  q.select = () => ((returning = true), q);
  q.eq = (col: string, v: unknown) => (filters.push((r) => r[col] === v), q);
  q.in = (col: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[col])), q);
  q.is = (col: string, v: unknown) => (filters.push((r) => (r[col] ?? null) === v), q);
  q.insert = (row: Row) => ((op = "insert"), (payload = row), q);
  q.update = (patch: Row) => ((op = "update"), (payload = patch), q);
  q.delete = () => ((op = "delete"), q);
  q.single = () => ((single = true), q);
  const run = (): { data: unknown; error: unknown } => {
    const key = `${table}:${op}`;
    const hook = before[key];
    if (hook) {
      delete before[key];
      hook();
    }
    const once = failOnce[key];
    if (once) {
      delete failOnce[key];
      return { data: null, error: once };
    }
    const fail = failing[key];
    if (fail) return { data: null, error: fail };
    const rows = (db[table] ??= []);
    /* copies, as a database answers: a row read is not the row */
    if (op === "select") return { data: rows.filter((r) => filters.every((f) => f(r))).map((r) => ({ ...r })), error: null };
    if (op === "insert") {
      const row: Row = { id: `${table}-${++nextId}`, ...(payload ?? {}) };
      if (
        table === "mention_asks" &&
        rows.some((r) => r.org_id === row.org_id && r.sm8_note_uuid === row.sm8_note_uuid && r.staff_id === row.staff_id)
      ) {
        return { data: null, error: { code: "23505", message: "duplicate key" } };
      }
      rows.push(row);
      writes.push({ table, op, row });
      const out = { id: row.id };
      return { data: single ? out : [out], error: null };
    }
    const hit = rows.filter((r) => filters.every((f) => f(r)));
    if (op === "update") for (const r of hit) Object.assign(r, payload);
    else db[table] = rows.filter((r) => !hit.includes(r));
    writes.push({ table, op, patch: payload ?? undefined, row: hit[0] });
    return { data: returning ? hit.map((r) => ({ id: r.id })) : null, error: null };
  };
  q.then = (res: (v: { data: unknown; error: unknown }) => unknown, rej?: (e: unknown) => unknown) =>
    Promise.resolve(run()).then(res, rej);
  return q;
}

jest.mock("@/lib/supabase-server", () => ({ supabaseAdmin: { from: (t: string) => query(t) } }));

let links = new Map<string, string>();
const sm8StaffLinkMap = jest.fn(async () => links);
jest.mock("@/lib/integrations/links", () => ({ sm8StaffLinkMap: () => sm8StaffLinkMap() }));

const ISAAC = { uuid: "u-isaac", handle: "isaacsmith", name: "Isaac Smith", first: "Isaac" };
const LYLE = { uuid: "u-lyle", handle: "lyleirving", name: "Lyle Irving", first: "Lyle" };
const MICHAEL = { uuid: "u-michael", handle: "michaeldixon", name: "Michael Dixon", first: "Michael" };
const PEOPLE = [ISAAC, LYLE, MICHAEL];
jest.mock("@/lib/workboard/job-notes-query", () => ({ sm8Roster: async () => PEOPLE }));
jest.mock("@/lib/workboard/query", () => ({ sm8VendorOf: async () => ({ tz: "Australia/Sydney", connected: true }) }));

/* The notes in the mirror, and the diary's own threads over them. */
import { buildConversations, type MentionNote } from "../diary-feed";
let notes: MentionNote[] = [];
const JOBS = new Map([
  ["j-2041", { label: "2041 Testcraft", live: true }],
  ["j-3294", { label: "3294 Mockzelle", live: true }],
  ["j-2749", { label: "2749 Exampleloo", live: true }],
]);
const listMyMentions = jest.fn(async (_org: string, mine: string, today: string) => {
  const me = PEOPLE.find((p) => p.uuid === mine)!;
  return buildConversations({ notes, me, people: PEOPLE, jobs: JOBS, today });
});
jest.mock("../mentions-query", () => ({
  listMyMentions: (...a: unknown[]) => listMyMentions(...(a as [string, string, string])),
}));

type Failure = { ok: false; error: string; why: "refused" | "outage" | "slow" | "failed" };
const TOO_LONG: Failure = { ok: false, error: "the reader took too long", why: "slow" };
type AskArgs = { text: string; tasks: string[]; person: string; at: string; before: { who: string; text: string }[] };
type ReplyArgs = { task: string; others: string[]; replies: { text: string; at: string }[] };
const readingAs = (says: string, dueDate: string | null = null, dueSaid: string | null = null) => ({
  ok: true as const,
  read: { says, dueDate, dueSaid, saidOn: dueDate },
});
let clock = Date.parse("2026-09-25T00:00:00Z");
/** How long each model read takes. */
let readTakes = 0;
let askAnswer: (a: AskArgs) => { ok: true; read: unknown } | Failure = () => ({
  ok: true,
  read: { kind: "do", title: "Call Mary about 2041 Testcraft", dueDate: null },
});
let replyAnswer: (a: ReplyArgs) => { ok: true; read: unknown } | Failure = () => readingAs("none");
let keyed = true;
const readAsk = jest.fn(async (a: AskArgs) => {
  clock += readTakes;
  return askAnswer(a);
});
const readReply = jest.fn(async (a: ReplyArgs) => {
  clock += readTakes;
  return replyAnswer(a);
});
jest.mock("@/lib/workboard/mention-brain", () => ({
  READ_TIMEOUT_MS: 45_000,
  canReadAsks: () => keyed,
  readAsk: (a: AskArgs) => readAsk(a),
  readReply: (a: ReplyArgs) => readReply(a),
}));

const logTaskEvent = jest.fn(async () => {});
jest.mock("../task-events", () => ({
  logTaskEvent: (...a: unknown[]) => logTaskEvent(...(a as [])),
  missingTable: (code: unknown) => code === "PGRST205" || code === "42P01",
}));

import { MAX_ATTEMPTS, SETTLE_MAX, settleMentionAsks, type SettleOutcome } from "../mention-settle";

const ORG = "org-1";
const note = (uuid: string, author: string, at: string, text: string, jobUuid = "j-2041"): MentionNote => ({
  uuid,
  jobUuid,
  author,
  at,
  text,
});
/* Lyle's three September asks of Isaac (21, 15 and 9 Sept). */
const ASK_MARY = note("n-mary", LYLE.uuid, "2026-09-21 13:42:10", "@isaacsmith Please call Mary to discuss");
const ASK_FANS = note("n-fans", LYLE.uuid, "2026-09-15 08:00:00", "@isaacsmith how many fans for this", "j-3294");
const ASK_HOLLY = note("n-holly", LYLE.uuid, "2026-09-09 10:04:00", "@isaacsmith can you advise Holly", "j-2749");
const mine = (uuid: string, at: string, text: string, jobUuid = "j-2041") => note(uuid, ISAAC.uuid, at, `@lyleirving ${text}`, jobUuid);

const settle = (over: { budgetMs?: number; max?: number } = {}): Promise<SettleOutcome> =>
  settleMentionAsks(ORG, { budgetMs: 250_000, now: () => clock, ...over });

const rowsOf = (t: string) => db[t] ?? [];
const asksTable = () => rowsOf("mention_asks");
const tasksTable = () => rowsOf("tasks");
const askRow = (note: string) => asksTable().find((r) => r.sm8_note_uuid === note)!;
const taskOf = (note: string) => tasksTable().find((t) => t.id === askRow(note).task_id)!;

/** A row a run before this one wrote: the ask read, its task made. */
const readRow = (note: string, task: string | null, over: Row = {}): Row => ({
  id: `a-${note}`,
  org_id: ORG,
  sm8_note_uuid: note,
  sm8_job_uuid: "j-2041",
  staff_id: "s-isaac",
  status: "read",
  kind: "do",
  task_id: task,
  attempts: 0,
  claimed_at: null,
  last_reply_note: null,
  reply_attempts: 0,
  due_said: null,
  ...over,
});
const openTask = (id: string, title: string, over: Row = {}): Row => ({
  id,
  org_id: ORG,
  title,
  status: "open",
  due_date: null,
  remind_at: null,
  assigned_to: "s-isaac",
  created_by: "s-isaac",
  ...over,
});

beforeEach(() => {
  keyed = true;
  clock = Date.parse("2026-09-25T00:00:00Z");
  readTakes = 0;
  nextId = 0;
  failing = {};
  failOnce = {};
  before = {};
  writes.length = 0;
  notes = [ASK_MARY];
  links = new Map([
    [ISAAC.uuid, "s-isaac"],
    [MICHAEL.uuid, "s-michael"],
  ]);
  db = {
    staff_profiles: [
      { id: "s-isaac", org_id: ORG, user_id: "auth|isaac" },
      { id: "s-michael", org_id: ORG, user_id: "auth|michael" },
    ],
    memberships: [
      { user_id: "auth|isaac", org_id: ORG, role: "owner", permissions: null },
      { user_id: "auth|michael", org_id: ORG, role: "staff", permissions: null },
    ],
    sm8_jobs: [...JOBS.keys()].map((uuid) => ({ uuid, org_id: ORG, active: 1 })),
    mention_asks: [],
    job_note_actions: [],
    tasks: [],
  };
  askAnswer = () => ({ ok: true, read: { kind: "do", title: "Call Mary about 2041 Testcraft", dueDate: null } });
  replyAnswer = () => readingAs("none");
  readAsk.mockClear();
  readReply.mockClear();
  listMyMentions.mockClear();
  sm8StaffLinkMap.mockClear();
  logTaskEvent.mockClear();
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

/** What a run before 18 December 2026 made of an ask: its row read, its task open on the person's list. */
const madeBefore = (n: MentionNote, task: string, title: string, staff = "s-isaac") => {
  db.mention_asks.push(readRow(n.uuid, task, { sm8_job_uuid: n.jobUuid, staff_id: staff }));
  db.tasks.push(openTask(task, title, { assigned_to: staff, created_by: staff }));
};

/* The notes and wrap-up mock, row 9: "Asks made in ServiceM8 stop becoming HeyTiff to-dos" (Isaac, "Yes, build
   it", 18 December 2026). */
describe("an ask made in ServiceM8", () => {
  it("is never read and makes no task, nor any row, however many there are", async () => {
    notes = [ASK_MARY, ASK_FANS, ASK_HOLLY, note("n-ladder", LYLE.uuid, "2026-09-22 09:00:00", "@michaeldixon bring the ladder")];
    const out = await settle();
    expect(readAsk).not.toHaveBeenCalled();
    expect(out).toMatchObject({ reads: 0, tasks: 0, failed: 0 });
    expect(tasksTable()).toEqual([]);
    expect(asksTable()).toEqual([]);
    expect(writes).toEqual([]);
  });

  it("leaves a claim an earlier run left, unread, and makes nothing of it", async () => {
    db.mention_asks = [readRow("n-mary", null, { status: "reading", kind: null, claimed_at: null, attempts: 1 })];
    await settle();
    expect(readAsk).not.toHaveBeenCalled();
    expect(tasksTable()).toEqual([]);
    expect(askRow("n-mary")).toMatchObject({ status: "reading", attempts: 1 });
  });

  it("leaves the tasks asks made before as they are", async () => {
    madeBefore(ASK_MARY, "t-mary", "Call Mary about 2041 Testcraft");
    notes = [ASK_MARY];
    await settle();
    expect(tasksTable()).toEqual([openTask("t-mary", "Call Mary about 2041 Testcraft")]);
    expect(writes).toEqual([]);
  });
});

describe("an ask the job card's strip already answered", () => {
  it("is recorded with the strip's task, never read and never made a second task", async () => {
    db.tasks = [openTask("t-strip", "Ring Mary re quote", { created_by: "s-isaac" })];
    db.job_note_actions = [{ org_id: ORG, sm8_note_uuid: "n-mary", sm8_job_uuid: "j-2041", action: "task", task_id: "t-strip" }];
    const out = await settle();
    expect(readAsk).not.toHaveBeenCalled();
    expect(writes.filter((w) => w.table === "tasks" && w.op === "insert")).toEqual([]);
    expect(out).toMatchObject({ reads: 0, tasks: 0, adopted: 1 });
    expect(askRow("n-mary")).toMatchObject({ status: "read", kind: "do", task_id: "t-strip", staff_id: "s-isaac" });
  });

  it("is read as asking nothing when the strip dismissed it: \"That isn't work\"", async () => {
    db.job_note_actions = [{ org_id: ORG, sm8_note_uuid: "n-mary", sm8_job_uuid: "j-2041", action: "dismissed", task_id: null }];
    await settle();
    expect(readAsk).not.toHaveBeenCalled();
    expect(tasksTable()).toEqual([]);
    expect(askRow("n-mary")).toMatchObject({ status: "read", kind: "none", task_id: null });
  });

  it("takes over an ask let go after a failure, or set aside", async () => {
    db.tasks = [openTask("t-strip", "Ring Mary re quote")];
    db.mention_asks = [readRow("n-mary", null, { status: "failed", kind: null, attempts: MAX_ATTEMPTS })];
    db.job_note_actions = [{ org_id: ORG, sm8_note_uuid: "n-mary", sm8_job_uuid: "j-2041", action: "task", task_id: "t-strip" }];
    await settle();
    expect(asksTable()).toHaveLength(1);
    expect(askRow("n-mary")).toMatchObject({ status: "read", kind: "do", task_id: "t-strip" });
  });

  it("makes nothing when it can't read what the strip answered", async () => {
    failing = { "job_note_actions:select": { message: "boom" } };
    const out = await settle();
    expect(out).toMatchObject({ reads: 0, tasks: 0 });
    expect(writes).toEqual([]);
  });
});

describe("who it reads for", () => {
  /* The new Home is everyone's (2026-09-26): Michael (staff) is read for as Isaac (the owner) is. */
  it("reads the replies of everyone linked who can see the board, whatever their role", async () => {
    const LADDER = note("n-ladder", LYLE.uuid, "2026-09-22 09:00:00", "@michaeldixon bring the ladder");
    madeBefore(ASK_MARY, "t-mary", "Call Mary about 2041 Testcraft");
    madeBefore(LADDER, "t-ladder", "Bring the ladder", "s-michael");
    notes = [ASK_MARY, LADDER, mine("r-mary", "2026-09-22 15:10:00", "done"), note("r-ladder", MICHAEL.uuid, "2026-09-22 10:00:00", "@lyleirving got it, in the van")];
    replyAnswer = () => readingAs("done");
    await settle();
    expect(listMyMentions.mock.calls.map((c) => c[1]).sort()).toEqual([ISAAC.uuid, MICHAEL.uuid].sort());
    expect(tasksTable().map((t) => [t.id, t.status, t.done_by])).toEqual([
      ["t-mary", "done", "s-isaac"],
      ["t-ladder", "done", "s-michael"],
    ]);
  });

  /* Michael owns a workspace of his own. Here he is crew without the board,
     and what he holds here is what counts. */
  it("asks a person's role in this workspace, never one they hold in another", async () => {
    db.memberships[1].permissions = { workboard: false };
    db.memberships.push({ user_id: "auth|michael", org_id: "org-2", role: "owner", permissions: null });
    await settle();
    expect(listMyMentions.mock.calls.map((c) => c[1])).toEqual([ISAAC.uuid]);
  });

  /* A link naming a staff card of another workspace (whose login is the
     owner here) must not make that card a reader in this one. */
  it("reads for a staff card of this workspace only", async () => {
    db.staff_profiles.push({ id: "s-elsewhere", org_id: "org-2", user_id: "auth|isaac" });
    links = new Map([
      [ISAAC.uuid, "s-isaac"],
      [MICHAEL.uuid, "s-elsewhere"],
    ]);
    await settle();
    expect(listMyMentions.mock.calls.map((c) => c[1])).toEqual([ISAAC.uuid]);
  });

  it("reads for nobody who can't see the board, or whom integration_links doesn't name", async () => {
    db.memberships[1].permissions = { workboard: false };
    links = new Map([[ISAAC.uuid, "s-isaac"]]);
    await settle();
    expect(listMyMentions.mock.calls.map((c) => c[1])).toEqual([ISAAC.uuid]);

    links = new Map([
      [ISAAC.uuid, "s-isaac"],
      [MICHAEL.uuid, "s-michael"],
    ]);
    listMyMentions.mockClear();
    await settle();
    // Michael is linked now, but still can't see the board
    expect(listMyMentions.mock.calls.map((c) => c[1])).toEqual([ISAAC.uuid]);
  });

  it("reads nothing on a deployment with no key", async () => {
    keyed = false;
    madeBefore(ASK_MARY, "t-mary", "Call Mary about 2041 Testcraft");
    notes = [ASK_MARY, mine("r-mary", "2026-09-22 15:10:00", "done")];
    const out = await settle();
    expect(out.skipped).toBe("no-key");
    expect(writes).toEqual([]);
  });
});

describe("which asks", () => {
  it("hears nothing on a job its business deleted", async () => {
    madeBefore(ASK_HOLLY, "t-holly", "Advise Holly");
    notes = [ASK_HOLLY, mine("r-holly", "2026-09-10 09:00:00", "done", "j-2749")];
    db.sm8_jobs = db.sm8_jobs.map((j) => (j.uuid === "j-2749" ? { ...j, active: 0 } : j));
    replyAnswer = () => readingAs("done");
    await settle();
    expect(readReply).not.toHaveBeenCalled();
    expect(db.tasks[0].status).toBe("open");
  });

  it("makes nothing when it can't read which jobs are live", async () => {
    failing = { "sm8_jobs:select": { message: "boom" } };
    const out = await settle();
    expect(out).toMatchObject({ reads: 0, tasks: 0 });
    expect(writes).toEqual([]);
  });

  it("makes nothing before the table exists, and says why", async () => {
    failing = { "mention_asks:select": { code: "PGRST205", message: "no table" } };
    const out = await settle();
    expect(out.skipped).toBe("no-table");
    expect(writes).toEqual([]);
  });
});

describe("bounded", () => {
  it(`stops at ${SETTLE_MAX} reads a run, and the next run takes the rest`, async () => {
    notes = Array.from({ length: 7 }, (_, i) => [
      note(`n${i}`, LYLE.uuid, `2026-09-${String(10 + i).padStart(2, "0")} 09:00:00`, "@isaacsmith quote this", `j-${i}`),
      mine(`r${i}`, `2026-09-${String(10 + i).padStart(2, "0")} 10:00:00`, "on it", `j-${i}`),
    ]).flat();
    db.sm8_jobs = notes.map((n) => ({ uuid: n.jobUuid, org_id: ORG, active: 1 }));
    for (let i = 0; i < 7; i++) madeBefore(notes[i * 2], `t${i}`, `Quote ${i}`);
    expect((await settle()).reads).toBe(SETTLE_MAX);
    expect((await settle()).reads).toBe(2);
    expect(readReply).toHaveBeenCalledTimes(7);
  });

  it("starts a reply's read only while its timeout still fits the budget", async () => {
    madeBefore(ASK_MARY, "t-mary", "Call Mary about 2041 Testcraft");
    madeBefore(ASK_FANS, "t-fans", "Tell Lyle how many fans");
    madeBefore(ASK_HOLLY, "t-holly", "Advise Holly");
    notes = [
      ASK_MARY,
      mine("r-mary", "2026-09-22 15:10:00", "calling her this afternoon"),
      ASK_FANS,
      mine("r-fans", "2026-09-16 09:00:00", "three", "j-3294"),
      ASK_HOLLY,
      mine("r-holly", "2026-09-10 09:00:00", "on it", "j-2749"),
    ];
    readTakes = 30_000;
    // 0 + 45 fits 100; 30 + 45 fits; 60 + 45 doesn't
    const out = await settle({ budgetMs: 100_000 });
    expect(out.reads).toBe(2);
    expect(await settle({ budgetMs: 44_999 })).toMatchObject({ reads: 0, skipped: "no-time" });
  });
});

/* A read that runs out of time may be its replies' doing or the reader's. The run's next read tells which: one that
   comes back says the reader is fine, so the slow one is counted; one that runs out of time too says it's the reader
   or what the two share, so both are counted and the run stops; an outage says it's the reader, and neither is. */
describe("a reply's read that runs out of time", () => {
  it(`is counted when a read after it came back, or none did, and set aside after ${MAX_ATTEMPTS} runs`, async () => {
    madeBefore(ASK_MARY, "t-mary", "Call Mary about 2041 Testcraft");
    notes = [ASK_MARY, mine("n-mine", "2026-09-22 15:10:00", "calling her this afternoon")];
    replyAnswer = () => TOO_LONG;
    expect(await settle()).toMatchObject({ reads: 1, outage: false });
    expect(askRow("n-mary")).toMatchObject({ reply_attempts: 1 });
    expect(askRow("n-mary").last_reply_note ?? null).toBeNull();

    await settle();
    await settle();
    expect(askRow("n-mary")).toMatchObject({ last_reply_note: "n-mine", reply_attempts: 0 });
    readReply.mockClear();
    await settle();
    expect(readReply).not.toHaveBeenCalled();
  });

  /* One conversation, two open tasks, and the one reply read once for each — the same content twice in a row: both
     are counted and the run stops, so a pair like that is set aside after MAX_ATTEMPTS runs. */
  it(`sets aside replies that always run out of time, read for two tasks in a row, after ${MAX_ATTEMPTS} runs`, async () => {
    const QUOTE = note("n-quote", LYLE.uuid, "2026-09-21 13:50:00", "@isaacsmith send her the quote too");
    madeBefore(ASK_MARY, "t-mary", "Call Mary about 2041 Testcraft");
    madeBefore(QUOTE, "t-quote", "Send Mary the quote for 2041 Testcraft");
    notes = [ASK_MARY, QUOTE, mine("r-called", "2026-09-22 10:00:00", "called her, sorted")];
    replyAnswer = () => TOO_LONG;
    for (let i = 1; i <= MAX_ATTEMPTS; i++) expect(await settle()).toMatchObject({ reads: 2, outage: true });
    for (const n of ["n-mary", "n-quote"]) expect(askRow(n)).toMatchObject({ last_reply_note: "r-called", reply_attempts: 0 });
    readReply.mockClear();
    await settle();
    expect(readReply).not.toHaveBeenCalled();
    expect([taskOf("n-mary").status, taskOf("n-quote").status]).toEqual(["open", "open"]);
  });
});

describe("your replies", () => {
  const MINE = mine("n-mine", "2026-09-22 15:10:00", "calling her this afternoon");
  const MARY = () => madeBefore(ASK_MARY, "t-mary", "Call Mary about 2041 Testcraft");

  it("move the task to the day they name, keep the words and the day they were said, and are read once", async () => {
    MARY();
    notes = [ASK_MARY, MINE];
    replyAnswer = () => readingAs("when", "2026-09-22", "this afternoon");
    const out = await settle();
    expect(out).toMatchObject({ reads: 1, tasks: 0, moved: 1 });
    expect(tasksTable()).toHaveLength(1);
    expect(tasksTable()[0]).toMatchObject({ due_date: "2026-09-22", status: "open" });
    expect(asksTable()[0]).toMatchObject({
      due_said: "this afternoon",
      due_said_on: "2026-09-22",
      due_said_for: "2026-09-22",
      last_reply_note: "n-mine",
    });
    expect(logTaskEvent).toHaveBeenCalledWith(ORG, "t-mary", "s-isaac", { kind: "due", from: null, to: "2026-09-22" });

    readReply.mockClear();
    await settle();
    expect(readReply).not.toHaveBeenCalled();
  });

  it("tick it off when they say it's done, as the person who replied, and never make a second task", async () => {
    MARY();
    notes = [ASK_MARY, MINE];
    replyAnswer = () => readingAs("done");
    const out = await settle();
    expect(out).toMatchObject({ tasks: 0, done: 1 });
    expect(tasksTable()).toHaveLength(1);
    expect(tasksTable()[0]).toMatchObject({ status: "done", done_by: "s-isaac" });
    expect(writes.filter((w) => w.table === "tasks" && w.op === "insert")).toEqual([]);
    expect(logTaskEvent).toHaveBeenCalledWith(ORG, "t-mary", "s-isaac", { kind: "done" });
  });

  /* "called her, sorted" then "thanks mate", before the next settle. Read
     one at a time, "thanks mate" would hide the "done". */
  it("are read together, every one since, oldest first, so a later one can't hide an earlier", async () => {
    MARY();
    notes = [ASK_MARY, mine("n-done", "2026-09-22 15:10:00", "called her, sorted"), mine("n-thanks", "2026-09-23 08:00:00", "thanks mate")];
    replyAnswer = (a) => (a.replies.some((r) => r.text.includes("sorted")) ? readingAs("done") : readingAs("none"));
    await settle();
    expect(readReply).toHaveBeenCalledTimes(1);
    expect(readReply.mock.calls[0][0].replies.map((r) => r.text)).toEqual(["called her, sorted", "thanks mate"]);
    expect(taskOf("n-mary")).toMatchObject({ status: "done" });
    expect(askRow("n-mary").last_reply_note).toBe("n-thanks");
  });

  it("are read from the last one read for the task, and not at all for a task already done", async () => {
    MARY();
    notes = [ASK_MARY, MINE];
    await settle();
    notes = [ASK_MARY, MINE, mine("n-later", "2026-09-23 10:00:00", "done, she's booked")];
    readReply.mockClear();
    await settle();
    expect(readReply.mock.calls.map(([a]) => a.replies.map((r) => r.text))).toEqual([["done, she's booked"]]);

    notes = [...notes, mine("n-last", "2026-09-24 10:00:00", "all sorted")];
    taskOf("n-mary").status = "done";
    readReply.mockClear();
    await settle();
    expect(readReply).not.toHaveBeenCalled();
  });

  /* Lyle asked two things on the job: a call, then a quote. "Called her"
     is about the call, and must tick off the call, not the newer quote. */
  it("are read for each open task, told of the other, and move only the one they are about", async () => {
    const QUOTE = note("n-quote", LYLE.uuid, "2026-09-22 08:00:00", "@isaacsmith can you also quote the ducting");
    MARY();
    madeBefore(QUOTE, "t-quote", "Quote the ducting for 2041 Testcraft");
    notes = [ASK_MARY, QUOTE, mine("n-called", "2026-09-22 15:10:00", "called her")];
    replyAnswer = (a) => (a.task.startsWith("Call Mary") ? readingAs("done") : readingAs("none"));
    await settle();
    expect(readReply.mock.calls.map(([a]) => [a.task, a.others])).toEqual([
      ["Call Mary about 2041 Testcraft", ["Quote the ducting for 2041 Testcraft"]],
      ["Quote the ducting for 2041 Testcraft", []],
    ]);
    expect(taskOf("n-mary")).toMatchObject({ status: "done" });
    expect(taskOf("n-quote")).toMatchObject({ status: "open" });
  });

  /* Your "done" answered Lyle's thanks, before he asked for the ducting:
     it can't be about the task his later ask made. */
  it("never count a reply written before the ask", async () => {
    const QUOTE = note("n-quote", LYLE.uuid, "2026-09-22 08:00:00", "@isaacsmith can you quote the ducting");
    madeBefore(QUOTE, "t-quote", "Quote the ducting for 2041 Testcraft");
    notes = [note("n-thanks", LYLE.uuid, "2026-09-20 08:00:00", "@isaacsmith thanks for today"), mine("n-done", "2026-09-20 09:00:00", "done, called her"), QUOTE];
    replyAnswer = () => readingAs("done");
    await settle();
    expect(readReply).not.toHaveBeenCalled();
    expect(taskOf("n-quote")).toMatchObject({ status: "open" });
  });

  /* A manager gave the task to Leo: it is his now, and your reply to Lyle
     is not his to have ticked off. */
  it("never move a task given to someone else since", async () => {
    db.mention_asks = [readRow("n-mary", "t-mary")];
    db.tasks = [openTask("t-mary", "Call Mary about 2041 Testcraft", { assigned_to: "s-leo" })];
    notes = [ASK_MARY, mine("n-done", "2026-09-22 15:10:00", "done")];
    replyAnswer = () => readingAs("done");
    await settle();
    expect(readReply).not.toHaveBeenCalled();
    expect(db.tasks[0].status).toBe("open");
  });

  /* Lyle asked 31 days ago; the task is still open, and today you tell him it's done. */
  it("still reach the task of an ask older than the 30 days", async () => {
    notes = [note("n-old", LYLE.uuid, "2026-08-25 09:00:00", "@isaacsmith quote this"), mine("n-done", "2026-09-24 09:00:00", "done")];
    db.mention_asks = [readRow("n-old", "t-old")];
    db.tasks = [openTask("t-old", "Quote 2041 Testcraft")];
    replyAnswer = () => readingAs("done");
    await settle();
    expect(readAsk).not.toHaveBeenCalled();
    expect(db.tasks[0].status).toBe("done");
  });

  it("are read again next time when the task's write fails", async () => {
    MARY();
    notes = [ASK_MARY, MINE];
    replyAnswer = () => readingAs("done");
    failOnce = { "tasks:update": { message: "boom" } };
    const out = await settle();
    expect(out.failed).toBe(1);
    expect(askRow("n-mary").last_reply_note ?? null).toBeNull();
    readReply.mockClear();
    await settle();
    expect(readReply).toHaveBeenCalledTimes(1);
    expect(taskOf("n-mary")).toMatchObject({ status: "done" });
  });

  it("change nothing on a task someone ticked off in the meantime", async () => {
    MARY();
    notes = [ASK_MARY, MINE];
    replyAnswer = () => readingAs("when", "2026-09-26", "tomorrow");
    before["tasks:update"] = () => {
      tasksTable()[0].status = "done";
    };
    const out = await settle();
    expect(out.moved).toBe(0);
    expect(tasksTable()[0]).toMatchObject({ status: "done", due_date: null });
    expect(askRow("n-mary").due_said ?? null).toBeNull();
  });

  it("log a new due day only when the day changes, and keep the words when they change nothing", async () => {
    db.mention_asks = [readRow("n-mary", "t-mary", { due_said: "today" })];
    db.tasks = [openTask("t-mary", "Call Mary about 2041 Testcraft", { due_date: "2026-09-22" })];
    notes = [ASK_MARY, MINE];
    replyAnswer = () => readingAs("when", "2026-09-22", "this afternoon");
    const out = await settle();
    expect(out.moved).toBe(1);
    expect(logTaskEvent).not.toHaveBeenCalledWith(ORG, "t-mary", "s-isaac", expect.objectContaining({ kind: "due" }));
    expect(askRow("n-mary").due_said).toBe("this afternoon");

    notes = [...notes, mine("n-later", "2026-09-22 16:00:00", "will do")];
    replyAnswer = () => readingAs("later");
    await settle();
    expect(askRow("n-mary")).toMatchObject({ due_said: "this afternoon", last_reply_note: "n-later" });
  });

  it("set a refused read aside at once, and read nothing again until you write more", async () => {
    MARY();
    notes = [ASK_MARY, MINE];
    replyAnswer = () => ({ ok: false, error: "refused", why: "refused" });
    await settle();
    expect(askRow("n-mary")).toMatchObject({ last_reply_note: "n-mine", reply_attempts: 0 });
    readReply.mockClear();
    await settle();
    expect(readReply).not.toHaveBeenCalled();
  });

  it(`are read at most ${MAX_ATTEMPTS} times when their read keeps failing, then set aside`, async () => {
    MARY();
    notes = [ASK_MARY, MINE];
    replyAnswer = () => ({ ok: false, error: "an answer that isn't JSON", why: "failed" });
    for (let i = 0; i < MAX_ATTEMPTS + 2; i++) await settle();
    expect(readReply).toHaveBeenCalledTimes(MAX_ATTEMPTS);
    expect(askRow("n-mary")).toMatchObject({ last_reply_note: "n-mine", reply_attempts: 0 });
    expect(taskOf("n-mary")).toMatchObject({ status: "open" });

    // a new reply is read afresh
    notes = [...notes, mine("n-done", "2026-09-24 09:00:00", "done")];
    replyAnswer = () => readingAs("done");
    readReply.mockClear();
    await settle();
    expect(readReply.mock.calls.map(([a]) => a.replies.map((r) => r.text))).toEqual([["done"]]);
  });

  it("are never counted against in an outage, and the run stops there", async () => {
    MARY();
    madeBefore(ASK_FANS, "t-fans", "Tell Lyle how many fans");
    notes = [ASK_MARY, MINE, ASK_FANS, mine("r-fans", "2026-09-16 09:00:00", "three", "j-3294")];
    replyAnswer = () => ({ ok: false, error: "the reader is down (529)", why: "outage" });
    const out = await settle();
    expect(out.outage).toBe(true);
    expect(readReply).toHaveBeenCalledTimes(1);
    expect([askRow("n-mary").last_reply_note ?? null, askRow("n-mary").reply_attempts ?? 0]).toEqual([null, 0]);
  });
});

describe("ServiceM8", () => {
  it("is never written to: no sm8_writes row, and only the ask and the task change", async () => {
    madeBefore(ASK_MARY, "t-mary", "Call Mary about 2041 Testcraft");
    notes = [ASK_MARY, mine("n-mine", "2026-09-22 15:10:00", "done")];
    replyAnswer = () => readingAs("done");
    await settle();
    expect(writes.length).toBeGreaterThan(0);
    expect([...new Set(writes.map((w) => w.table))].sort()).toEqual(["mention_asks", "tasks"]);
    expect(rowsOf("sm8_writes")).toEqual([]);
  });
});
