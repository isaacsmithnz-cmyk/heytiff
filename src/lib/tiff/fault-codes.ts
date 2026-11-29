/* THE FAULT CODE ASKED ABOUT, IN THAT BRAND'S BOOKS, FIRST (Isaac, 30
   November 2026, a second test set: "Daikin RZA throwing U4, what's that?"
   was answered from Fujitsu and Mitsubishi pages, with "I couldn't find an
   RZA manual", though "Daikin RZA R32 Ducted" prints U4 on p. 257; "P2 on a
   Mitsubishi PEA" found no P2, though the PEA-M100-160HAA manual lists it;
   and Fujitsu's ARTG manuals were called Mitsubishi.)

   The library's search ORs a dozen words together (query-prep), so a page
   that says "sensor error" and "ducted" twenty times outscores the one page
   that says "U4" once. A code searched for with the words an error table
   uses beside it, and kept to the brand the question names, finds the table.
   Pure. */

/** The codes a fault question names, for any trade's gear: letters and
    digits ("U4", "E6", "F0021" on an inverter, "E9-02" with its sub-code), or
    digits alone where a fault word says so ("code 11" on a hot water unit,
    "fault 6840"). A refrigerant (R32, R410A), a model's own size ("SP140" in
    "PUMY-SP140") and a number with no fault word are not codes. */
export function faultCodes(text: string): string[] {
  const s = String(text ?? "");
  /* asked as a fault, not a model or a size */
  if (!/\b(error|errors|fault|faults|code|codes|alarm|alarms|warning|showing|throwing|flashing|blinking|beeping|mean|means|meaning|abnormal|abnormality|what'?s|what is|what does)\b/i.test(s)) return [];
  const out = new Set<string>();
  for (const m of s.matchAll(/(?<![\p{L}\p{N}\-/])([A-Za-z]{1,3})(\d{1,4})(?:\s?-\s?(\d{1,3}))?(?![\p{L}\p{N}.\-/])/gu)) {
    const [, said, digits, sub] = m;
    const letters = said!.toUpperCase();
    if (letters === "R" && digits!.length >= 2) continue; // R32, R22, R410A
    if (/^(KW|MM|CM|KG|HZ|AMP|AMPS|VAC)$/.test(letters)) continue;
    out.add(sub ? `${letters}${digits}-${sub.padStart(2, "0")}` : `${letters}${digits}`);
  }
  for (const m of s.matchAll(/\b(?:error|fault|code|alarm)\s*(?:code\s*)?(?:no\.?\s*|number\s*|#\s*)?(\d{1,4})(?![\p{L}\p{N}.])/giu)) out.add(m[1]!);
  return [...out];
}

/** The error-table query for the codes, in websearch syntax: each code beside
    a word a fault table prints with it. A sub-code is searched as its pair
    too ("E9-02" and "E9 02"). */
export function faultQuery(codes: readonly string[]): string {
  const words = ["error", "fault", "abnormality", "malfunction", "code", "alarm"];
  const atoms: string[] = [];
  for (const c of codes) {
    const forms = c.includes("-") ? [`"${c}"`, `"${c.replace("-", " ")}"`] : [c];
    for (const f of forms) for (const w of words) atoms.push(`${f} ${w}`);
  }
  return atoms.join(" OR ");
}

/* WHICH MAKER THE QUESTION MEANS, from the library's own manuals, never a
   list of ours: each company's library holds its own makers' books, so the
   words that name a maker are its manuals' makers ("Daikin", "Mitsubishi
   Electric", and "Mitsubishi" while no other maker starts so) and the range
   words of their titles ("RZA" in "Daikin RZA R32 Ducted", "ARTG" in a
   Fujitsu "ARTG45/54LHTA ... ducted service manual"). A word two makers'
   titles share names neither. */

export type BrandedDoc = { title: string; brand: string | null };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/* a title's range words: letters first, three or more of them, then anything
   ("RZA", "PEA", "ARTG45"), not a plain English word of the title */
const PLAIN = new Set(["service", "manual", "installation", "install", "ducted", "split", "wall", "outdoor", "indoor", "unit", "units", "data", "book", "guide", "series", "the", "and", "for", "with", "pocket", "diagnosis", "troubleshooting", "checks", "fault", "code", "codes", "list", "all", "products", "multi", "controller", "zone", "interface", "main", "engineering", "technical", "user", "operation", "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec", "new", "type", "model", "models", "remote", "how", "read", "sheet", "system", "systems", "error", "errors", "cassette", "ceiling", "floor", "high", "wall"]);
const rangeWords = (title: string): string[] =>
  norm(title)
    .split(" ")
    .map((w) => w.match(/^[a-z]{3,}/)?.[0] ?? "")
    .filter((w) => w && !PLAIN.has(w));

/** The words that name each maker in this library, and the maker each names. */
export function brandVocab(docs: readonly BrandedDoc[]): Map<string, string> {
  const owners = new Map<string, Set<string>>();
  const add = (word: string, brand: string) => {
    if (!word) return;
    const set = owners.get(word) ?? new Set<string>();
    set.add(brand);
    owners.set(word, set);
  };
  for (const d of docs) {
    const brand = d.brand?.trim();
    if (!brand) continue;
    add(norm(brand), brand);
    add(norm(brand).split(" ")[0]!, brand);
    for (const w of rangeWords(d.title)) if (!norm(brand).split(" ").includes(w)) add(w, brand);
  }
  const out = new Map<string, string>();
  for (const [word, set] of owners) {
    const brands = [...set];
    /* two makers with the same name are one maker said two ways */
    const one = new Set(brands.map((b) => norm(b)));
    if (one.size === 1) out.set(word, brands[0]!);
  }
  return out;
}

/** The one maker the question names, by this library's words, or null when it
    names none or several. A range word counts when a word of the question
    starts with it ("RZA60C2V1" is an RZA). */
export function brandAsked(text: string, vocab: ReadonlyMap<string, string>): string | null {
  const said = ` ${norm(text)} `;
  const words = norm(text).split(" ");
  const hits = new Set<string>();
  for (const [word, brand] of vocab) {
    const named = word.includes(" ") ? said.includes(` ${word} `) : words.some((w) => w === word || (word.length >= 3 && w.startsWith(word) && /\d/.test(w.slice(word.length))));
    if (named) hits.add(norm(brand));
  }
  if (hits.size !== 1) return null;
  const only = [...hits][0]!;
  return [...vocab.values()].find((b) => norm(b) === only) ?? null;
}

/** Whether a document's brand is the one asked: the same name, however it's
    cased or spaced ("Mitsubishi Electric", "mitsubishi-electric"). */
export function sameBrand(a: string | null | undefined, b: string | null | undefined): boolean {
  const n = (s: string | null | undefined) => String(s ?? "").toLowerCase().replace(/[^a-z]/g, "");
  return !!n(a) && n(a) === n(b);
}
