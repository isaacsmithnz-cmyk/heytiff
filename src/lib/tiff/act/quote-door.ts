import "server-only";

/* THE QUOTE'S FRONT DOOR FOR TIFF'S NEW BRAIN — one thin wrapper over the
   quote's own reads (lines-server, the price as quote-price-server works it
   out, what's been sent or taken from quote_drafts' byHand) and the price
   book's (what a book item costs the business), so the brain reads a quote
   the way the quote page does. */

import { supabaseAdmin } from "@/lib/supabase-server";
import { readLines } from "@/lib/quotes/lines-server";
import { byHandOf, optionNames } from "@/lib/quotes/lines-job";
import { priceLines } from "@/lib/quotes/lines-price";
import { buildSettingsOf } from "@/lib/quotes/build-settings";
import { readOrgDay } from "@/lib/quotes/org-day-server";
import { hourCostCentsOf } from "@/lib/quotes/org-day";
import { readQuoteSettings } from "@/lib/quotes/settings-query";
import { currentItemsByCode, readSuppliers } from "@/lib/quotes/price-book-server";
import { netCents, type Supplier } from "@/lib/quotes/price-book";
import { rollMetresOf } from "@/lib/quotes/components";
import type { QuoteLine } from "@/lib/quotes/lines";
import { linesAfter, type ThingToAdd } from "./quote-add";

export type QuoteNow = {
  lines: QuoteLine[];
  options: { index: number; name: string; incGstCents: number | null }[];
  /** when it went to the customer for real; null when it hasn't */
  sentAt: string | null;
  /** an option's been taken: a change now is a variation */
  accepted: boolean;
};

async function priced(orgId: string, jobUuid: string, lines: QuoteLine[], names: string[]): Promise<(number | null)[]> {
  const [settings, day] = await Promise.all([readQuoteSettings(orgId), readOrgDay(orgId, jobUuid)]);
  const built = buildSettingsOf(settings, day);
  if (!built.ok) return names.map(() => null);
  return priceLines(lines, names, built.settings, { pct: settings.profitTargetPct, labourCostCents: hourCostCentsOf(day) }).map((o) => o.build.incGstCents);
}

async function draftOf(orgId: string, jobUuid: string): Promise<unknown> {
  const { data } = await supabaseAdmin.from("quote_drafts").select("draft").eq("org_id", orgId).eq("sm8_job_uuid", jobUuid).maybeSingle();
  return (data as { draft: unknown } | null)?.draft ?? null;
}

/** The job's quote as it stands: its lines, its options and their prices, and whether it's gone out or been taken; null with no lines. */
export async function quoteNow(orgId: string, jobUuid: string): Promise<QuoteNow | null> {
  const [lines, draft] = await Promise.all([readLines(orgId, jobUuid), draftOf(orgId, jobUuid)]);
  if (!lines.length) return null;
  const byHand = byHandOf(draft);
  const names = optionNames(draft, byHand);
  const count = Math.max(names.length, ...lines.map((l) => l.optionIndex + 1));
  const allNames = Array.from({ length: count }, (_, i) => names[i] || `Option ${i + 1}`);
  const prices = await priced(orgId, jobUuid, lines, allNames).catch(() => allNames.map(() => null));
  return {
    lines,
    options: allNames.map((name, index) => ({ index, name, incGstCents: prices[index] ?? null })),
    sentAt: byHand.sent && !byHand.sent.trial ? byHand.sent.at : null,
    accepted: byHand.accepted.length > 0,
  };
}

/** What each book item costs the business, a metre for one sold by the coil when it's counted in metres. */
export async function bookCosts(orgId: string, things: readonly ThingToAdd[]): Promise<Map<string, number>> {
  const coded = things.filter((t): t is ThingToAdd & { code: string; supplierKey: string } => !!t.code && !!t.supplierKey);
  const out = new Map<string, number>();
  if (!coded.length) return out;
  const [items, suppliers] = await Promise.all([currentItemsByCode(orgId, coded.map((t) => t.code)), readSuppliers(orgId)]);
  for (const t of coded) {
    const item = items.find((i) => i.code === t.code && i.supplierKey === t.supplierKey);
    const s = suppliers.find((x) => x.key === t.supplierKey);
    if (!item || !s) continue;
    const each = netCents(s as unknown as Supplier, item.code, item.cents, item.net);
    const roll = t.unit === "m" ? rollMetresOf(item.name) : null;
    out.set(`${t.supplierKey}:${t.code}`, roll && roll > 1 ? Math.round((each / roll) * 10) / 10 : each);
  }
  return out;
}

/** Each option's price, inc GST, once the things are added to the options given. */
export async function priceAfter(orgId: string, jobUuid: string, now: QuoteNow, things: readonly (ThingToAdd & { qty: number })[], options: readonly number[]): Promise<(number | null)[]> {
  const costs = await bookCosts(orgId, things);
  const withCost = things.map((t) => ({ ...t, costCents: t.code ? (costs.get(`${t.supplierKey}:${t.code}`) ?? 0) : 0 }));
  const after = linesAfter(now.lines, withCost, options, (f) => ({
    ...f,
    position: 9999,
    sellCents: null,
    source: f.code ? "said" : "unknown",
    why: "",
    duct: false,
    visit: null,
    estimate: false,
    id: `new-${f.optionIndex}-${f.name}`,
    version: 0,
    updatedAt: "",
    updatedBy: "",
  }) as QuoteLine);
  return priced(orgId, jobUuid, after, now.options.map((o) => o.name));
}
