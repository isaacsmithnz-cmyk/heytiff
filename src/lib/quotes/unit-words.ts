import type { ByHand } from "./lines-job";
import { proposalOf, type LinesProposal } from "./lines-proposal";

/* THE WORDS FOLLOW THE UNITS (3615, 30 November 2026: the design's join put
   its 6.0 kW pair on the quote, and the Proposal still said "a Mitsubishi
   Electric 7.1 kW ducted system", "PEAD-M71" and "SUZ-M71" everywhere; Isaac:
   "this show be automatic"). When a unit on a quote becomes another, the
   words Tiff wrote about it say the new one: the model, as far as the words
   name it ("PEAD-M71" for "PEAD-M71JAADR1.TH" becomes "PEAD-M60"), and its
   size ("7.1 kW" becomes "6.0 kW"). Only her blocks of the Proposal and the
   option's name: a block a person typed is theirs, and is left as typed. A
   model or a size another unit of the option still has is left alone, so a
   multi's second 2.5 kW head keeps its words. No model is asked: it's a
   swap, and it's instant. Pure. */

/** A code in its groups: letters, digits, and what joins them. */
const groupsOf = (code: string) => code.match(/[A-Za-z]+|\d+|[^A-Za-z\d]/g) ?? [];

/** The words naming a model by its code, or by the start of it, with the
    same start of the new code in their place. A start is whole groups and
    holds a digit ("PEAD-M71"), so a bare "PEAD" is no model named. */
export function swapCode(text: string, from: string, to: string): string {
  const was = groupsOf(from.trim());
  const now = groupsOf(to.trim());
  if (!was.length || !now.length || from.trim().toUpperCase() === to.trim().toUpperCase()) return text;
  /* the starts of the old code, the longest first, each with the new code's start as long in groups */
  const starts: [string, string][] = [];
  for (let k = was.length; k >= 2; k--) {
    const head = was.slice(0, k);
    if (!head.some((g) => /\d/.test(g)) || /[^A-Za-z\d]/.test(head.at(-1)!)) continue;
    const said = head.join("");
    const put = now.slice(0, Math.min(k, now.length)).join("").replace(/[^A-Za-z\d]+$/, "");
    if (said.length >= 4 && put) starts.push([said, put]);
  }
  let out = text;
  for (const [said, put] of starts) {
    const esc = said.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    /* the start standing as a word of its own, not inside a longer code */
    out = out.replace(new RegExp(`(?<![A-Za-z\\d-])${esc}(?![A-Za-z\\d])`, "gi"), put);
  }
  return out;
}

/** "7.1 kW" as written, with the new size written the same way. */
export function swapKw(text: string, from: number, to: number): string {
  if (!(from > 0) || !(to > 0) || from === to) return text;
  const f = String(from);
  const fixed = from.toFixed(1);
  const forms = [...new Set([fixed, f])].map((s) => s.replace(".", "\\."));
  return text.replace(new RegExp(`(?<![\\d.])(${forms.join("|")})(\\s?)(kW|-kilowatt|\\s?kilowatt)`, "gi"), (_m, num: string, sp: string, unit: string) => {
    const decimals = num.includes(".") ? num.split(".")[1]!.length : 0;
    /* a whole size written bare ("6 kW") becoming one that isn't ("7.1 kW") */
    return `${to.toFixed(decimals === 0 && !Number.isInteger(to) ? 1 : decimals)}${sp}${unit}`;
  });
}

export type UnitSwap = { codes: [string, string][]; kws: [number, number][] };

const swapAll = (text: string, s: UnitSwap) => {
  let out = text;
  for (const [a, b] of s.codes) out = swapCode(out, a, b);
  for (const [a, b] of s.kws) out = swapKw(out, a, b);
  return out;
};

/** The Proposal's words for option `option` and the quote's own, and the
    option's name, with the unit swapped where Tiff wrote them. The blocks
    a person typed are left as typed. Null when nothing names the unit. */
export function followUnits(b: ByHand, option: number, s: UnitSwap, now: string): ByHand | null {
  if (!s.codes.length && !s.kws.length) return null;
  const p = b.proposal;
  const hers = (key: string) => !p?.typed.includes(key);
  let proposal: LinesProposal | null = p ?? null;
  if (p) {
    const o = p.options[option];
    const next = proposalOf({
      ...p,
      title: hers("title") ? swapAll(p.title, s) : p.title,
      intro: hers("intro") ? swapAll(p.intro, s) : p.intro,
      options: p.options.map((x, i) =>
        i !== option || !o
          ? x
          : {
              summary: hers(`summary-${i}`) ? swapAll(x.summary, s) : x.summary,
              areas: hers(`work-${i}`) ? x.areas.map((a) => ({ name: swapAll(a.name, s), items: a.items.map((t) => swapAll(t, s)) })) : x.areas,
              included: hers(`included-${i}`) ? x.included.map((t) => swapAll(t, s)) : x.included,
            },
      ),
    });
    proposal = JSON.stringify(next) === JSON.stringify(p) ? p : { ...next, updatedAt: now };
  }
  const names = b.names.map((n, i) => (i === option ? swapAll(n, s) : n));
  const same = proposal === (p ?? null) && names.every((n, i) => n === b.names[i]);
  return same ? null : { ...b, names, ...(proposal ? { proposal } : {}) };
}
