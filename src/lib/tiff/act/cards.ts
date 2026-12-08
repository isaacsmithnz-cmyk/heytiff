/* WHAT TIFF WOULD WRITE, ON A CARD — pure, on both sides of the wire.

   Her new brain never writes. Every change she means to make is a card that
   shows exactly what will be written (the job, the person, the day and time,
   the words), and nothing happens until the person approves it (Isaac, 2
   December 2026, after the trade apps that do this reliably: a fixed list of
   actions, a draft card before saving, a pick list when the match isn't
   clear). When she isn't sure which job, she offers a short list to pick
   from instead of a card. The words she says after an approval come from
   what the write did, never from her. */

import { fmtAuWeekdayDayMonth } from "@/lib/au-dates";
import { ACTION_KINDS, type Action, type ActionKind } from "@/lib/tiff/action-evals/grade";

export type CardJob = { uuid: string; number: string | null; client: string | null; address: string | null };
export type CardPerson = { id: string; name: string };
/** One thing used, as the business's price book has it when it's found there (Isaac, 2 December 2026: "she should
    just show you the item from price book, and it knows quantity there"): its name and code, counted by the metre
    ("m") or as a count (""), the book deciding which; `qty` null until how long or how many is said. Not found,
    it's the words as said; found as more than one item, `choices` to pick from (the job's Used keeps them too). */
export type UsedChoice = { supplierKey: string; code: string; name: string; hint: string; unit?: string | null };
export type UsedItem = {
  what: string;
  qty: number | null;
  unit: string;
  said?: string;
  supplierKey?: string | null;
  code?: string | null;
  choices?: UsedChoice[] | null;
  /** On a quote: how much of it the option has already (this raises that line), and the group it goes in. */
  already?: number | null;
  group?: string | null;
};

export type Card = {
  /** "c1", "c2": one turn's cards, in the order drafted. */
  id: string;
  kind: ActionKind;
  job?: CardJob;
  /** Who it's for or by. A booking may have several. */
  people?: CardPerson[];
  /** "YYYY-MM-DD", the business's own date. */
  day?: string;
  /** "HH:MM" on the business's clock. */
  start?: string;
  minutes?: number;
  /** Leave's last day. */
  untilDay?: string;
  /** A move's or a cancel's booking as it is now. */
  fromDay?: string;
  fromStart?: string;
  /** Its words: a note, a reminder's or task's title, a new job's work. */
  text?: string;
  /** A new job's client and site. */
  client?: string;
  address?: string;
  /** The customer a new job is for, when they're already in the book: the client, never one of its sites. */
  existingClient?: { uuid: string; name: string } | null;
  /** Which of that client's sites the new job goes on; `uuid` null is a new site under the client, at `address`. */
  site?: { uuid: string | null; name: string; address: string | null } | null;
  status?: string;
  items?: UsedItem[];
  contact?: { name: string; phone?: string; email?: string; role?: string };
  /** What to check before approving: "Already booked at 11:00 on 2763." */
  notes: string[];
  /** The card from an earlier turn this one changes. */
  replaces?: string;
  /** A new job's open jobs at the same site, any one of which can be used instead. */
  useInstead?: (CardJob & { status: string | null })[];
  /** Adding to a quote: the options it goes on (by index, with their names), each one's price inc GST before and after (null
      unpriced), and when the quote went to the customer. */
  quote?: { options: number[]; names: string[]; prices: { before: number | null; after: number | null }[]; sentAt: string | null };
  /** A new job's next step, on the job it makes: a booking, done on the same Approve once the job is made
      (Isaac, 7 December 2026, "1" to one Approve for linked steps, then "Yes, build it" to the mock). */
  then?: Card;
};

export type PickOption = {
  uuid: string;
  number: string | null;
  label: string;
  /** Drawn apart on the phone's list: the client, the site and the stage. */
  client?: string | null;
  address?: string | null;
  status?: string | null;
  work?: string | null;
};

/** A short list to pick from, when it isn't clear which job. */
export type Pick = {
  question: string;
  /** What happens once one is picked: "Book you tomorrow 8:00". */
  then: string;
  options: PickOption[];
  /** "None of these, make a new job" is one of the answers. */
  newJob: boolean;
};

