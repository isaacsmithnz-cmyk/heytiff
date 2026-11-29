import "server-only";
import { randomUUID } from "node:crypto";
import { addLine, changeLine, readLines, removeLine, undoChange } from "./lines-server";
import { changeChoices, readByHand } from "./lines-job-server";
import {
  addAlt,
  addChoice,
  approvalTimes,
  asBuiltWords,
  choiceKey,
  dropAlt,
  dropChoice,
  edited,
  keptLine,
  MAX_ALT_LINES,
  MAX_CHOICE_NAME,
  putInPrice,
  renameChoice,
  rowsOf,
  type QuoteChoice,
} from "./choices";
import type { LineFields, QuoteLine } from "./lines";
import { approvalStands } from "./lines-proposal";

/* A QUOTE'S CHOICES, CHANGED (choices.ts says what a choice is; Isaac, 29
   November 2026: "Yes, build it"). Each change to the rows goes through the
   quote's own add, change and remove, so the quote's history keeps every
   line that went in or came out and its Undo works as it does for any
   line; then the choice itself is written against the draft as it stands.
   A press made on an old copy is refused, and what it had done to the rows
   is undone, so the rows and the choice never disagree. A press made twice
   does nothing the second time. Service role, by org; the route gates. */

export type ChoiceResult = { ok: true; changeIds: number[] } | { ok: false; reason: string; stale?: true };

const said = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, MAX_CHOICE_NAME) : "");
const idsOf = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && /^[\w-]{1,60}$/.test(x)))] : []);
const indexOf = (v: unknown): number => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : -1);
const nameOf = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

const fieldsOf = (l: QuoteLine): LineFields => keptLine(l)!;
const no = (reason: string, stale = false): ChoiceResult => ({ ok: false, reason, ...(stale ? { stale: true as const } : {}) });
const GONE = "That choice isn't on the quote any more. It's been reloaded.";
const MOVED = "Someone changed that choice just now. It's been reloaded.";

/** The rows' changes so far, undone newest first: a press that couldn't
    finish leaves the quote as it found it. */
async function rollBack(orgId: string, jobUuid: string, done: readonly number[], by: string) {
  for (const id of [...done].reverse()) await undoChange(orgId, jobUuid, id, by).catch(() => null);
}

/** Rows tagged into a choice, or out of it (`key` null), each a change in
    the quote's history; the first that can't be changed undoes the rest. */
async function tag(orgId: string, jobUuid: string, rows: readonly QuoteLine[], key: string | null, why: string, by: string, done: number[]): Promise<ChoiceResult | null> {
  for (const l of rows) {
    const r = await changeLine(orgId, jobUuid, l.id, l.version, { choice: key }, by, why);
    if (!r.ok) {
      await rollBack(orgId, jobUuid, done, by);
      return no(r.reason, r.stale);
    }
    if (r.changeId != null) done.push(r.changeId);
  }
  return null;
}

