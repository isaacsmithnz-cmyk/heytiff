/* Income and profit before tax from a Xero profit & loss: pure, for Home's
   money card (Isaac, 10 December 2026, "Yes, build it" to the HeyTiff Home
   mock, https://claude.ai/artifact/TUJMwUrhpqMa3EoqDZ1Pi5).

   It reads the same report the Rate Calculator reads, under the scope the
   grant already carries (accounting.reports.profitandloss.read): no new
   permission. Where xero-pl.ts keeps only the overheads, this keeps two
   figures a column: what came in, and what was left of it before tax.

   WHAT COUNTS AS INCOME. The report's income section ("Income", "Trading
   Income", "Revenue", "Sales"), its Rows only, as xero-pl reads a section:
   a SummaryRow is the section's own total and would double it. Other income
   (interest, a grant, the sale of a ute) is left out: it is not work done,
   and a month that sold a ute would read as the best month of the year. It
   still sits in the profit, as Xero's Net Profit carries it.

   PROFIT BEFORE TAX. Xero's own Net Profit row, with any income tax line
   added back: Xero types Income Tax Expense as a plain expense, so its Net
   Profit is after tax wherever the books carry one (xero-pl.ts says the same
   of that account). Where a report has no Net Profit row it is worked out
   from the sections: income and other income, less everything that says
   "less", cost of sales and the expenses.

   COLUMNS. Asked for twelve months, the report answers the latest month
   FIRST, the comparatives to its right (xero-pl.ts, rowAmount). The header
   row's labels are read where they name a month, so the order is never
   assumed when it can be known. */

import { exclusionFor, parseAmount } from "./xero-pl";

export type MoneyColumn = {
  /** "2026-12" where the header named a month, else null. */
  month: string | null;
  income: number;
  /** Profit before tax. */
  profit: number;
};

type Cell = { value?: unknown };
type Row = { rowType?: unknown; title?: unknown; cells?: Cell[]; rows?: Row[] };

const norm = (v: unknown): string => (typeof v === "string" ? v.trim().toLowerCase() : "");
const amounts = (row: Row): number[] => (row.cells ?? []).slice(1).map((c) => parseAmount(c?.value));
const add = (into: number[], from: number[], sign = 1) =>
  from.forEach((v, i) => {
    into[i] = (into[i] ?? 0) + sign * v;
  });

/** The sales section, under any of the usual names; never other income. */
export function isIncomeSection(title: string): boolean {
  const t = norm(title);
  if (!t || t.includes("other income") || t.includes("expense") || t.includes("cost of")) return false;
  return /\b(income|revenue|sales)\b/.test(t) && !t.startsWith("less");
}

const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "Dec 2026", "Dec-26", "31 Dec 26", "December 2026" → "2026-12"; null when
    the label names no month and year. */
export function monthOfLabel(label: unknown): string | null {
  const s = norm(label);
  const m = /([a-z]{3})[a-z]*[\s-]+(\d{2}|\d{4})\b/.exec(s);
  if (!m) return null;
  const mi = MON.indexOf(m[1]);
  if (mi < 0) return null;
  const y = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
  return `${y}-${String(mi + 1).padStart(2, "0")}`;
}

/** Every column's income and profit before tax, in the report's own order. */
export function mapIncomeAndProfit(body: unknown): MoneyColumn[] {
  if (!body || typeof body !== "object") return [];
  const reports = (body as { reports?: unknown }).reports;
  if (!Array.isArray(reports) || reports.length === 0) return [];
  const rows = (reports[0] as { rows?: unknown }).rows;
  if (!Array.isArray(rows)) return [];

  let labels: string[] = [];
  const income: number[] = [];
  const worked: number[] = []; // profit worked out from the sections
  const tax: number[] = [];
  let net: number[] | null = null;

  for (const section of rows as Row[]) {
    const kind = norm(section?.rowType);
    if (kind === "header") {
      labels = (section.cells ?? []).slice(1).map((c) => (typeof c?.value === "string" ? c.value : ""));
      continue;
    }
    if (kind !== "section") continue;
    const title = norm(section.title);
    const isIncome = isIncomeSection(title);
    const isOther = title.includes("other income");
    const takes = title.startsWith("less") || title.includes("expense") || title.includes("cost of");
    for (const row of section.rows ?? []) {
      const rk = norm(row?.rowType);
      const name = norm(row?.cells?.[0]?.value);
      if (name === "net profit" || name === "net loss") {
        net = amounts(row);
        continue;
      }
      if (rk !== "row") continue;
      const a = amounts(row);
      if (isIncome) add(income, a);
      if (isIncome || isOther) add(worked, a);
      else if (takes) {
        add(worked, a, -1);
        if (exclusionFor(String(row.cells?.[0]?.value ?? "")) === "tax") add(tax, a);
      }
    }
  }

  const n = Math.max(labels.length, income.length, worked.length, net?.length ?? 0);
  return Array.from({ length: n }, (_, i) => ({
    month: monthOfLabel(labels[i]),
    income: round(income[i] ?? 0),
    // either way the tax line was taken off, so it goes back on
    profit: round((net ? net[i] ?? 0 : worked[i] ?? 0) + (tax[i] ?? 0)),
  }));
}

const round = (v: number) => Math.round(v * 100) / 100;
