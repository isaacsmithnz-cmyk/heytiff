import type { ScopeQuestion } from "./job-scope";

/* A JOB'S ASKS AND ITS ANSWERS (join 3 of 3 before 3570's price; Isaac, 29
   November 2026: "Yes, build it" to
   https://claude.ai/artifact/VgSpkqaXqanqa159Az1E7y). 3570's supplied scope
   held four questions and its brief three more, the same three again in
   other words, and nothing could answer any of them.

   ONE LIST ON THE JOB: To ask, beside the brief. The supplied scope's
   questions come first, as the builder's set asked them, then the brief's
   that aren't one of those; a question both ask is one ask, and says so.
   It's matched by its words, not its wording: the brief says it again
   in its own.

   ANSWERED ONCE, in place: the answer in your words, who said it and how.
   It's kept on the job's scope row (`job_scopes.asks`) with who saved it
   and when, and the brief's next read takes it: the brief puts what it
   settles in the system it belongs to and stops asking, and Tiff reads it
   when she quotes. The supplied scope keeps its own question as written,
   and the ask stays answered against it. Pure. */

/** How it was said; "quote": picked among Tiff's answers on the quote (slice 2). */
export type AskHow = "call" | "email" | "site" | "quote";
/** The answer's tray: how a person can say they were told. */
export const HOW: readonly { value: AskHow; label: string; said: string }[] = [
  { value: "call", label: "Call", said: "by phone" },
  { value: "email", label: "Email", said: "by email" },
  { value: "site", label: "On site", said: "on site" },
];
const ON_QUOTE = { value: "quote" as AskHow, label: "On the quote", said: "on the quote" };
/** Who can say, as the answer's tray offers them. */
export const SAYERS = ["Architect", "Builder", "Customer"] as const;

export type AskAnswer = {
  text: string;
  /** who said it: "Architect", "Builder", "Customer", or a name */
  said: string;
  how: AskHow;
  /** when it was saved, ISO */
  at: string;
  /** who saved it */
  by: string;
};
/** Asked by email from the job (slice 3): when, to whom, by whom. */
export type AskAsked = { at: string; to: string; by: string };
/** A filed email that answers it, as Tiff read it (Take the answer): her
    reading of the answer, the email, when it came and who it's from. */
export type AskReply = { text: string; email: string; at: string; from: string };
/** An ask as it's kept, once something's been done with it: answered, asked, or both. */
export type KeptAsk = {
  key: string;
  q: string;
  who: string;
  from: string;
  answer?: AskAnswer;
  asked?: AskAsked;
  reply?: AskReply;
};

/** Where an ask came from: the supplied scope, the brief, or both. */
export type AskSource = "supplied" | "brief" | "both";
export type JobAsk = {
  key: string;
  q: string;
  who: string;
  /** the sheet or note it rests on, "" when none */
  from: string;
  source: AskSource;
  answer: AskAnswer | null;
  asked?: AskAsked | null;
  reply?: AskReply | null;
};

