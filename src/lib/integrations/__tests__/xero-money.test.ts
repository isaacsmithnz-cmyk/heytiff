import { isIncomeSection, mapIncomeAndProfit, monthOfLabel } from "../xero-money";

/* Home's money card shows two figures a period from the profit & loss the
   Rate Calculator already reads. These pin which lines make each. */

const row = (name: string, ...v: string[]) => ({ rowType: "Row", cells: [{ value: name }, ...v.map((value) => ({ value }))] });
const sum = (name: string, ...v: string[]) => ({ ...row(name, ...v), rowType: "SummaryRow" });
const section = (title: string, rows: unknown[]) => ({ rowType: "Section", title, rows });
const header = (...l: string[]) => ({ rowType: "Header", cells: [{ value: "" }, ...l.map((value) => ({ value }))] });
const report = (rows: unknown[]) => ({ reports: [{ rows }] });

describe("isIncomeSection", () => {
  it("takes the sales section under its usual names", () => {
    for (const t of ["Income", "Trading Income", "Revenue", "Sales"]) expect(isIncomeSection(t)).toBe(true);
  });
  it("never takes other income, costs or totals", () => {
    for (const t of ["Other Income", "Less Cost of Sales", "Less Operating Expenses", "Gross Profit", ""]) expect(isIncomeSection(t)).toBe(false);
  });
});

describe("monthOfLabel", () => {
  it("reads the month from the ways Xero heads a column", () => {
    expect(monthOfLabel("Dec 2026")).toBe("2026-12");
    expect(monthOfLabel("Dec-26")).toBe("2026-12");
    expect(monthOfLabel("31 Dec 26")).toBe("2026-12");
    expect(monthOfLabel("November 2026")).toBe("2026-11");
  });
  it("says nothing of a label with no month", () => {
    expect(monthOfLabel("")).toBeNull();
    expect(monthOfLabel("Total")).toBeNull();
  });
});

describe("mapIncomeAndProfit", () => {
  const body = report([
    header("Dec 2026", "Nov 2026"),
    section("Income", [row("Sales", "1000", "2000"), row("Service", "500", "100"), sum("Total Income", "1500", "2100")]),
    section("Less Cost of Sales", [row("Materials", "400", "700")]),
    section("Other Income", [row("Interest", "10", "0")]),
    section("Less Operating Expenses", [row("Rent", "300", "300"), row("Income Tax Expense", "50", "0")]),
    section("", [row("Net Profit", "760", "1100")]),
  ]);

  it("takes income from the sales section's rows, never its total or other income", () => {
    expect(mapIncomeAndProfit(body).map((c) => c.income)).toEqual([1500, 2100]);
  });

  it("takes Xero's net profit with income tax put back", () => {
    expect(mapIncomeAndProfit(body).map((c) => c.profit)).toEqual([810, 1100]);
  });

  it("keys each column by the month its header names, latest first", () => {
    expect(mapIncomeAndProfit(body).map((c) => c.month)).toEqual(["2026-12", "2026-11"]);
  });

  it("works the profit out from the sections where there's no net profit row", () => {
    const noNet = report([
      section("Income", [row("Sales", "1000")]),
      section("Less Cost of Sales", [row("Materials", "400")]),
      section("Other Income", [row("Interest", "10")]),
      section("Less Operating Expenses", [row("Rent", "300"), row("Income Tax Expense", "50")]),
    ]);
    expect(mapIncomeAndProfit(noNet)).toEqual([{ month: null, income: 1000, profit: 310 }]);
  });

  it("reads a loss in brackets", () => {
    const loss = report([section("Income", [row("Sales", "100")]), section("", [row("Net Profit", "(250.50)")])]);
    expect(mapIncomeAndProfit(loss)[0].profit).toBe(-250.5);
  });

  it("answers nothing for a body that isn't a report", () => {
    expect(mapIncomeAndProfit(null)).toEqual([]);
    expect(mapIncomeAndProfit({ reports: [] })).toEqual([]);
  });
});
