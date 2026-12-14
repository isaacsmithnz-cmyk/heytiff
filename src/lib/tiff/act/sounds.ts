/* HOW TWO NAMES SOUND ALIKE — pure, on both sides of the wire.

   Tiff's new brain finds jobs by what was SAID, and what was said reached her
   through a phone's speech-to-text (Isaac, 2 December 2026, a week of his asks
   checked against ServiceM8: a builder's name heard with an apostrophe, a
   client's surname run together and her first name said short, a street and
   suburb heard a vowel or two out). So a name is never matched whole or not at all: word by word, with
   spacing ("DuPont", "Du Pont"), a letter or two out ("Samanta"), the
   way it sounds ("Kudgong", "Koodgong"), and short forms of first names
   ("Sam"). Each comparison says HOW alike, 0 to 1, and the finder weighs it. */

import { editDistance } from "@/lib/workboard/note-job";

/** Lower case, accents gone, an apostrophe dropped ("Rivers's" is "riverss"),
    everything else that isn't a letter or digit a space. */
export function plain(s: string | null | undefined): string {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Short words that belong to the word after them in a surname: "Du Pont"
    is one name, "dupont", however it was spaced. */
const PARTICLES = new Set(["le", "la", "de", "da", "di", "du", "van", "von", "der", "den", "mc", "mac", "o", "del", "della"]);

/** Words a business name carries that say what it is, not who: they count
    towards a match but never make one alone ("Building" is half the builders
    in the book). */
export const GENERIC = new Set([
  "building", "builders", "builder", "build", "construction", "constructions", "construct", "group", "services", "service",
  "plumbing", "electrical", "air", "conditioning", "hvac", "property", "properties", "developments", "development",
  "projects", "project", "head", "office", "residence", "strata", "real", "estate", "management", "co", "company",
  "and", "the", "of", "home", "homes", "interiors", "design", "designs", "australia", "aust", "nsw", "sydney",
]);

/** Legal endings that are no part of a name. */
const LEGAL = new Set(["pty", "ltd", "limited", "inc", "llc", "plc", "trust", "trustee", "atf"]);

/** A name's words, particles joined to the word after, legal endings gone. */
export function nameWords(s: string | null | undefined): string[] {
  const raw = plain(s).split(" ").filter((w) => w && !LEGAL.has(w));
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const w = raw[i]!;
    if (PARTICLES.has(w) && i + 1 < raw.length) {
      out.push(w + raw[i + 1]!);
      i++;
    } else out.push(w);
  }
  return out;
}

/** How a word sounds, roughly: its first letter, then its consonants as they
    are said ("ph" is f, a soft c is s, "dg" is j), doubles as one. "Koodgong"
    and "Kudgong" sound the same; so do "Lorrem" and "Lorem". */
export function soundOf(word: string): string {
  let w = plain(word).replace(/[^a-z]/g, "");
  if (!w) return "";
  w = w
    .replace(/ph/g, "f")
    .replace(/ck/g, "k")
    .replace(/q/g, "k")
    .replace(/x/g, "ks")
    .replace(/z/g, "s")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/c/g, "k")
    .replace(/dg/g, "j")
    .replace(/wh/g, "w")
    .replace(/gh/g, "g")
    .replace(/th/g, "t");
  const first = w[0]!;
  const rest = w
    .slice(1)
    .replace(/[aeiouyhw]/g, "")
    .replace(/(.)\1+/g, "$1");
  return (first + rest).replace(/(.)\1+/g, "$1");
}

/** First names and the short forms they are said by. Each short form lists
    the names it stands for. */
