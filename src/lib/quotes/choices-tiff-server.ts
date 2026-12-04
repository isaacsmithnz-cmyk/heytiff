import "server-only";
import { readLines, removeLine } from "./lines-server";
import { changeChoices, forgetLastOption, readByHand } from "./lines-job-server";
import { choiceOp } from "./choices-server";
import { addAlt, edited, keptLine, optionDiff, type QuoteChoice } from "./choices";
import type { LineFields } from "./lines";

/* TIFF MAKES A CHOICE (3607, 2 December 2026: four whole options where two
   choices would do; Isaac: "I thought we tidied this section up", then
   "Both"). Choices shipped for a person on the quote's page (#1777); she
   had no way to make one, and her rule said "each option is a whole job".
   Now she makes a choice on an option, from the option's lines that differ
   and the lines in their place, or from another option that's the same job
   but for a small change, which is then taken off. Every change to a row
   goes through the quote's own writers (choices-server.ts, lines-server.ts),
   so it's in Changes with Undo. Service role, by org; the route gates. */

export type Made = { ok: true; key: string; inPrice: string[]; alt: string[] } | { ok: false; reason: string };

/** The quote's options as it counts them: its lines, its names, its proposal's words. */
async function optionCount(orgId: string, jobUuid: string): Promise<number> {
  const [lines, b] = await Promise.all([readLines(orgId, jobUuid), readByHand(orgId, jobUuid)]);
  return Math.max(0, ...lines.map((l) => l.optionIndex + 1), b.names.length, b.proposal?.options.length ?? 0);
}

/** The last option taken off: every line, then its name and words. Only
    the last, so no other option's number moves; never an accepted one. */
export async function removeLastOption(orgId: string, jobUuid: string, option: number, why: string, by: string): Promise<{ ok: true; removed: number } | { ok: false; reason: string }> {
  const count = await optionCount(orgId, jobUuid);
  if (count <= 1) return { ok: false, reason: "The quote's only option can't be taken off." };
  if (option !== count - 1) return { ok: false, reason: `Only the last option, option ${count}, can be taken off: take off or make choices of the ones after option ${option + 1} first.` };
  const b = await readByHand(orgId, jobUuid);
  if (b.accepted.includes(option)) return { ok: false, reason: `Option ${option + 1} is accepted, so it stays.` };
  const mine = (await readLines(orgId, jobUuid)).filter((l) => l.optionIndex === option);
  for (const l of mine) {
    const r = await removeLine(orgId, jobUuid, l.id, l.version, by, why);
    if (!r.ok) return { ok: false, reason: r.reason };
  }
  const f = await forgetLastOption(orgId, jobUuid, option, by);
  return f.ok ? { ok: true, removed: mine.length } : { ok: false, reason: f.reason };
}

/** A choice on `option`: `lineIds` its rows that are the alternative in
    the price (`inName`; none where it adds nothing), `alt` the lines in
    their place as the other alternative (`altName`). */
export async function makeChoice(
  orgId: string,
  jobUuid: string,
  p: { option: number; name: string; inName: string; lineIds: string[]; altName: string; alt: readonly LineFields[] },
  by: string
): Promise<Made> {
  if (!p.altName.trim()) return { ok: false, reason: "Name the alternative out of the price." };
  if (p.lineIds.length === 0 && p.alt.length === 0) return { ok: false, reason: "A choice needs lines that differ: the ones in the price, or the ones in their place." };
  const made = await choiceOp(orgId, jobUuid, "choice-add", { option: p.option, name: p.name, inName: p.inName, lineIds: p.lineIds }, by);
  if (!made.ok) return made;
  const c = ((await readByHand(orgId, jobUuid)).choices ?? []).find((x: QuoteChoice) => x.option === p.option && x.name.toLowerCase() === p.name.trim().toLowerCase());
  if (!c) return { ok: false, reason: "The choice didn't save. Try again." };
  const alt = p.alt.map((f) => ({ ...keptLine({ ...f, optionIndex: p.option })! }));
  const saved = await changeChoices(orgId, jobUuid, by, (all) => edited(all, addAlt(all, c.key, p.altName, alt), c.key, new Date().toISOString()));
  if (!saved.ok) return { ok: false, reason: saved.reason };
  const lines = await readLines(orgId, jobUuid);
  return { ok: true, key: c.key, inPrice: lines.filter((l) => l.choice === c.key).map((l) => l.name), alt: alt.map((f) => f.name) };
}

/** Option `from`, the same job as `option` but for a small change, made a
    choice on `option` and taken off: what `option` has that `from` hasn't
    is the alternative in the price, what `from` has in its place the other.
    `from` must be the last option. */
export async function choiceFromOption(
  orgId: string,
  jobUuid: string,
  p: { option: number; from: number; name: string; inName: string; altName: string },
  by: string
): Promise<Made> {
  if (p.from === p.option) return { ok: false, reason: "Name two different options." };
  const count = await optionCount(orgId, jobUuid);
  if (p.from !== count - 1) return { ok: false, reason: `Only the last option, option ${count}, can be made a choice and taken off: start from the last.` };
  if ((await readByHand(orgId, jobUuid)).accepted.includes(p.from)) return { ok: false, reason: `Option ${p.from + 1} is accepted, so it stays.` };
  const lines = await readLines(orgId, jobUuid);
  const { only, extra } = optionDiff(
    lines.filter((l) => l.optionIndex === p.option),
    lines.filter((l) => l.optionIndex === p.from)
  );
  if (only.length === 0 && extra.length === 0) return { ok: false, reason: `Option ${p.from + 1} is the same as option ${p.option + 1}: take it off instead (remove_option).` };
  const inOther = only.find((l) => l.choice);
  if (inOther) return { ok: false, reason: `${inOther.name} is in a choice already, so this difference can't be told apart. Make this choice by its lines instead.` };
  const made = await makeChoice(orgId, jobUuid, { option: p.option, name: p.name, inName: p.inName, lineIds: only.map((l) => l.id), altName: p.altName, alt: extra }, by);
  if (!made.ok) return made;
  const gone = await removeLastOption(orgId, jobUuid, p.from, `Option ${p.from + 1} is now the ${p.name} choice on option ${p.option + 1}`, by);
  return gone.ok ? made : { ok: false, reason: `The choice is made, but option ${p.from + 1} couldn't be taken off: ${gone.reason}` };
}
