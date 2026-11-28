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
/** An ask as it's kept, once something's been done with it. */
export type KeptAsk = {
  key: string;
  q: string;
  who: string;
  from: string;
  answer: AskAnswer;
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
  const asks: Omit<JobAsk, "answer">[] = [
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
  return [
    ...unique.map((a, i) => ({
      ...a,
      answer: answerOf.get(i)?.answer ?? null,
    })),
    ...left
      .filter((_, at) => !placed.has(at))
      .map((k) => ({
        key: k.key,
        q: k.q,
        who: k.who,
        from: k.from,
        source: "brief" as AskSource,
        answer: k.answer,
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

/** The job's kept asks, as stored, made safe. */
export function keptOf(raw: unknown): KeptAsk[] {
  return (Array.isArray(raw) ? raw : [])
    .map((x) => {
      const o = obj(x);
      const q = text(o.q, 400);
      const answer = answerOf(o.answer);
      return q && answer
        ? {
            key: text(o.key, 200) || askKey(q),
            q,
            who: text(o.who, 60),
            from: text(o.from, 120),
            answer,
          }
        : null;
    })
    .filter((k): k is KeptAsk => k !== null)
    .slice(-MAX_KEPT);
}

/** The kept list with one ask answered (again): an earlier answer to it gives way. */
export function withAnswer(
  kept: readonly KeptAsk[],
  ask: Pick<JobAsk, "key" | "q" | "who" | "from">,
  answer: AskAnswer,
): KeptAsk[] {
  return [
    ...kept.filter((k) => k.key !== ask.key),
    { key: ask.key, q: ask.q, who: ask.who, from: ask.from, answer },
  ].slice(-MAX_KEPT);
}
/** The kept list with an answer taken back (Undo). */
export const withoutAnswer = (
  kept: readonly KeptAsk[],
  key: string,
): KeptAsk[] => kept.filter((k) => k.key !== key);

/** What the brief's writer last read of the answers: a new or changed
    answer moves it, and the brief is due a read. "" when there are none. */
export const asksStamp = (kept: readonly KeptAsk[]): string =>
  kept
    .map((k) => `${k.key}@${k.answer.at}`)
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
  return [...kept]
    .sort((a, b) => a.answer.at.localeCompare(b.answer.at))
    .map(
      (k) =>
        `- ${k.q} Answer: ${k.answer.text} (${answerLine(k.answer, zone)})`,
    )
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