const SHORT: Record<string, string[]> = {
  liz: ["elizabeth", "elisabeth", "eliza"], lizzie: ["elizabeth", "elisabeth"], beth: ["elizabeth", "elisabeth", "bethany"],
  betty: ["elizabeth", "elisabeth"], libby: ["elizabeth", "elisabeth"], eliza: ["elizabeth", "elisabeth"], elise: ["elisabeth", "elizabeth"],
  bob: ["robert"], rob: ["robert", "robin"], robbie: ["robert"], bill: ["william"], will: ["william"], billy: ["william"], liam: ["william"],
  jim: ["james"], jimmy: ["james"], jamie: ["james"], mike: ["michael"], mick: ["michael"], mikey: ["michael"],
  dave: ["david"], davo: ["david"], steve: ["steven", "stephen"], stevo: ["steven", "stephen"], tom: ["thomas"], tommy: ["thomas"],
  chris: ["christopher", "christine", "christina"], matt: ["matthew"], nick: ["nicholas"], nic: ["nicholas", "nicole"],
  dan: ["daniel", "daniela", "danielle"], danny: ["daniel"], sam: ["samuel", "samantha"], sammy: ["samuel", "samantha"],
  alex: ["alexander", "alexandra", "alexis"], al: ["alan", "allan", "albert", "alexander"], andy: ["andrew"], drew: ["andrew"],
  tony: ["anthony", "antonio"], ben: ["benjamin"], benny: ["benjamin"], joe: ["joseph"], joey: ["joseph"], jo: ["joanne", "joanna", "josephine"],
  pete: ["peter"], kate: ["katherine", "catherine", "kathryn"], katie: ["katherine", "catherine"], cathy: ["catherine"], kath: ["katherine", "kathryn"],
  jen: ["jennifer"], jenny: ["jennifer"], meg: ["megan", "margaret"], maggie: ["margaret"], peggy: ["margaret"], sue: ["susan", "suzanne"],
  sandy: ["sandra"], mandy: ["amanda"], pat: ["patrick", "patricia"], rick: ["richard"], ricky: ["richard"], dick: ["richard"], rich: ["richard"],
  ed: ["edward"], eddie: ["edward"], ted: ["edward"], fred: ["frederick"], greg: ["gregory"], jeff: ["jeffrey"], josh: ["joshua"],
  jon: ["jonathan"], johnny: ["john", "jonathan"], jack: ["john", "jackson"], ken: ["kenneth"], larry: ["lawrence"], len: ["leonard"],
  leo: ["leonardo", "leon", "leonard"], max: ["maxwell", "maximilian"], nate: ["nathan", "nathaniel"], phil: ["philip", "phillip"],
  ron: ["ronald"], russ: ["russell"], stu: ["stuart", "stewart"], tim: ["timothy"], vic: ["victor", "victoria"], zac: ["zachary"], zach: ["zachary"],
  abby: ["abigail"], becky: ["rebecca"], bec: ["rebecca"], cindy: ["cynthia"], debbie: ["deborah"], deb: ["deborah"], ellie: ["eleanor", "elena"],
  gabby: ["gabrielle", "gabriella"], jess: ["jessica"], jessie: ["jessica"], mel: ["melissa", "melanie"], nat: ["natalie", "natasha", "nathan"],
  nikki: ["nicole"], pam: ["pamela"], steph: ["stephanie"], tash: ["natasha"], tess: ["teresa", "theresa"], vicky: ["victoria"],
};

/** Whether one first name is said for another: "Sam" for Samantha. */
export function shortFor(said: string, kept: string): boolean {
  const s = plain(said);
  const k = plain(kept);
  return (SHORT[s] ?? []).includes(k) || (SHORT[k] ?? []).includes(s);
}

/** How alike two single words are, 0 to 1: 1 the same; 0.9 a letter out
    (two on a long word); 0.85 the same sound; 0.8 one said short for the
    other; 0.7 one the start of the other (three letters or more); else how
    far apart their sounds are, never above 0.65. */