const STOP = new Set(
  "a an and any are as at be by can do does for from get gets go goes have how in into is it its of on or our should that the their them there these they this those to us we what when where which who whom will with would you your".split(
    " ",
  ),
);
/** A question's words that carry it: lower case, no stop words, plurals and possessives off. */
export function askWords(q: string): Set<string> {
  const out = new Set<string>();
  for (const raw of q
    .toLowerCase()
    .replace(/[’']s\b/g, "")
    .split(/[^a-z0-9/.]+/)) {
    const w = raw.replace(/^[./]+|[./]+$/g, "");
    if (!w || STOP.has(w)) continue;
    out.add(
      w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w,
    );
  }
  return out;
}

/** How much two questions share, of the shorter: 1 is one inside the other. */
export function likeness(a: string, b: string): number {
  const x = askWords(a);
  const y = askWords(b);
  if (x.size === 0 || y.size === 0) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / Math.min(x.size, y.size);
}
/** Two questions are one ask from here up. */
export const SAME_ASK = 0.45;

/** An ask's key: its own words, so the same question keys the same however it's spaced or cased. */
export const askKey = (q: string): string =>
  [...askWords(q)].join(" ").slice(0, 200);

/** Pair each of `b` with the one of `a` it's most like, each at most once,
    likest first: index of b → index of a. */
function pairs(
  a: readonly string[],
  b: readonly string[],
): Map<number, number> {
  const all: { i: number; j: number; s: number }[] = [];
  a.forEach((qa, i) =>
    b.forEach((qb, j) => all.push({ i, j, s: likeness(qa, qb) })),
  );
  all.sort((x, y) => y.s - x.s || x.i - y.i || x.j - y.j);
  const usedA = new Set<number>();
  const out = new Map<number, number>();
  for (const p of all) {
    if (p.s < SAME_ASK) break;
    if (usedA.has(p.i) || out.has(p.j)) continue;
    usedA.add(p.i);
    out.set(p.j, p.i);
  }
  return out;
}

/** The job's To ask: the supplied scope's questions, then the brief's that
    aren't one of them, each with its answer where it has one; then any
    answered ask neither asks any more (the brief stops asking once it's
    read the answer). */
export function asksOf(
  supplied: readonly ScopeQuestion[],
  brief: readonly ScopeQuestion[],
  kept: readonly KeptAsk[],
): JobAsk[] {
  const same = pairs(
    supplied.map((s) => s.q),
    brief.map((s) => s.q),
  );
  const briefOf = new Map([...same].map(([j, i]) => [i, j]));
  const asks: Omit<JobAsk, "answer" | "asked">[] = [
    ...supplied.map((s, i) => {
      const twin = briefOf.has(i) ? brief[briefOf.get(i)!] : null;
      return {
        key: askKey(s.q),
        q: s.q,
        who: s.who || twin?.who || "",
        from: s.from || twin?.from || "",
        source: (twin ? "both" : "supplied") as AskSource,
      };
    }),
    ...brief.flatMap((s, j) =>
      same.has(j)
        ? []
        : [
            {
              key: askKey(s.q),
              q: s.q,
              who: s.who,
              from: s.from ?? "",
              source: "brief" as AskSource,
            },
          ],
    ),
  ];
  /* one key, one ask: a question asked twice in the same words is one */
  const seen = new Set<string>();
  const unique = asks.filter(
    (a) => a.key && !seen.has(a.key) && seen.add(a.key),
  );
  /* each kept answer to the ask it answers: by its key, else its words */
  const answerOf = new Map<number, KeptAsk>();
  const left: KeptAsk[] = [];
  for (const k of kept) {
    const at = unique.findIndex((a, i) => !answerOf.has(i) && a.key === k.key);
    if (at >= 0) answerOf.set(at, k);
    else left.push(k);
  }
  const loose = pairs(
    left.map((k) => k.q),
    unique.map((a) => a.q),
  );
  const placed = new Set<number>();
  for (const [i, at] of loose) {
    if (answerOf.has(i)) continue;
    answerOf.set(i, left[at]);
    placed.add(at);
  }
  /* an ask that's kept goes by the key it's kept under, so what's done to it next finds it */
  return [
    ...unique.map((a, i) => {
      const k = answerOf.get(i);
      return { ...a, key: k?.key ?? a.key, answer: k?.answer ?? null, asked: k?.asked ?? null, reply: k?.reply ?? null };
    }),
    ...left
      .filter((_, at) => !placed.has(at))
      .map((k) => ({
        key: k.key,
        q: k.q,
        who: k.who,
        from: k.from,
        source: "brief" as AskSource,
        answer: k.answer ?? null,
        asked: k.asked ?? null,
        reply: k.reply ?? null,
      })),
  ];
}

const text = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
export const MAX_ANSWER = 1200;
export const MAX_KEPT = 40;

/** An answer as typed or kept, made safe; null when it says nothing. */
export function answerOf(raw: unknown): AskAnswer | null {
  const o = obj(raw);
  const words = text(o.text, MAX_ANSWER);
  const said = text(o.said, 60);
  const how = [...HOW, ON_QUOTE].some((h) => h.value === o.how) ? (o.how as AskHow) : null;
  if (!words || !said || !how) return null;
  return { text: words, said, how, at: text(o.at, 40), by: text(o.by, 80) };
}

/** A reply Tiff read, as kept, made safe; null when there's none. */
export function replyOf(raw: unknown): AskReply | null {
  const o = obj(raw);
  const words = text(o.text, MAX_ANSWER);
  const email = text(o.email, 60);
  return words && email ? { text: words, email, at: text(o.at, 40), from: text(o.from, 80) } : null;
}

/** When an ask was asked, as kept, made safe; null when it wasn't. */
export function askedOf(raw: unknown): AskAsked | null {
  const o = obj(raw);
  const at = text(o.at, 40);
  return at ? { at, to: text(o.to, 200), by: text(o.by, 80) } : null;
}

/** The job's kept asks, as stored, made safe: each answered, asked, or both. */
export function keptOf(raw: unknown): KeptAsk[] {
  return (Array.isArray(raw) ? raw : [])
    .map((x): KeptAsk | null => {
      const o = obj(x);
      const q = text(o.q, 400);
      const answer = answerOf(o.answer);
      const asked = askedOf(o.asked);
      const reply = replyOf(o.reply);
      if (!q || (!answer && !asked && !reply)) return null;
      return {
        key: text(o.key, 200) || askKey(q),
        q,
        who: text(o.who, 60),
        from: text(o.from, 120),
        ...(answer ? { answer } : {}),
        ...(asked ? { asked } : {}),
        ...(reply ? { reply } : {}),
      };
    })
    .filter((k): k is KeptAsk => k !== null)
    .slice(-MAX_KEPT);
}

type AskRef = Pick<JobAsk, "key" | "q" | "who" | "from">;
/** One kept ask changed, made if it isn't kept yet; dropped once nothing's left on it. */
function changed(kept: readonly KeptAsk[], ask: AskRef, change: (k: KeptAsk) => KeptAsk): KeptAsk[] {
  const was = kept.find((k) => k.key === ask.key) ?? { key: ask.key, q: ask.q, who: ask.who, from: ask.from };
  const now = change(was);
  return [...kept.filter((k) => k.key !== ask.key), ...(now.answer || now.asked || now.reply ? [now] : [])].slice(-MAX_KEPT);
}

/** The kept list with one ask answered (again): an earlier answer to it gives way. */
export function withAnswer(kept: readonly KeptAsk[], ask: AskRef, answer: AskAnswer): KeptAsk[] {
  /* answered, what an email seemed to say is done with */
  return changed(kept, ask, ({ reply: _taken, ...k }) => ({ ...k, answer }));
}
/** The kept list with an answer taken back (Undo); when it was asked, it stays asked. */
export function withoutAnswer(kept: readonly KeptAsk[], key: string): KeptAsk[] {
  const k = kept.find((x) => x.key === key);
  return k ? changed(kept, k, ({ answer: _gone, ...rest }) => rest) : [...kept];
}
/** The kept list with these asks asked, by email to someone. */
export function withAsked(kept: readonly KeptAsk[], asks: readonly AskRef[], asked: AskAsked): KeptAsk[] {
  return asks.reduce<KeptAsk[]>((list, a) => changed(list, a, (k) => ({ ...k, asked })), [...kept]);
}

/** What the brief's writer last read of the answers: a new or changed
    answer moves it, and the brief is due a read. "" when there are none.
    Asking moves nothing: the brief waits for what's said. */
export const asksStamp = (kept: readonly KeptAsk[]): string =>
  kept
    .flatMap((k) => (k.answer ? [`${k.key}@${k.answer.at}`] : []))
    .sort()
    .join("|");

/** "Fri 28 Nov", in the business's zone. */
const dayOf = (iso: string, zone?: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-AU", {
        weekday: "short",
        day: "numeric",
        month: "short",
        timeZone: zone,
      })
        .format(d)
        .replace(",", "");
};
export const howSaid = (how: AskHow): string =>
  [...HOW, ON_QUOTE].find((h) => h.value === how)?.said ?? "";

