/* HOME'S MONEY CARD, THE PERIODS: pure, so the server knows which windows to
   ask Xero for and the card draws the same periods from what came back
   (Isaac, 10 December 2026, "Yes, build it" to the HeyTiff Home mock,
   https://claude.ai/artifact/TUJMwUrhpqMa3EoqDZ1Pi5).

   Four views, each a row of periods on a slider, the latest last:
   - Month: the 24 months to this one, each set beside the same month a year
     before.
   - Quarter: the 8 quarters to this one, each beside the same quarter a year
     before.
   - Year: the 4 years to this one, each beside the year before; the first
     year with any income is "the first year on record".
   - Week: the 26 weeks to this one, each beside the week before it. The mock
     set a week beside the same week last year; Xero's profit & loss has no
     weeks, so every week is a call of its own, and the year before would
     double them.
   A period still running (this week, month, quarter, year) is "so far" and is
   set beside the same days of the one before, like for like: this month's 1st
   to 10th beside last month's 1st to 10th, this year to 10 December beside
   last year to 10 December.

   Months come from Xero as whole calendar months (xero-read getMoneyByMonth),
   so quarters and years are sums of them; the like-for-like windows and the
   weeks are windows of days (getMoneyForDays). Dates are the workspace's own
   day, YYYY-MM-DD, never the server's clock. */

export type Money = { income: number; profit: number };
export type MoneyView = "week" | "month" | "quarter" | "year";
export const MONEY_VIEWS: { key: MoneyView; label: string }[] = [
  { key: "week", label: "Week" },
  { key: "month", label: "Month" },
  { key: "quarter", label: "Quarter" },
  { key: "year", label: "Year" },
];

export type MoneyPeriod = Money & {
  label: string;
  /** The slider's word under it. */
  short: string;
  partial: boolean;
  /** Under the label: "so far, to 10 Dec", or "21 working days". */
  sub: string;
  /** What it's set beside, or null where there's nothing to set it beside. */
  cmp: Money | null;
  /** "than November 2025"; with no cmp, what to say instead, or null. */
  cph: string | null;
};

