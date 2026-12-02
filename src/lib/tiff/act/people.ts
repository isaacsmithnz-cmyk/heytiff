/* WHO A NAME SAID IS, among the business's people — pure.

   "Me" is the person talking. "Alex L" is the Alex whose surname starts with
   L; "Alex" alone is Alex when there is one, and a question when there are
   two. A name the person is known by (a nickname kept on their card, or one
   learned) counts as their name. Someone who has left is found only when
   nobody still here answers. */

import { nameAlike, plain, wordAlike } from "./sounds";

export type TeamMember = { id: string; name: string; preferred: string | null; aliases: string[]; active: boolean };

export type PersonFound = { id: string; name: string; fit: number };

const ME = /^(me|i|myself|my|mine|us|self)$/;

/** How well a name said answers to one person, 0 to 1. */
export function personFit(said: string, m: TeamMember): number {
  const s = plain(said).split(" ").filter(Boolean);
  if (!s.length) return 0;
  const names = [m.name, ...(m.preferred ? [`${m.preferred} ${m.name.split(" ").slice(1).join(" ")}`, m.preferred] : []), ...m.aliases];
  let best = Math.max(...names.map((n) => nameAlike(said, n)));
  const parts = plain(m.name).split(" ");
  const first = parts[0] ?? "";
  const last = parts[parts.length - 1] ?? "";
  const firstLike = Math.max(wordAlike(s[0]!, first), m.preferred ? wordAlike(s[0]!, plain(m.preferred)) : 0);
  /* "Alex L": a first name and the surname's first letter or letters */
  if (s.length === 2 && firstLike >= 0.85 && s[1]!.length <= 3 && last.startsWith(s[1]!)) best = Math.max(best, 0.95);
  /* a first name alone */
  if (s.length === 1 && firstLike >= 0.85) best = Math.max(best, 0.8 * firstLike);
  return best;
}

/** The people a name said may be, best first: one clear one, or several to ask between. */
export function findPeople(team: readonly TeamMember[], said: string, speakerId: string | null): PersonFound[] {
  const w = plain(said);
  if (ME.test(w)) {
    const me = team.find((m) => m.id === speakerId);
    return me ? [{ id: me.id, name: me.name, fit: 1 }] : [];
  }
  const scored = team.map((m) => ({ m, fit: personFit(said, m) })).filter((x) => x.fit >= 0.6);
  const here = scored.filter((x) => x.m.active);
  const pool = here.length ? here : scored;
  pool.sort((a, b) => b.fit - a.fit);
  const top = pool[0]?.fit ?? 0;
  return pool.filter((x) => x.fit >= top - 0.05).slice(0, 4).map((x) => ({ id: x.m.id, name: x.m.name, fit: Math.round(x.fit * 100) / 100 }));
}