/** An ask's id among the quote's, as Tiff is handed it: short, and the same while its words are. */
export function askId(key: string): string {
  let h = 5381;
  for (let i = 0; i < key.length; i++) h = ((h * 33) ^ key.charCodeAt(i)) >>> 0;
  return `ask-${h.toString(36).slice(0, 6)}`;
}

/** Who said it, how and when: "Architect, by phone, Fri 28 Nov". */
export function answerLine(a: AskAnswer, zone?: string): string {
  return [a.said, howSaid(a.how), dayOf(a.at, zone)].filter(Boolean).join(", ");
}

/** Where an ask rests and who asks it: "A001, in the supplied scope and the brief". */
export function askWhere(a: Pick<JobAsk, "from" | "source">): string {
  const where =
    a.source === "both"
      ? "in the supplied scope and the brief"
      : a.source === "supplied"
        ? "in the supplied scope"
        : "in the brief";
  return a.from
    ? `${a.from}, ${where}`
    : where.charAt(0).toUpperCase() + where.slice(1);
}

/** The answers, for the brief's writer and for Tiff as she quotes, oldest first. */
export function answersWords(kept: readonly KeptAsk[], zone?: string): string {
  return kept
    .flatMap((k) => (k.answer ? [{ q: k.q, answer: k.answer }] : []))
    .sort((a, b) => a.answer.at.localeCompare(b.answer.at))
    .map((k) => `- ${k.q} Answer: ${k.answer.text} (${answerLine(k.answer, zone)})`)
    .join("\n");
}

