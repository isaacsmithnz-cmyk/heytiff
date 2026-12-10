import "server-only";

import { supabaseAdmin } from "@/lib/supabase-server";
import { plusDays } from "@/lib/workboard/dates";
import { quotesWon, isStamp, type WonCandidate, type WonQuote } from "./quotes-won-plan";

/* QUOTES WON, read (lib/dashboard/quotes-won-plan says what counts): the
   jobs ServiceM8 made Work Orders in the last `days`, kept where a quote
   came first. */

const CHUNK = 100;

export async function readQuotesWon(orgId: string, today: string, days = 30): Promise<WonQuote[]> {
  const since = plusDays(today, -days);
  const { data, error } = await supabaseAdmin
    .from("sm8_jobs")
    .select("uuid, status, work_order_date, quote_date, quote_sent_stamp")
    .eq("org_id", orgId)
    .in("status", ["Work Order", "Completed"])
    .gte("work_order_date", since)
    .or("active.is.null,active.eq.1");
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as WonCandidate[];

  /* the ones ServiceM8 has no quote date for: did Tiff write one? */
  const ask = rows.filter((r) => !isStamp(r.quote_sent_stamp) && !isStamp(r.quote_date)).map((r) => r.uuid);
  const tiff = new Set<string>();
  for (let i = 0; i < ask.length; i += CHUNK) {
    const part = ask.slice(i, i + CHUNK);
    const { data: drafts } = await supabaseAdmin
      .from("quote_drafts")
      .select("sm8_job_uuid")
      .eq("org_id", orgId)
      .in("sm8_job_uuid", [...part, ...part.map((u) => u.toLowerCase()), ...part.map((u) => u.toUpperCase())]);
    for (const d of (drafts ?? []) as { sm8_job_uuid: string | null }[]) if (d.sm8_job_uuid) tiff.add(d.sm8_job_uuid.toLowerCase());
  }
  return quotesWon(rows, tiff, since);
}