/** One choice op, as the route names it (route.ts lists their shapes). */
export async function choiceOp(orgId: string, jobUuid: string, op: string, body: Record<string, unknown>, by: string): Promise<ChoiceResult> {
  const [lines, byHand] = await Promise.all([readLines(orgId, jobUuid), readByHand(orgId, jobUuid)]);
  const choices = byHand.choices ?? [];
  const known = new Set(choices.map((c) => c.key));
  const key = typeof body.key === "string" ? body.key : "";
  const c: QuoteChoice | undefined = choices.find((x) => x.key === key);
  const done: number[] = [];
  /* the choice written; refused, the rows go back as they were */
  const write = async (change: Parameters<typeof changeChoices>[3]): Promise<ChoiceResult> => {
    const saved = await changeChoices(orgId, jobUuid, by, change);
    if (saved.ok) return { ok: true, changeIds: done };
    await rollBack(orgId, jobUuid, done, by);
    return no(saved.reason, "stale" in saved && !!saved.stale);
  };

  switch (op) {
    /* {option, name, inName, lineIds}: a choice made of the lines ticked */
    case "choice-add": {
      const option = typeof body.option === "number" ? Math.max(0, Math.min(19, Math.round(body.option))) : 0;
      const name = said(body.name);
      const inName = said(body.inName);
      if (!name || !inName) return no("A choice needs its name, and a name for what's in the price.");
      const ids = idsOf(body.lineIds);
      if (ids.length > MAX_ALT_LINES) return no(`An alternative holds ${MAX_ALT_LINES} lines at most.`);
      const mine = lines.filter((l) => l.optionIndex === option);
      const picked = ids.map((id) => mine.find((l) => l.id === id));
      if (picked.some((l) => !l)) return no("A line you ticked isn't on this option any more. It's been reloaded.", true);
      /* pressed twice: the choice is there, holding these lines */
      const twin = choices.find((x) => x.option === option && x.name.toLowerCase() === name.toLowerCase());
      if (twin) return sameSet(rowsOf(mine, twin).map((l) => l.id), ids) ? { ok: true, changeIds: [] } : no("There's a choice of that name on this option already.");
      const taken = picked.find((l) => l!.choice && known.has(l!.choice));
      if (taken) return no(`${taken.name} is in the ${choices.find((x) => x.key === taken.choice)!.name} choice already.`);
      const fresh = choiceKey(name, [...known], randomUUID().replace(/-/g, ""));
      const failed = await tag(orgId, jobUuid, picked as QuoteLine[], fresh, `In the ${name} choice`, by, done);
      if (failed) return failed;
      return write((all) => addChoice(all, { key: fresh, name, option, inName }));
    }

    /* {key, lineIds}: which rows are the alternative in the price */
    case "choice-lines": {
      if (!c) return no(GONE, true);
      const ids = idsOf(body.lineIds);
      if (ids.length > MAX_ALT_LINES) return no(`An alternative holds ${MAX_ALT_LINES} lines at most.`);
      const mine = lines.filter((l) => l.optionIndex === c.option);
      const picked = ids.map((id) => mine.find((l) => l.id === id));
      if (picked.some((l) => !l)) return no("A line you ticked isn't on this option any more. It's been reloaded.", true);
      const taken = picked.find((l) => l!.choice && l!.choice !== key && known.has(l!.choice));
      if (taken) return no(`${taken.name} is in the ${choices.find((x) => x.key === taken.choice)!.name} choice already.`);
      const on = (picked as QuoteLine[]).filter((l) => l.choice !== key);
      const off = rowsOf(mine, c).filter((l) => !ids.includes(l.id));
      const a = (await tag(orgId, jobUuid, on, key, `In the ${c.name} choice`, by, done)) ?? (await tag(orgId, jobUuid, off, null, `Out of the ${c.name} choice`, by, done));
      return a ?? { ok: true, changeIds: done };
    }

    /* {key, name}: another alternative, a copy of the one in the price, out of it */
    case "choice-alt": {
      if (!c) return no(GONE, true);
      const name = said(body.name);
      if (!name) return no("An alternative needs a name.");
      return write((all) => edited(all, addAlt(all, key, name, rowsOf(lines, c).map(fieldsOf)), key, new Date().toISOString()));
    }

    /* {key, alt, altName?}: alternative `alt` in the price, its lines the rows */
    case "choice-price": {
      if (!c) return no(GONE, true);
      const alt = indexOf(body.alt);
      const altName = nameOf(body.altName);
      if (alt >= c.alts.length || alt < 0 || (altName != null && c.alts[alt]!.name !== altName)) return no(MOVED, true);
      /* pressed twice: it's in the price already */
      if (alt === c.inPrice) return { ok: true, changeIds: [] };
      /* ACCEPTED, IT STAYS AS IT IS: a change to an accepted option is a
         variation (startVersion refuses one, Update quote starts one, and
         its materials and tasks went onto the job as it was accepted), so
         the customer's pick is changed by taking their yes back first */
      if (byHand.accepted.includes(c.option)) {
        const built = asBuiltWords(choices, c.option);
        const several = lines.some((l) => l.optionIndex !== c.option);
        return no(`${several ? `Option ${c.option + 1}` : "The quote"} is accepted${built ? ` as built: ${built}` : ""}. To change what's in the price, Undo Customer accepted first; a change after it's accepted is a variation.`);
      }
      /* an approval standing now stands through the swap: the rows it puts
         in are kept on the choice, and count as changes only once changed
         (approvalTimes). With none standing, there's nothing to keep. */
      const stood = !!byHand.proposal && approvalStands(byHand.proposal, approvalTimes(lines, choices));
      const from = c.inPrice;
      const old = rowsOf(lines, c);
      const why = `${c.name}: ${c.alts[alt]!.name} in the price`;
      const added: string[] = [];
      for (const f of c.alts[alt]!.lines ?? []) {
        const r = await addLine(orgId, jobUuid, { ...f, optionIndex: c.option, choice: key }, by, why);
        if (!r.ok) {
          await rollBack(orgId, jobUuid, done, by);
          return no(r.reason, r.stale);
        }
        if (r.changeId != null) done.push(r.changeId);
        if (r.line) added.push(r.line.id);
      }
      for (const l of old) {
        const r = await removeLine(orgId, jobUuid, l.id, l.version, by, why);
        if (!r.ok) {
          await rollBack(orgId, jobUuid, done, by);
          return no(r.reason, r.stale);
        }
        if (r.changeId != null) done.push(r.changeId);
      }
      const swapped = stood && added.length ? { ids: added, at: new Date().toISOString() } : null;
      return write((all) => putInPrice(all, key, alt, from, old.map(fieldsOf), c.alts[alt]!.name, swapped));
    }

    /* {key, alt?, altName?, name}: the choice renamed, or one of its alternatives */
    case "choice-name": {
      if (!c) return no(GONE, true);
      const name = said(body.name);
      if (!name) return no("A choice and each of its alternatives need a name.");
      const alt = body.alt == null ? null : indexOf(body.alt);
      return write((all) => edited(all, renameChoice(all, key, alt, name, nameOf(body.altName)), key, new Date().toISOString()));
    }

    /* {key}: the choice taken off; the build keeps what's in the price */
    case "choice-remove": {
      const rows = lines.filter((l) => l.choice === key && key);
      const failed = await tag(orgId, jobUuid, rows, null, `Out of the ${c?.name ?? "removed"} choice`, by, done);
      if (failed) return failed;
      if (!c) return { ok: true, changeIds: done };
      return write((all) => dropChoice(all, key));
    }

    /* {key, alt, altName?}: an alternative taken off, never the one in the price */
    case "choice-alt-remove": {
      if (!c) return { ok: true, changeIds: [] };
      const alt = indexOf(body.alt);
      return write((all) => edited(all, dropAlt(all, key, alt, nameOf(body.altName)), key, new Date().toISOString()));
    }
  }
  return no("Not something a quote's choices can do.");
}
