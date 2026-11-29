import type { FinePrint } from "@/lib/jobs/supplied-scope";

/* ASKED FOR, AND WHAT COVERS IT (join 3, slice 3; Isaac, 29 November 2026:
   "Yes, build it" to https://claude.ai/artifact/VgSpkqaXqanqa159Az1E7y,
   board 4). The builder's set's fine print, every line of it, traced to the
   quote: priced by a line, said in the proposal, or neither. Tiff's check
   before Mark ready to send reads it beside the quote, so tracing it costs
   no read of its own; what she finds is kept with the check, and the job's
   Asked for shows it as of that check. A line neither covers is a finding
   of hers as well. Pure. */

export type CoverState = "priced" | "said" | "missing";
export type Cover = { n: number; state: CoverState; by: string };

export const COVERS_SCHEMA = {
  type: "array",
  items: {
    type: "object",
    additionalProperties: false,
    required: ["n", "state", "by"],
    properties: {
      n: {
        type: "integer",
        description: "The requirement's number, as listed",
      },
      state: { type: "string", enum: ["priced", "said", "missing"] },
      by: {
        type: "string",
        description:
          'What covers it, a few words: "9 exhaust fans", "Designed to AS1668.2-2012"; "" when missing',
      },
    },
  },
} as const;

/** The requirements as Tiff reads them for the check, numbered from 1. */
export function requirementsWords(fine: readonly FinePrint[]): string {
  return fine.length
    ? `## What the builder's set asks for, numbered\n${fine.map((f, i) => `${i + 1}. ${f.text}${f.from ? ` (${f.from})` : ""}`).join("\n")}`
    : "";
}

/** What she's asked to do with them. */
export const COVERS_RULE =
  '- "covers": one entry for each requirement numbered under What the builder\'s set asks for, and none when there are none: "priced" where a line prices it, "said" where only the proposal\'s words say it, "missing" where neither does. "by" says what covers it in a few words (the line\'s name, or the proposal\'s words), "" when missing. A requirement that\'s missing is a "mismatch" finding too, unless it\'s plainly another trade\'s.';

const text = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Her covers, or the check's kept ones, made safe: one each at most, only for requirements there are. */
export function coversOf(raw: unknown, count: number): Cover[] {
  const seen = new Set<number>();
  return (Array.isArray(raw) ? raw : [])
    .map((x) => {
      const o =
        x && typeof x === "object" ? (x as Record<string, unknown>) : {};
      const n = typeof o.n === "number" && Number.isInteger(o.n) ? o.n : 0;
      const state =
        o.state === "priced" || o.state === "said" || o.state === "missing"
          ? o.state
          : null;
      if (n < 1 || n > count || !state || seen.has(n)) return null;
      seen.add(n);
      return { n, state, by: text(o.by, 160) };
    })
    .filter((c): c is Cover => c !== null)
    .sort((a, b) => a.n - b.n);
}

/** Asked for, row by row: each requirement with what covers it as of the
    last check, or nothing yet; then what the set puts with others. */
export type AskedForRow = {
  text: string;
  from: string;
  state: CoverState | "notOurs" | null;
  by: string;
};
export function askedForRows(
  fine: readonly FinePrint[],
  notOurs: readonly string[],
  covers: readonly Cover[] | null,
): AskedForRow[] {
  const by = new Map((covers ?? []).map((c) => [c.n, c]));
  return [
    ...fine.map((f, i) => {
      const c = by.get(i + 1);
      return {
        text: f.text,
        from: f.from,
        state: c?.state ?? null,
        by: c?.by ?? "",
      };
    }),
    ...notOurs.map((t) => ({
      text: t,
      from: "",
      state: "notOurs" as const,
      by: "",
    })),
  ];
}