/** What a card says, a line at a time, as the person reads it. */
export function cardLines(c: Card): string[] {
  const who = (c.people ?? []).map((p) => p.name).join(", ");
  const when = [c.day ? fmtAuWeekdayDayMonth(c.day) : "", c.start ?? "", c.minutes ? `for ${minutesSaid(c.minutes)}` : ""].filter(Boolean).join(" ");
  const job = c.job ? jobLine(c.job) : "";
  const lines: Record<ActionKind, string[]> = {
    book: [`Book ${who}`, job, when, c.text ?? ""],
    move: [`Move ${who}'s booking`, job, `from ${[c.fromDay ? fmtAuWeekdayDayMonth(c.fromDay) : "", c.fromStart ?? ""].join(" ").trim()}`, `to ${when}`],
    cancel: [`Take ${who} off`, job, [c.fromDay ? fmtAuWeekdayDayMonth(c.fromDay) : "", c.fromStart ?? ""].join(" ").trim()],
    new_job: [
      `New ${c.status === "Work Order" ? "Work Order" : "Quote"} for ${c.existingClient ? `${c.existingClient.name} (already a customer)` : c.client ?? ""}`,
      c.site ? (c.site.uuid ? `at their site ${c.site.name}` : "at a new site of theirs") : "",
      c.address ?? "",
      c.text ?? "",
    ],
    note: ["Note on the job", job, c.text ?? ""],
    reminder: [`Remind ${who}`, when, c.text ?? "", job],
    task: [`Task for ${who}`, c.text ?? "", c.day ? `due ${fmtAuWeekdayDayMonth(c.day)}` : "", job],
    status: [`Job goes to ${c.status ?? ""}`, job],
    used: ["Used on the job", job, ...(c.items ?? []).map(usedLine)],
    time: [`Time on the job for ${who}`, job, when],
    leave: [`Leave for ${who}`, [c.day ? fmtAuWeekdayDayMonth(c.day) : "", c.untilDay && c.untilDay !== c.day ? `to ${fmtAuWeekdayDayMonth(c.untilDay)}` : ""].join(" ").trim(), c.text ?? ""],
    block_out: [`Block out ${who}`, when, c.text ?? ""],
    contact: ["Contact on the job", job, [c.contact?.name, c.contact?.role, c.contact?.phone, c.contact?.email].filter(Boolean).join(", ")],
    site_info: ["Kept for the site", job, c.text ?? ""],
    quote_add: [`Add to the quote on ${(c.quote?.names ?? []).join(" and ") || "it"}`, job, ...(c.items ?? []).map((i) => `${usedLine(i)}${i.already ? ` (${i.already} on it already)` : ""}`)],
  };
  const out = lines[c.kind].filter((l) => l && l.trim());
  /* the step on the job it makes, read as the new job's */
  if (c.then) out.push(`then ${cardLines({ ...c.then, job: undefined }).join(", ").replace(/^Book/, "book")} on it`);
  return out;
}

/** "3 m PAIR COIL 1/4 3/8", "2 wall brackets", "? m PAIR COIL" while its length isn't said. */
export const usedLine = (i: UsedItem) => [i.qty ?? "?", i.unit, i.what].filter((x) => x !== "" && x != null).join(" ");

export const jobLine = (j: CardJob) => [j.number ? `#${j.number}` : "", j.client ?? "", j.address ?? ""].filter(Boolean).join(", ");