/** The asks still open, for Tiff as she quotes, each by its id: an ask
    she asks the person carries it, and its answer goes to the job. */
export const openWords = (asks: readonly JobAsk[]): string =>
  asks
    .filter((a) => !a.answer)
    .map((a) => `- [${askId(a.key)}] ${a.q}${a.who ? ` (${a.who})` : ""}`)
    .join("\n");

/** The tray's "who said it": the three, and the ask's own when it's another. */
export function sayersFor(who: string): string[] {
  const own = who === "Client" ? "Customer" : who;
  return own && !(SAYERS as readonly string[]).includes(own)
    ? [...SAYERS, own]
    : [...SAYERS];
}
/** Who the tray starts on: whoever the ask is for, else the architect. */
export const sayerFor = (who: string): string =>
  who === "Client" ? "Customer" : who || SAYERS[0];

/* ── ASKING THEM (slice 3): one email of a person's open asks, drafted here,
   sent only on Send, from the job as its documents are ── */

/** "Asked Sat 29 Nov, by email, to Jo Bloggs". */
export function askedLine(a: AskAsked, zone?: string): string {
  return ["Asked", [dayOf(a.at, zone), "by email", a.to ? `to ${a.to}` : ""].filter(Boolean).join(", ")].join(" ");
}

/** Who an ask is for, as a button says it: "the architect", "the customer". */
export function whoWord(who: string): string {
  const w = who.trim().toLowerCase();
  return w === "client" ? "the customer" : w ? `the ${w}` : "";
}

/** The asks each person can be asked by email: open, not yet asked, by who
    they're for, in the list's order. An ask for nobody named isn't offered. */
