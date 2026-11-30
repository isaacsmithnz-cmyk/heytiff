/* COMPANY CARDS, the pure half (docs/migrations/company_cards.sql): what a
   card is, what may be typed for one, and the words the phone shows. No
   server imports, so the tests and the phone's types read the same rules.

   THE LAST FOUR, AND NEVER MORE (Isaac, 30 November 2026: "not full infor
   just last 4 digits or something"). A box that gets more than four digits
   is refused with a sentence, never cut down to its last four: someone who
   typed a whole card number should be told it wasn't kept, not have part of
   it quietly saved. */

export const CARD_KINDS = ["fuel", "card", "account"] as const;
export type CardKind = (typeof CARD_KINDS)[number];

/** What each kind is called where it has no name of its own. */
export const KIND_WORD: Record<CardKind, string> = { fuel: "Fuel card", card: "Card", account: "Account" };

export type CardInput = {
  kind: CardKind;
  label: string;
  last4: string;
  usedFor: string | null;
  /** yyyy-mm-01, the month on the card */
  expiresOn: string | null;
  /** a staff card's id, or null for the whole team */
  holder: string | null;
};

export type CardInputResult = { ok: true; value: CardInput } | { ok: false; error: string; field: keyof CardInput };

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** "08/28", "8/2028" or "2028-08" as the month's first day; null for none, undefined for one that can't be read. */
export function parseCardMonth(v: unknown): string | null | undefined {
  const s = str(v);
  if (!s) return null;
  let m = /^(\d{1,2})\s*\/\s*(\d{2}|\d{4})$/.exec(s);
  if (m) {
    const month = Number(m[1]);
    const year = m[2]!.length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
    if (month < 1 || month > 12 || year < 2000 || year > 2100) return undefined;
    return `${year}-${String(month).padStart(2, "0")}-01`;
  }
  m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(s);
  if (m) {
    const month = Number(m[2]);
    if (month < 1 || month > 12) return undefined;
    return `${m[1]}-${m[2]}-01`;
  }
  return undefined;
}

/** A card as typed on the phone, or the box that's wrong and why. */
export function parseCardInput(body: unknown): CardInputResult {
  const b = (body ?? {}) as Record<string, unknown>;
  const kind = (CARD_KINDS as readonly string[]).includes(b.kind as string) ? (b.kind as CardKind) : "card";
  const label = str(b.label).replace(/\s+/g, " ");
  if (!label) return { ok: false, error: "Give the card a name, like Fuel card or Company Visa.", field: "label" };
  if (label.length > 60) return { ok: false, error: "Keep the name under 60 letters.", field: "label" };
  /* a name with a long run of digits in it is a card number in the wrong box */
  if (/\d{6,}/.test(label.replace(/[\s-]/g, ""))) return { ok: false, error: "Leave the card number out of its name. Only the last four digits are kept.", field: "label" };
  const digits = str(b.last4).replace(/[\s•·*-]/g, "");
  if (!/^\d+$/.test(digits)) return { ok: false, error: "Type the last four digits of the card.", field: "last4" };
  if (digits.length > 4) return { ok: false, error: "Only the last four digits. The whole number isn't kept, so it wasn't saved.", field: "last4" };
  if (digits.length < 4) return { ok: false, error: "Type all four of the last digits.", field: "last4" };
  const usedFor = str(b.usedFor).replace(/\s+/g, " ") || null;
  if (usedFor && usedFor.length > 80) return { ok: false, error: "Keep what it's for under 80 letters.", field: "usedFor" };
  if (usedFor && /\d{6,}/.test(usedFor.replace(/[\s-]/g, ""))) return { ok: false, error: "Leave card numbers out of what it's for.", field: "usedFor" };
  const expiresOn = parseCardMonth(b.expires);
  if (expiresOn === undefined) return { ok: false, error: "Type the month on the card, like 08/28.", field: "expiresOn" };
  const holder = str(b.holder) || null;
  return { ok: true, value: { kind, label, last4: digits, usedFor, expiresOn, holder } };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "August 2028" */
export function monthWords(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  return `${MONTHS[(m ?? 1) - 1] ?? ""} ${y}`;
}

/** "08/28", as the box shows it to edit. */
export function monthBox(iso: string | null): string {
  if (!iso) return "";
  const [y, m] = iso.split("-");
  return `${m}/${(y ?? "").slice(2)}`;
}

export type CardWord = { text: string; tone: "look" | "wrong" };

/** Lost first; then a card past its month, or in its last month. A card runs to the end of the month printed on it. */
export function cardWord(c: { status: string; expiresOn: string | null }, today: string): CardWord | null {
  if (c.status === "lost") return { text: "Lost", tone: "wrong" };
  if (!c.expiresOn) return null;
  const month = c.expiresOn.slice(0, 7);
  const now = today.slice(0, 7);
  if (month < now) return { text: "Expired", tone: "wrong" };
  if (month === now) return { text: "Expires this month", tone: "look" };
  return null;
}

/** "With you, for Van 2", "With Sam", "The whole team". */
export function holderLine(holderName: string | null, isMe: boolean, usedFor: string | null): string {
  const who = isMe ? "With you" : holderName ? `With ${holderName.split(" ")[0]}` : "The whole team";
  return usedFor ? `${who}, for ${usedFor}` : who;
}