const minutesSaid = (m: number) => (m % 60 === 0 ? `${m / 60} hour${m === 60 ? "" : "s"}` : m > 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

/** A card as the action evals read it: one action per person on it. */
export function cardActions(c: Card): Action[] {
  const base: Action = {
    kind: c.kind,
    ...(c.job?.number ? { job: c.job.number } : {}),
    ...(c.day ? { day: c.day } : {}),
    ...(c.start ? { start: c.start } : {}),
    ...(c.minutes ? { minutes: c.minutes } : {}),
    ...(c.status ? { status: c.status } : {}),
  };
  const text =
    c.kind === "new_job"
      ? [c.text, c.address].filter(Boolean).join(" ")
      : c.kind === "used" || c.kind === "quote_add"
        ? (c.items ?? []).map(usedLine).join("; ")
        : c.kind === "contact"
          ? c.contact?.name
          : c.text;
  const withWords: Action = {
    ...base,
    ...(text ? { text } : {}),
    ...(c.kind === "new_job" ? { client: c.existingClient?.name ?? c.client } : {}),
  };
  const people = c.people ?? [];
  return [...(people.length ? people.map((p) => ({ ...withWords, who: p.name })) : [withWords]), ...(c.then ? cardActions(c.then) : [])];
}

/** Words that say something is done or under way: she may say them only
    about a card, never with none. Kept apart from the evals' own check so
    the rule is hers, not the grader's. */
const DOING =
  /\b(done|all set|sorted|booked( you| him| her| them| in)?|i'?m (booking|setting|moving|marking|adding|logging|making|creating|putting|sending|cancelling|scheduling)|i'?ve (booked|set|added|made|moved|marked|logged|created|put|sent|cancelled|scheduled|noted)|i'?ll (book|set|add|make|move|mark|log|create|put|send|cancel|schedule|remind)|(reminder|task|note|booking|job) (is )?(set|made|added|created|saved|booked)|has been (booked|added|set|made|created|moved|saved))\b/i;

/** Whether words claim a change with nothing drafted to show for it. */
export function claimsDoing(words: string): boolean {
  return words
    .split(/(?<=[.!?])\s+/)
    .some((s) => !s.trim().endsWith("?") && DOING.test(s) && !/\b(can'?t|couldn'?t|won'?t|not|nothing|haven'?t|didn'?t|isn'?t)\b/i.test(s));
}

/* ── a card back from the phone ─────────────────────────────────────────
   Approve sends the card it shows, as the person may have changed it. It is
   read here as anything a caller could send: every field shaped and capped,
   and what it names (the job, the people) looked up again in the business
   before anything is written. */

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const UUID_RE = /^[0-9a-f-]{8,80}$/i;
const txt = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const opt = <K extends string, V>(k: K, v: V | "" | undefined | null): Partial<Record<K, V>> => (v === "" || v == null ? {} : ({ [k]: v } as Record<K, V>));

export function cardFrom(raw: unknown, depth = 0): Card | null {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  /* a new job's booking on it: a booking, one deep, with no job of its own (the new job is its job) */
  const thenCard = depth === 0 && r.kind === "new_job" && r.then ? cardFrom(r.then, 1) : null;
  const then = thenCard?.kind === "book" ? { ...thenCard, job: undefined } : null;
  const kind = r.kind;
  if (!(ACTION_KINDS as readonly unknown[]).includes(kind)) return null;
  const j = (r.job && typeof r.job === "object" ? r.job : null) as Record<string, unknown> | null;
  const job: CardJob | undefined =
    j && UUID_RE.test(txt(j.uuid, 80)) ? { uuid: txt(j.uuid, 80), number: txt(j.number, 20) || null, client: txt(j.client, 200) || null, address: txt(j.address, 300) || null } : undefined;
  const people = Array.isArray(r.people)
    ? r.people
        .slice(0, 8)
        .map((p) => (p && typeof p === "object" ? (p as Record<string, unknown>) : {}))
        .filter((p) => UUID_RE.test(txt(p.id, 80)))
        .map((p) => ({ id: txt(p.id, 80), name: txt(p.name, 120) }))
    : [];
  const day = txt(r.day, 10);
  const start = txt(r.start, 5);
  const minutes = typeof r.minutes === "number" && r.minutes > 0 && r.minutes <= 24 * 60 ? Math.round(r.minutes) : undefined;
  const items = Array.isArray(r.items)
    ? r.items.slice(0, 20).flatMap((i): UsedItem[] => {
        const o = (i && typeof i === "object" ? i : {}) as Record<string, unknown>;
        const what = txt(o.what, 200);
        const qty = typeof o.qty === "number" && o.qty > 0 && o.qty <= 9999 ? o.qty : null;
        const code = txt(o.code, 80);
        const choices = Array.isArray(o.choices)
          ? o.choices.slice(0, 4).flatMap((x): UsedChoice[] => {
              const ch = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
              return txt(ch.code, 80) && txt(ch.supplierKey, 80)
                ? [{ supplierKey: txt(ch.supplierKey, 80), code: txt(ch.code, 80), name: txt(ch.name, 200), hint: txt(ch.hint, 60), unit: txt(ch.unit, 10) || null }]
                : [];
            })
          : [];
        return what
          ? [
              {
                what,
                qty,
                unit: txt(o.unit, 20),
                ...opt("said", txt(o.said, 300)),
                ...(code && txt(o.supplierKey, 80) ? { supplierKey: txt(o.supplierKey, 80), code } : {}),
                ...(choices.length && !code ? { choices } : {}),
                ...(typeof o.already === "number" && o.already > 0 && o.already <= 100_000 ? { already: o.already } : {}),
                ...opt("group", txt(o.group, 60)),
              },
            ]
          : [];
      })
    : [];
  const c = (r.contact && typeof r.contact === "object" ? r.contact : null) as Record<string, unknown> | null;
  const ex = (r.existingClient && typeof r.existingClient === "object" ? r.existingClient : null) as Record<string, unknown> | null;
  /* a site is one of the client's (its uuid), or a new one (null) at the card's address */
  const si = (r.site && typeof r.site === "object" ? r.site : null) as Record<string, unknown> | null;
  const site =
    si && (si.uuid === null || UUID_RE.test(txt(si.uuid, 80)))
      ? { uuid: si.uuid === null ? null : txt(si.uuid, 80), name: txt(si.name, 200), address: txt(si.address, 300) || null }
      : null;
  if (day && !DAY_RE.test(day)) return null;
  if (start && !TIME_RE.test(start)) return null;
  const untilDay = txt(r.untilDay, 10);
  const fromDay = txt(r.fromDay, 10);
  const fromStart = txt(r.fromStart, 5);
  return {
    id: txt(r.id, 20) || "c1",
    kind: kind as ActionKind,
    ...opt("job", job),
    ...(people.length ? { people } : {}),
    ...opt("day", day),
    ...opt("start", start),
    ...opt("minutes", minutes),
    ...opt("untilDay", DAY_RE.test(untilDay) ? untilDay : ""),
    ...opt("fromDay", DAY_RE.test(fromDay) ? fromDay : ""),
    ...opt("fromStart", TIME_RE.test(fromStart) ? fromStart : ""),
    ...opt("text", txt(r.text, 4000)),
    ...opt("client", txt(r.client, 200)),
    ...opt("address", txt(r.address, 300)),
    ...(ex && UUID_RE.test(txt(ex.uuid, 80)) ? { existingClient: { uuid: txt(ex.uuid, 80), name: txt(ex.name, 200) } } : {}),
    ...(ex && UUID_RE.test(txt(ex.uuid, 80)) && site ? { site } : {}),
    ...opt("status", txt(r.status, 40)),
    ...(Array.isArray(r.useInstead)
      ? {
          useInstead: r.useInstead.slice(0, 4).flatMap((u) => {
            const o = (u && typeof u === "object" ? u : {}) as Record<string, unknown>;
            return UUID_RE.test(txt(o.uuid, 80)) ? [{ uuid: txt(o.uuid, 80), number: txt(o.number, 20) || null, client: txt(o.client, 200) || null, address: txt(o.address, 300) || null, status: txt(o.status, 40) || null }] : [];
          }),
        }
      : {}),
    ...(items.length ? { items } : {}),
    ...(c && txt(c.name, 120)
      ? { contact: { name: txt(c.name, 120), ...opt("phone", txt(c.phone, 40)), ...opt("email", txt(c.email, 200)), ...opt("role", txt(c.role, 60)) } }
      : {}),
    ...(then ? { then: { ...then, id: `${txt(r.id, 20) || "c1"}b` } } : {}),
    ...(kind === "quote_add" ? quoteOf(r.quote) : {}),
    notes: [],
  };
}

/** A quote card's options and prices, as a caller could send them: options a few small numbers, the rest shaped. */
function quoteOf(raw: unknown): { quote?: NonNullable<Card["quote"]> } {
  const q = (raw && typeof raw === "object" ? raw : null) as Record<string, unknown> | null;
  if (!q || !Array.isArray(q.options)) return {};
  const options = [...new Set(q.options.filter((o): o is number => Number.isInteger(o) && (o as number) >= 0 && (o as number) < 20))].slice(0, 4);
  if (!options.length) return {};
  const cents = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1e11 ? Math.round(v) : null);
  const names = Array.isArray(q.names) ? q.names.slice(0, 4).map((n) => txt(n, 120)) : [];
  const prices = Array.isArray(q.prices)
    ? q.prices.slice(0, 4).map((p) => {
        const o = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
        return { before: cents(o.before), after: cents(o.after) };
      })
    : [];
  const sentAt = txt(q.sentAt, 40);
  return { quote: { options, names, prices, sentAt: sentAt && Number.isFinite(Date.parse(sentAt)) ? sentAt : null } };
}