export function toAskBy(asks: readonly JobAsk[]): { who: string; asks: JobAsk[] }[] {
  const out = new Map<string, JobAsk[]>();
  for (const a of asks) {
    if (a.answer || a.asked || !a.who.trim()) continue;
    const who = a.who.trim();
    out.set(who, [...(out.get(who) ?? []), a]);
  }
  return [...out].map(([who, list]) => ({ who, asks: list }));
}

const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const countWord = (n: number) => COUNT[n] ?? String(n);

/** The email, drafted: a line on what we're pricing, each ask numbered with
    the sheet it rests on, and who it's from. The person changes any of it. */
export function askDraft(input: { asks: readonly Pick<JobAsk, "q" | "from">[]; number: string | null; site: string | null; sender: string | null; business: string | null }): { subject: string; message: string } {
  const n = input.asks.length;
  const questions = `${countWord(n)} ${n === 1 ? "question" : "questions"}`;
  const job = input.number ? `job ${input.number}` : "the job";
  const subject = `${input.number ? `Job ${input.number}` : "Your job"}: ${questions}${input.site ? `, ${input.site}` : ""}`;
  const message = [
    "Hi,",
    `Pricing ${job}${input.site ? ` at ${input.site}` : ""}, we have ${questions}:`,
    ...input.asks.map((a, i) => `${i + 1}. ${a.q}${a.from ? ` (${a.from})` : ""}`),
    ["Thanks,", input.sender, input.business].filter(Boolean).join("\n"),
  ].join("\n\n");
  return { subject: subject.slice(0, 200), message };
}

/** A person someone on the job's filed emails could be: who wrote, or who
    was on it, read off the email's own lines. */
export type AskPerson = { name: string | null; email: string; role: string };

const ADDRESS = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
/* webmail an architect or a builder may send from: the forwarder's domain
   leaves the list only when it's the business's own */
const SHARED = /^(gmail|googlemail|outlook|hotmail|live|icloud|me|yahoo|bigpond|optusnet|iinet|tpg)\./i;