export function wordAlike(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const long = Math.max(a.length, b.length);
  const allowed = long >= 9 ? 2 : long >= 5 ? 1 : 0;
  if (allowed && Math.abs(a.length - b.length) <= allowed && editDistance(a, b) <= allowed) return 0.9;
  const sa = soundOf(a);
  const sb = soundOf(b);
  if (sa.length >= 2 && sa === sb) return 0.85;
  if (shortFor(a, b)) return 0.8;
  const [short, longer] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length >= 3 && longer.startsWith(short) && /[a-z]/.test(short)) return 0.7;
  if (/\d/.test(a) || /\d/.test(b) || sa.length < 2 || sb.length < 2) return 0;
  const far = editDistance(sa, sb) / Math.max(sa.length, sb.length);
  const letters = editDistance(a, b) / long;
  return Math.max(0, Math.min(0.65, 1 - Math.min(far, letters) * 1.1));
}

/** How alike two names are, 0 to 1, word by word.

    Every word of the name in the book is looked for among the words said.
    All its words answering is a match as strong as its weakest word; its
    telling words all answering ("Dolor" of Dolor Developments) is a match a
    little weaker; a person's surname alone, with no other first name said
    against it, is 0.6; less than that is 0. Run together, the two names
    being one string a letter out ("riversbuilding") also counts. */
export function nameAlike(said: string | null | undefined, kept: string | null | undefined): number {
  const s = nameWords(said);
  const k = nameWords(kept);
  if (!s.length || !k.length) return 0;
  const joinedS = s.join("");
  const joinedK = k.join("");
  if (joinedS.length >= 3 && joinedS === joinedK) return 1;
  const long = Math.max(joinedS.length, joinedK.length);
  if (long >= 8 && Math.abs(joinedS.length - joinedK.length) <= 2 && editDistance(joinedS, joinedK) <= Math.floor(long / 8)) return 0.9;

  const used = new Set<number>();
  const best = k.map((kw) => {
    let top = 0;
    let at = -1;
    s.forEach((sw, i) => {
      if (used.has(i)) return;
      const v = wordAlike(sw, kw);
      if (v > top) [top, at] = [v, i];
    });
    if (top >= 0.7 && at >= 0) used.add(at);
    return top >= 0.7 ? top : 0;
  });
  const telling = k.map((w, i) => ({ w, v: best[i]!, generic: GENERIC.has(w) }));
  const tellingWords = telling.filter((t) => !t.generic);
  const saidLeft = s.filter((w, i) => !used.has(i) && !GENERIC.has(w));
  /* a name said that is mostly something else, its book name answering
     only loosely (by sound, said short, the start of a word), is another
     name: a kindergarten said as "Bill and Kath Early Learning" is neither
     a client kept as "William" (Bill is said for him) nor one kept as
     "Katherine" (bug 186, Isaac, 14 December 2026: a kindergarten's name
     answered to two people kept by a first name alone). Spelt the same, or
     a letter out, it still counts: "Sam Lorem" said is a client kept as "Sam". */
  const loose = (vs: number[]) => saidLeft.length >= vs.length && vs.some((v) => v < 0.9);
  /* a name of only generic words ("Air Group") needs every word said */
  if (!tellingWords.length) return best.every((v) => v > 0) && !saidLeft.length ? Math.min(...best) * 0.9 : 0;
  if (best.every((v) => v > 0)) return loose(best) ? 0 : Math.min(...best) * (saidLeft.length ? 0.85 : 1);
  if (tellingWords.every((t) => t.v > 0)) {
    const vs = tellingWords.map((t) => t.v);
    return loose(vs) ? 0 : Math.min(...vs) * (saidLeft.length ? 0.7 : 0.85);
  }
  /* a person by surname alone: "Du Pont" for Samantha Du Pont, unless
     another first name was said against it */
  const last = telling[telling.length - 1]!;
  if (k.length >= 2 && !last.generic && last.v >= 0.85 && last.w.length >= 4) {
    const otherSaid = saidLeft.length > 0;
    return otherSaid ? 0 : 0.6;
  }
  return 0;
}