/** What Xero answered, keyed so the periods can find it. */
export type MoneyFacts = {
  today: string;
  /** "2026-12" → that month (this one so far). */
  months: Record<string, Money>;
  /** The like-for-like windows of days, by `dayWindows` key. */
  days: Record<string, Money>;
};

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONF = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const at = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
const lastOf = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
const monthKey = (y: number, m0: number) => `${y}-${pad(m0 + 1)}`;
const dayWord = (d: Date) => `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;

/** Monday to Friday, both ends inclusive. Public holidays aren't taken off:
    the count says how many weekdays the period had, nothing more. */
export function workingDays(from: Date, to: Date): number {
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const w = d.getUTCDay();
    if (w !== 0 && w !== 6) n++;
  }
  return n;
}

/** The financial year a day is in, by the year it starts: July to June
    (Isaac, 10 December 2026: "we want the financial year, not the physical
    year or calendar year"). */
export function fyOf(today: string): number {
  const t = at(today);
  return t.getUTCMonth() >= 6 ? t.getUTCFullYear() : t.getUTCFullYear() - 1;
}
/** "2026–27" */
export const fyWords = (start: number) => `${start}–${String(start + 1).slice(2)}`;

/** The calls to make for Month, Quarter and Year: one per calendar year
    (through this month for this year), back to the July that begins the
    financial year before the oldest one shown, so every year shown has the
    one before it to be set beside. */
export function yearCalls(today: string): { year: number; month: number }[] {
  const t = at(today);
  const y = t.getUTCFullYear();
  const out: { year: number; month: number }[] = [];
  for (let year = fyOf(today) - 4; year <= y; year++) out.push({ year, month: year === y ? t.getUTCMonth() + 1 : 12 });
  return out;
}

/** The like-for-like windows the periods still running are set beside, as
    calls of their own: last month's first days, last quarter's, last year's
    to this date. A day past the end of a shorter month stops at its end. */
export function dayWindows(today: string): { key: string; from: string; to: string }[] {
  const t = at(today);
  const y = t.getUTCFullYear(), m0 = t.getUTCMonth(), d = t.getUTCDate();
  const pm = m0 === 0 ? { y: y - 1, m0: 11 } : { y, m0: m0 - 1 };
  const q0 = Math.floor(m0 / 3) * 3;
  const qStart = new Date(Date.UTC(y, q0, 1));
  const into = Math.round((t.getTime() - qStart.getTime()) / 86_400_000);
  const pq = q0 === 0 ? new Date(Date.UTC(y - 1, 9, 1)) : new Date(Date.UTC(y, q0 - 3, 1));
  return [
    { key: "month", from: ymd(new Date(Date.UTC(pm.y, pm.m0, 1))), to: ymd(new Date(Date.UTC(pm.y, pm.m0, Math.min(d, lastOf(pm.y, pm.m0))))) },
    { key: "quarter", from: ymd(pq), to: ymd(addDays(pq, into)) },
    { key: "year", from: `${fyOf(today) - 1}-07-01`, to: ymd(new Date(Date.UTC(y - 1, m0, Math.min(d, lastOf(y - 1, m0))))) },
  ];
}

/** The Mondays of the 26 weeks to this one, and the week before the first,
    each a window to ask for; and this week's days so far a week earlier. */
export function weekWindows(today: string): { key: string; from: string; to: string }[] {
  const t = at(today);
  const mon = addDays(t, -((t.getUTCDay() + 6) % 7));
  const out: { key: string; from: string; to: string }[] = [];
  for (let k = 26; k >= 0; k--) {
    const a = addDays(mon, -7 * k);
    out.push({ key: ymd(a), from: ymd(a), to: ymd(k === 0 ? t : addDays(a, 6)) });
  }
  out.push({ key: "week", from: ymd(addDays(mon, -7)), to: ymd(addDays(t, -7)) });
  return out;
}

const sum = (xs: (Money | undefined)[]): Money | null => {
  const have = xs.filter((x): x is Money => !!x);
  if (!have.length) return null;
  return have.reduce((a, x) => ({ income: a.income + x.income, profit: a.profit + x.profit }), { income: 0, profit: 0 });
};
const some = (m: Money | null): Money | null => (m && (m.income !== 0 || m.profit !== 0) ? m : null);

/** Leading periods with nothing on record are dropped (books not yet in
    Xero), keeping the latest whatever it holds. */
function trim(ps: MoneyPeriod[]): MoneyPeriod[] {
  const first = ps.findIndex((p) => p.income !== 0 || p.profit !== 0);
  return first < 0 ? ps.slice(-1) : ps.slice(Math.min(first, ps.length - 1));
}

export function moneyPeriods(view: Exclude<MoneyView, "week">, facts: MoneyFacts): MoneyPeriod[] {
  const t = at(facts.today);
  const y = t.getUTCFullYear(), m0 = t.getUTCMonth();
  const month = (yy: number, mm: number) => facts.months[monthKey(yy, mm)];
  const soFar = `so far, to ${dayWord(t)}`;
  const out: MoneyPeriod[] = [];

  if (view === "month") {
    for (let k = 23; k >= 0; k--) {
      const d = new Date(Date.UTC(y, m0 - k, 1));
      const yy = d.getUTCFullYear(), mm = d.getUTCMonth();
      const partial = k === 0;
      const own = month(yy, mm) ?? { income: 0, profit: 0 };
      const cmp = partial ? some(facts.days.month ?? null) : some(month(yy - 1, mm) ?? null);
      const pm = new Date(Date.UTC(yy, mm - 1, 1));
      out.push({
        ...own,
        label: `${MONF[mm]} ${yy}`,
        short: MON[mm] + (mm === 0 ? ` ${yy}` : ""),
        partial,
        sub: partial ? soFar : `${workingDays(d, new Date(Date.UTC(yy, mm, lastOf(yy, mm))))} working days`,
        cmp,
        cph: partial
          ? `than 1 to ${Math.min(t.getUTCDate(), lastOf(pm.getUTCFullYear(), pm.getUTCMonth()))} ${MONF[pm.getUTCMonth()]}`
          : `than ${MONF[mm]} ${yy - 1}`,
      });
    }
  }

  if (view === "quarter") {
    const q0 = Math.floor(m0 / 3);
    for (let k = 7; k >= 0; k--) {
      const qi = y * 4 + q0 - k, yy = Math.floor(qi / 4), q = qi % 4;
      const partial = k === 0;
      const months = (yr: number) => [0, 1, 2].map((i) => month(yr, q * 3 + i));
      const own = sum(months(yy)) ?? { income: 0, profit: 0 };
      const span = `${MON[q * 3]} to ${MON[q * 3 + 2]}`;
      const lw = dayWindows(facts.today)[1];
      out.push({
        ...own,
        label: `${span} ${yy}`,
        short: span + (q === 0 ? ` ${yy}` : ""),
        partial,
        sub: partial ? soFar : `${workingDays(new Date(Date.UTC(yy, q * 3, 1)), new Date(Date.UTC(yy, q * 3 + 3, 0)))} working days`,
        cmp: partial ? some(facts.days.quarter ?? null) : some(sum(months(yy - 1))),
        cph: partial ? `than ${dayWord(at(lw.from))} to ${dayWord(at(lw.to))}` : `than ${span} ${yy - 1}`,
      });
    }
  }

  if (view === "year") {
    /* financial years, July to June */
    const fyMonths = (fy: number) => Array.from({ length: 12 }, (_, i) => month(i < 6 ? fy : fy + 1, (i + 6) % 12));
    const fy0 = fyOf(facts.today);
    const lw = dayWindows(facts.today)[2];
    const [a, b] = [at(lw.from), at(lw.to)];
    const lastSoFar =
      a.getUTCFullYear() === b.getUTCFullYear()
        ? `${dayWord(a)} to ${dayWord(b)} ${b.getUTCFullYear()}`
        : `${dayWord(a)} ${a.getUTCFullYear()} to ${dayWord(b)} ${b.getUTCFullYear()}`;
    for (let k = 3; k >= 0; k--) {
      const fy = fy0 - k, partial = k === 0;
      const own = sum(fyMonths(fy)) ?? { income: 0, profit: 0 };
      const before = some(sum(fyMonths(fy - 1)));
      out.push({
        ...own,
        label: `${fyWords(fy)} financial year`,
        short: fyWords(fy),
        partial,
        sub: partial ? soFar : `${workingDays(new Date(Date.UTC(fy, 6, 1)), new Date(Date.UTC(fy + 1, 5, 30)))} working days`,
        cmp: partial ? some(facts.days.year ?? null) : before,
        cph: partial ? `than ${lastSoFar}` : `than ${fyWords(fy - 1)}`,
      });
    }
    // the first year with income has nothing before it to be set beside
    const tr = trim(out);
    if (tr.length && !tr[0].cmp) tr[0] = { ...tr[0], cph: "the first year on record" };
    return tr;
  }

  return trim(out);
}

/** The Week view, from `weekWindows`' answers keyed by Monday. */
export function weekPeriods(today: string, weeks: Record<string, Money>): MoneyPeriod[] {
  const t = at(today);
  const wins = weekWindows(today);
  const out: MoneyPeriod[] = [];
  for (let i = 1; i <= 26; i++) {
    const w = wins[i], before = wins[i - 1];
    const partial = i === 26;
    const a = at(w.from);
    const own = weeks[w.key] ?? { income: 0, profit: 0 };
    out.push({
      ...own,
      label: partial ? "This week" : `Week of ${dayWord(a)}`,
      short: dayWord(a),
      partial,
      sub: partial ? `so far, to ${dayWord(t)}` : `${workingDays(a, addDays(a, 6))} working days`,
      cmp: partial ? some(weeks.week ?? null) : some(weeks[before.key] ?? null),
      cph: partial
        ? t.getUTCDay() === 1
          ? "than Monday last week"
          : `than ${DOW[a.getUTCDay()]} to ${DOW[t.getUTCDay()]} last week`
        : "than the week before",
    });
  }
  return trim(out);
}

/** "12% more than November 2025", as words and which way it went. */
export function change(cur: number, base: number): { pct: number; way: "up" | "down" | "same" } {
  if (!base) return { pct: 0, way: "same" };
  /* set against the size of what it's beside, so a loss that shrinks reads as up */
  const pct = Math.round(((cur - base) / Math.abs(base)) * 100);
  return { pct: Math.abs(pct), way: pct > 0 ? "up" : pct < 0 ? "down" : "same" };
}