/** The people on a header line ("From: Jo Bloggs <jo@x.au>, sam@y.au"). */
function peopleOnLine(line: string): { name: string | null; email: string }[] {
  return line
    .split(/[,;](?=(?:[^"]*"[^"]*")*[^"]*$)/)
    .map((part) => {
      const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(part);
      const email = (m ? m[2] : part).trim().replace(/^mailto:/i, "");
      const name = m ? m[1].trim() || null : null;
      return ADDRESS.test(email) ? { name, email } : null;
    })
    .filter((p): p is { name: string | null; email: string } => p !== null);
}

/** Everyone on the job's filed emails, the newest email first, one each:
    the sender Tiff read off it, then the From, To and Cc lines of what was
    forwarded. The business's own (the forwarder's domain, unless it's
    webmail) and the person asking are left out. */
export function peopleOfEmails(
  rows: readonly { at: string; forwarder: string | null; body: string | null; contact: { first?: string; last?: string; email?: string } | null }[],
  own: readonly string[] = [],
  zone?: string,
): AskPerson[] {
  const mine = new Set(own.map((a) => a.toLowerCase()));
  const domains = new Set(
    rows
      .map((r) => (r.forwarder ?? "").toLowerCase().split("@")[1] ?? "")
      .filter((d) => d && !SHARED.test(d)),
  );
  const out: AskPerson[] = [];
  const add = (p: { name: string | null; email: string }, role: string) => {
    const email = p.email.trim();
    const low = email.toLowerCase();
    if (mine.has(low) || domains.has(low.split("@")[1] ?? "") || out.some((o) => o.email.toLowerCase() === low)) return;
    out.push({ name: p.name, email, role });
  };
  for (const r of [...rows].sort((a, b) => b.at.localeCompare(a.at))) {
    const role = `On the email of ${dayOf(r.at, zone)}`;
    const c = r.contact;
    if (c?.email && ADDRESS.test(c.email)) add({ name: [c.first, c.last].map((x) => x?.trim()).filter(Boolean).join(" ") || null, email: c.email }, role);
    for (const m of (r.body ?? "").matchAll(/^[\s>]*(?:From|To|Cc)\s*:\s*(.+)$/gim)) for (const p of peopleOnLine(m[1])) add(p, role);
  }
  return out.slice(0, 12);
}

/* ── TAKE THE ANSWER (slice 4): a reply filed on the job, read by Tiff for
   the asks it answers. She reads only what's new, only while something's
   open, and only says what the email says; the person takes it or not ── */

/** The asks a reply could answer: every one still open. */
export const openAsks = (asks: readonly JobAsk[]): JobAsk[] => asks.filter((a) => !a.answer);

/** "Jo Bloggs's email of Tue 2 Dec answers this". */
export function replyLine(r: AskReply, zone?: string): string {
  const day = dayOf(r.at, zone);
  return r.from ? `${r.from}'s email of ${day} answers this` : `An email of ${day} answers this`;
}

/** The kept list with what each email answers: an ask already answered is left alone. */
export function withReplies(kept: readonly KeptAsk[], found: readonly { ask: AskRef; reply: AskReply }[]): KeptAsk[] {
  return found.reduce<KeptAsk[]>((list, f) => (list.find((k) => k.key === f.ask.key)?.answer ? list : changed(list, f.ask, (k) => ({ ...k, reply: f.reply }))), [...kept]);
}

export const REPLIES_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["found"],
  properties: {
    found: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["ask", "email", "answer"],
        properties: {
          ask: { type: "string", description: "The ask's id in square brackets, as listed" },
          email: { type: "string", description: "The email's id in square brackets, as listed" },
          answer: { type: "string", description: "What the email says to it, in a sentence or two, in its own words" },
        },
      },
    },
  },
} as const;

export const REPLIES_SYSTEM_PROMPT =
  "You read emails filed on a job for a small Australian air conditioning business, for which of the job's open questions they answer. " +
  "An email answers a question only where it plainly says the answer: a reply that promises to look into it, asks something back, or only mentions the topic answers nothing. " +
  "For each question an email answers, give the question's id, the email's id and what the email says to it, in a sentence or two in the email's own words, with its figures as written. " +
  "Never guess, and never answer from anything but the emails. None found is a fine answer. Never mention this system.";

/** What she's handed: the open asks by id, then each new email by id. */
export function repliesPrompt(asks: readonly JobAsk[], emails: readonly { id: string; at: string; from: string; subject: string; body: string }[]): string {
  return [
    `The job's open questions:\n${asks.map((a) => `- [${askId(a.key)}] ${a.q}${a.who ? ` (for the ${a.who.toLowerCase()})` : ""}`).join("\n")}`,
    ...emails.map((e) => `## Email [${e.id}], ${e.at.slice(0, 10)}${e.from ? `, from ${e.from}` : ""}\nSubject: ${e.subject}\n${e.body}`),
  ].join("\n\n");
}

/** Her answer, made safe: only asks still open, only emails she was handed, one reply per ask. */
export function repliesOf(raw: unknown, asks: readonly JobAsk[], emails: readonly { id: string; at: string; from: string }[]): { ask: JobAsk; reply: AskReply }[] {
  const byId = new Map(openAsks(asks).map((a) => [askId(a.key), a]));
  const mail = new Map(emails.map((e) => [e.id, e]));
  const seen = new Set<string>();
  const found = obj(raw).found;
  return (Array.isArray(found) ? found : []).flatMap((x) => {
    const o = obj(x);
    const ask = byId.get(text(o.ask, 12));
    const email = mail.get(text(o.email, 60));
    const words = text(o.answer, MAX_ANSWER);
    if (!ask || !email || !words || seen.has(ask.key)) return [];
    seen.add(ask.key);
    return [{ ask, reply: { text: words, email: email.id, at: email.at, from: email.from } }];
  });
}
