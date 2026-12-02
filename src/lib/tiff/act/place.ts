/* WHERE A JOB IS, AS SAID — pure.

   An address said out loud and heard by a phone is rarely written the way
   ServiceM8 keeps it: "Unit 2 of 26, Kaggon Street, Lorrem Vale" is 2/26
   Kudgong St, Loremvale (the shape of a real miss, Isaac, 26 November 2026). lib/address/street decides
   when two WRITTEN addresses are one place, exactly; this reads a said one
   leniently and says how alike it is to a kept one, 0 to 1: the number has
   to be right (a different number is a different house), a unit said has to
   be the unit, and the street's and suburb's names may be heard a little
   wrong, the more so when the other agrees. */

import { streetOf, suburbOf } from "@/lib/address/street";
import { plain, wordAlike } from "./sounds";

/** A street's type words, long and short. */
const TYPE_WORDS = new Set([
  "street", "st", "str", "road", "rd", "avenue", "ave", "av", "parade", "pde", "place", "pl", "drive", "dr", "crescent", "cres", "cr",
  "lane", "ln", "terrace", "tce", "highway", "hwy", "close", "cl", "court", "ct", "crt", "boulevard", "boulevarde", "bvd", "blvd",
  "circuit", "cct", "grove", "gr", "square", "sq", "esplanade", "esp", "promenade", "prom", "circle", "cir", "parkway", "pwy", "way",
  "walk", "rise", "row", "mews",
]);
const STATES = new Set(["nsw", "vic", "qld", "sa", "wa", "tas", "nt", "act", "australia"]);
const FILLER = new Set(["the", "at", "on", "in", "job", "site", "house", "place", "number", "no", "unit", "apartment", "apt", "flat", "shop", "suite", "level"]);

export type SaidPlace = {
  unit: string;
  number: string;
  /** The street's name, its words: "kudgong", "the ridge". */
  street: string;
  suburb: string;
  /** Words said with no number or street type to place them: a street's
      name or a suburb, either ("Lorem", "Loremvale"). */
  loose: string;
};

/** A place as said, read leniently. Null when it holds no words to look by. */
export function saidPlace(said: string | null | undefined): SaidPlace | null {
  let t = plain(said);
  const raw = (said ?? "").toLowerCase();
  let unit = "";
  let number = "";
  /* "Unit 2 of 26 Lorem St", "Unit 2, 26 Lorem St", "2/26 Lorem St" */
  const spoken = t.match(/\b(?:unit|apartment|apt|flat|suite|shop|u)\s*(\d+[a-z]?)\s+(?:of\s+)?(\d+[a-z]?)\b(?=\s+[a-z])/);
  const written = raw.match(/(\d+[a-z]?)\s*\/\s*(\d+[a-z]?)/);
  if (spoken) {
    unit = spoken[1]!;
    number = spoken[2]!;
    t = t.replace(spoken[0], number);
  } else if (written) {
    unit = written[1]!;
    number = written[2]!;
    t = t.replace(new RegExp(`\\b${unit} ${number}\\b`), number);
  }
  const words = t.split(" ").filter(Boolean);
  const numAt = words.findIndex((w) => /^\d+[a-z]?$/.test(w) && !/^\d{4}$/.test(w));
  if (numAt >= 0 && !number) number = words[numAt]!;
  const from = numAt >= 0 ? numAt + 1 : 0;
  const typeAt = words.findIndex((w, i) => i > from && TYPE_WORDS.has(w));
  const keep = (ws: string[]) => ws.filter((w) => !FILLER.has(w) && !STATES.has(w) && !/^\d+[a-z]?$/.test(w));
  let street = "";
  let suburb = "";
  let loose = "";
  if (typeAt > 0) {
    street = keep(words.slice(from, typeAt)).join(" ");
    suburb = keep(words.slice(typeAt + 1)).join(" ");
  } else if (numAt >= 0) {
    /* "26 Kudgong Loremvale": the first word after the number is the street's */
    const after = keep(words.slice(from));
    street = after[0] ?? "";
    suburb = after.slice(1).join(" ");
  } else {
    loose = keep(words).join(" ");
  }
  if (!number && !street && !suburb && !loose) return null;
  return { unit, number, street, suburb, loose };
}

/** How alike two names of a few words are: their words joined, and word by word. */
function namesAlike(a: string, b: string): number {
  if (!a || !b) return 0;
  const ja = a.replace(/ /g, "");
  const jb = b.replace(/ /g, "");
  if (ja === jb) return 1;
  const whole = wordAlike(ja, jb);
  const aw = a.split(" ");
  const bw = b.split(" ");
  const each = bw.length === aw.length ? Math.min(...aw.map((w, i) => wordAlike(w, bw[i]!))) : 0;
  return Math.max(whole, each);
}

/** A kept address read: its unit, number, street name and suburb. */
export type KeptPlace = { unit: string; number: string; street: string; suburb: string };

export function keptPlace(address: string | null | undefined): KeptPlace | null {
  const s = streetOf(address);
  const suburb = suburbOf(address);
  if (!s && !suburb) return null;
  return { unit: s?.unit ?? "", number: (s?.number ?? "").replace(/-.*/, ""), street: s?.name ?? "", suburb };
}

/** How alike a said place is to a kept address, 0 to 1 (see the file's head). */
export function placeAlike(said: SaidPlace, kept: KeptPlace | null): number {
  if (!kept) return 0;
  const street = namesAlike(said.street, kept.street);
  const suburb = namesAlike(said.suburb, kept.suburb);
  if (said.loose) {
    const asStreet = namesAlike(said.loose, kept.street);
    const asSuburb = namesAlike(said.loose, kept.suburb);
    if (asStreet >= 0.85) return 0.7;
    if (asSuburb >= 0.85) return 0.45;
    return 0;
  }
  if (said.number) {
    if (!kept.number || said.number.replace(/[a-z]$/, "") !== kept.number.replace(/[a-z]$/, "")) return 0;
    if (said.number !== kept.number && /[a-z]$/.test(said.number) && /[a-z]$/.test(kept.number)) return 0;
    let unitBy = 1;
    if (said.unit && kept.unit && said.unit !== kept.unit) return 0;
    if (said.unit && !kept.unit) unitBy = 0.75;
    if (!said.unit && kept.unit) unitBy = 0.85;
    let v = 0;
    if (street >= 0.85) v = said.suburb ? (suburb >= 0.7 ? 1 : 0.8) : 0.95;
    else if (street >= 0.5 && suburb >= 0.85) v = 0.85;
    else if (!said.street && suburb >= 0.85) v = 0.6;
    return v * unitBy;
  }
  if (said.street && street >= 0.85) return said.suburb ? (suburb >= 0.7 ? 0.85 : 0.4) : 0.75;
  if (!said.street && said.suburb && suburb >= 0.85) return 0.45;
  return 0;
}
