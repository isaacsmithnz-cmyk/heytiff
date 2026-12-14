import "server-only";

import { unstable_cache } from "next/cache";
import { getMoneyByMonth, getMoneyForDays } from "@/lib/integrations/xero-read";
import { dayWindows, weekWindows, yearCalls, type Money, type MoneyFacts } from "./money-periods";

/* HOME'S MONEY CARD, FROM XERO: server only.

   XERO'S LIMITS DECIDE THE SHAPE. 60 calls a minute and, on the starter tier,
   1,000 a day for a tenant (xero-read.ts). Home is opened many times a day by
   everyone in the office, so nothing here asks Xero on every open: each call
   is remembered per organisation, a finished year or week for a day, this
   year and this week for half an hour. Month, Quarter and Year together cost
   eight or nine calls when nothing is remembered (a call a calendar year
   back to the July before the oldest financial year shown, and three
   like-for-like windows); Week costs 28 and is asked for only when Week is pressed, three
   at a time, under Xero's limit of five at once.

   A call that fails is not remembered (it throws inside the cache), so the
   next open tries again; the card says what went wrong instead. */

const HOUR = 3600;

class XeroSaid extends Error {}

const cachedYear = unstable_cache(
  async (orgId: string, year: number, month: number) => {
    const r = await getMoneyByMonth(orgId, year, month);
    if (!r.ok) throw new XeroSaid(r.error);
    return r.data;
  },
  ["home-money-year"],
  { revalidate: HOUR / 2 }
);

const cachedOldYear = unstable_cache(
  async (orgId: string, year: number) => {
    const r = await getMoneyByMonth(orgId, year, 12);
    if (!r.ok) throw new XeroSaid(r.error);
    return r.data;
  },
  ["home-money-old-year"],
  { revalidate: 24 * HOUR }
);

const cachedDays = unstable_cache(
  async (orgId: string, from: string, to: string) => {
    const r = await getMoneyForDays(orgId, from, to);
    if (!r.ok) throw new XeroSaid(r.error);
    return r.data;
  },
  ["home-money-days"],
  { revalidate: HOUR / 2 }
);

const cachedOldDays = unstable_cache(
  async (orgId: string, from: string, to: string) => {
    const r = await getMoneyForDays(orgId, from, to);
    if (!r.ok) throw new XeroSaid(r.error);
    return r.data;
  },
  ["home-money-old-days"],
  { revalidate: 24 * HOUR }
);

export type MoneyRead = { ok: true; facts: MoneyFacts } | { ok: false; error: string };

const said = (e: unknown) => (e instanceof XeroSaid ? e.message : "Xero didn't answer. Try again in a moment.");

/** Month, Quarter and Year: every month back to the July before the oldest
    financial year shown, and the three like-for-like windows. */
export async function readMoney(orgId: string, today: string): Promise<MoneyRead> {
  try {
    const thisYear = Number(today.slice(0, 4));
    const years = await Promise.all(
      yearCalls(today).map(({ year, month }) =>
        year === thisYear ? cachedYear(orgId, year, month) : cachedOldYear(orgId, year)
      )
    );
    const months: Record<string, Money> = {};
    yearCalls(today).forEach(({ year, month }, i) => {
      // latest first; a header that named its month says which it is
      years[i].forEach((c, k) => {
        const key = c.month ?? `${year}-${String(month - k).padStart(2, "0")}`;
        if (key.startsWith(String(year))) months[key] = { income: c.income, profit: c.profit };
      });
    });
    const days: Record<string, Money> = {};
    const wins = dayWindows(today);
    const got = await Promise.all(wins.map((w) => cachedDays(orgId, w.from, w.to)));
    wins.forEach((w, i) => (days[w.key] = got[i]));
    return { ok: true, facts: { today, months, days } };
  } catch (e) {
    return { ok: false, error: said(e) };
  }
}

/** Week: the 26 weeks to this one, the week before them, and this week's
    days so far a week earlier, three calls at a time. */
export async function readMoneyWeeks(orgId: string, today: string): Promise<{ ok: true; weeks: Record<string, Money> } | { ok: false; error: string }> {
  try {
    const wins = weekWindows(today);
    const thisWeek = wins[wins.length - 2].key;
    const weeks: Record<string, Money> = {};
    for (let i = 0; i < wins.length; i += 3) {
      const batch = wins.slice(i, i + 3);
      const got = await Promise.all(
        batch.map((w) => (w.key === thisWeek || w.key === "week" ? cachedDays : cachedOldDays)(orgId, w.from, w.to))
      );
      batch.forEach((w, k) => (weeks[w.key] = got[k]));
    }
    return { ok: true, weeks };
  } catch (e) {
    return { ok: false, error: said(e) };
  }
}
