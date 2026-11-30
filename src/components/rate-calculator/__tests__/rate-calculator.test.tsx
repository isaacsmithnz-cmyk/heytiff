import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RateCalculator } from "../rate-calculator";
import { liveState, runEngine, hydrateState } from "../state";
import { rate0 } from "../format";
import { buildBaselineState } from "./fixtures/baseline-org";
import type { StaffMember, VehicleRecord } from "../engine";

/* The original calculator's layout in today's look (Isaac, 29 November
   2026, "Yes, build it"): the setup path, the step, Your rates beside it. */

jest.mock("@/app/actions/rate-calc", () => ({
  loadRateCalcState: jest.fn(),
  saveRateCalcState: jest.fn().mockResolvedValue(undefined),
  resetRateCalcState: jest.fn().mockResolvedValue(undefined),
  putRatesOnQuotes: jest.fn().mockResolvedValue({ ok: true }),
  fetchXeroBusinessCosts: jest.fn(),
}));
jest.mock("@/app/actions/xero-links", () => ({
  readXeroWages: jest.fn().mockResolvedValue({ ok: true, rows: [] }),
  takeXeroWages: jest.fn(),
  undoXeroWages: jest.fn().mockResolvedValue({ ok: true }),
  adoptWage: jest.fn().mockResolvedValue({ ok: true }),
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const xeroLinks = require("@/app/actions/xero-links") as Record<"readXeroWages" | "takeXeroWages" | "undoXeroWages" | "adoptWage", jest.Mock>;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { saveRateCalcState, resetRateCalcState, putRatesOnQuotes } = require("@/app/actions/rate-calc") as {
  saveRateCalcState: jest.Mock;
  resetRateCalcState: jest.Mock;
  putRatesOnQuotes: jest.Mock;
};

beforeEach(() => {
  localStorage.clear();
  saveRateCalcState.mockClear();
  resetRateCalcState.mockClear();
  resetRateCalcState.mockResolvedValue(undefined);
  putRatesOnQuotes.mockClear();
  putRatesOnQuotes.mockResolvedValue({ ok: true });
});

const base = buildBaselineState();
const team = base.staff;
const weeks = base.timesheets as Record<string, NonNullable<typeof base.timesheets[string]>>;
const saved = () => {
  const s = JSON.parse(JSON.stringify(buildBaselineState()));
  s.staff = []; s.timesheets = {}; s.vehicles = [];
  return s;
};
const fleet: VehicleRecord[] = [
  { vehicle_id: "v1", vehicle_name: "Isuzu D-Max", rego_number: "CU 12 AB", assigned_driver_id: team[1]!.id },
  { vehicle_id: "v2", vehicle_name: "Ford Ranger", rego_number: "EZ 07 QL", assigned_driver_id: null },
];

function renderCalc(over: Partial<Parameters<typeof RateCalculator>[0]> = {}) {
  return render(<RateCalculator initialState={saved()} orgId="org-a" roster={team} timesheets={weeks} fleet={fleet} quotingRateCents={11800} {...over} />);
}

/** What the engine makes of the same inputs the page is given. */
function expected(staff: StaffMember[] = team) {
  return runEngine(liveState(hydrateState(saved()), { staff, timesheets: weeks, vehicles: fleet }, null)).calc;
}

const footer = (n: number) => new RegExp(`^Step ${n} of 5`);

describe("RateCalculator — opens on the team, with no dialog", () => {
  it("lands on Team and wages with Your rates beside it, and writes nothing", async () => {
    renderCalc();
    expect(screen.getByText(footer(1))).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Team and wages" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Your rates" })).toBeInTheDocument();
    // the first-run dialog is gone: it saved an empty setup over a real one
    expect(screen.queryByText("What do you charge right now?")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    await new Promise(r => setTimeout(r, 900));
    expect(saveRateCalcState).not.toHaveBeenCalled();
  });

  it("prices each person on the team, with what they cost a year", () => {
    renderCalc();
    const calc = expected();
    for (const p of team) expect(screen.getByText(p.name)).toBeInTheDocument();
    const total = calc.staffBreakdown.reduce((a, b) => a + b.annualCost, 0);
    expect(screen.getByText("True labour cost").closest("tr")).toHaveTextContent(`$${Math.round(total).toLocaleString("en-AU")}`);
  });

  it("says why there are no rates when the books land on one wage", () => {
    const gap: StaffMember = { id: "gap", name: "Ben Walsh", hourly_wage: 0, employment_type: "Full time", contracted_hours_per_week: 38, install_pct: 100, service_pct: 0, admin_pct: 0 };
    const books = saved();
    books.costsSource = "manual";
    books.businessCosts = [{ name: "Rent", amount: 5_000_000, allocated_to: "shared" }];
    render(<RateCalculator initialState={books} orgId="org-a" roster={[team[0]!, gap]} timesheets={weeks} fleet={fleet} quotingRateCents={11800} />);
    const card = screen.getByRole("heading", { name: "Your rates" }).closest("aside")!;
    expect(card).toHaveTextContent("These come to over $1,000 an hour: the business's costs all fall on the one person with a wage. Add the other person's wage on Team.");
    expect(card).not.toHaveTextContent("enter .");
  });

  it("names someone with no wage, opens their card, and leaves them out of the price", async () => {
    const gap: StaffMember = { id: "gap", name: "Ben Walsh", hourly_wage: 0, employment_type: "Full time", contracted_hours_per_week: 38, install_pct: 100, service_pct: 0, admin_pct: 0 };
    renderCalc({ roster: [...team, gap] });
    await userEvent.click(screen.getByRole("switch", { name: "Show pay" }));
    const row = screen.getByText("Ben Walsh").closest("tr")!;
    expect(within(row).getByText("No wage")).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: "Open card" })).toHaveAttribute("href", "/dashboard/team/gap");
    // the rate is the same as without them
    expect(screen.getAllByText(rate0(expected().recInst))[0]).toBeInTheDocument();
  });
});

describe("RateCalculator — the path", () => {
  it("goes to any step from the path, and on and back from the foot", async () => {
    const user = userEvent.setup();
    renderCalc();
    await user.click(screen.getByRole("button", { name: /^Vans/ }));
    expect(screen.getByText(footer(3))).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Go to buffer" }));
    expect(screen.getByText(footer(4))).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back to vans" }));
    expect(screen.getByText(footer(3))).toBeInTheDocument();
  });
});

describe("RateCalculator — Your rates", () => {
  it("says what quotes use now and how far under it is", () => {
    renderCalc();
    const calc = expected();
    const card = screen.getByRole("complementary", { name: "Your rates" });
    expect(within(card).getByText(rate0(calc.recInst))).toBeInTheDocument();
    expect(within(card).getByText("Quotes use $118")).toBeInTheDocument();
    const diff = Math.round(calc.recInst!) - 118;
    expect(within(card).getByText(diff > 0 ? `$${diff} under` : diff < 0 ? `$${-diff} above` : "On target")).toBeInTheDocument();
    // where an hour goes, drawn and named
    expect(within(card).getByRole("img", { name: /^Where an hour of install goes: Wages/ })).toBeInTheDocument();
  });

  it("puts the install rate on quotes, and remembers the wages it was set with", async () => {
    const user = userEvent.setup();
    renderCalc();
    const calc = expected();
    await user.click(screen.getByRole("button", { name: "Use these rates for quotes" }));
    expect(putRatesOnQuotes).toHaveBeenCalledWith(Math.round(calc.recInst!), Math.round(calc.recSvc!));
    await waitFor(() => expect(screen.getByText(`Quotes use ${rate0(Math.round(calc.recInst!))}`)).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Use these rates for quotes" })).toBeNull();
    await waitFor(() => expect(saveRateCalcState).toHaveBeenCalled(), { timeout: 3000 });
    const sent = saveRateCalcState.mock.calls.at(-1)![0];
    expect(sent.quotedWages[String(team[0]!.id)]).toBe(team[0]!.hourly_wage);
  });

  it("says so when Quoting's rate couldn't be saved", async () => {
    const user = userEvent.setup();
    putRatesOnQuotes.mockResolvedValue({ ok: false, reason: "Quoting's rate couldn't be saved. Try again." });
    renderCalc();
    await user.click(screen.getByRole("button", { name: "Use these rates for quotes" }));
    expect(await screen.findByText("Quoting's rate couldn't be saved. Try again.")).toBeInTheDocument();
    expect(screen.getByText("Quotes use $118")).toBeInTheDocument();
  });
});

describe("RateCalculator — a wage that changed since quotes' rate", () => {
  it("says whose, from and to", () => {
    const s = saved();
    s.quotedWages = { [String(team[0]!.id)]: team[0]!.hourly_wage - 2 };
    renderCalc({ initialState: s });
    expect(screen.getByText("Wage changed")).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`${team[0]!.name}'s from \\$${team[0]!.hourly_wage - 2} to \\$${team[0]!.hourly_wage}`))).toBeInTheDocument();
  });

  it("says nothing until a rate has gone to quotes", () => {
    renderCalc();
    expect(screen.queryByText("Wage changed")).toBeNull();
  });
});

describe("RateCalculator — what's live is never saved", () => {
  it("saves the settings without the team, their weeks or the vans", async () => {
    const user = userEvent.setup();
    renderCalc();
    await user.click(screen.getByRole("button", { name: /^Profit/ }));
    const margin = screen.getByLabelText("Margin");
    await user.clear(margin);
    await user.type(margin, "25");
    await user.tab();
    await waitFor(() => expect(saveRateCalcState).toHaveBeenCalled(), { timeout: 3000 });
    const sent = saveRateCalcState.mock.calls.at(-1)![0];
    expect(sent.staff).toEqual([]);
    expect(sent.timesheets).toEqual({});
    expect(sent.vehicles).toEqual([]);
    expect(sent.profit.margin).toBe(25);
  });
});

describe("RateCalculator — the buffer is two figures", () => {
  it("writes the install buffer as warranty, and defects as nothing", async () => {
    const user = userEvent.setup();
    renderCalc();
    await user.click(screen.getByRole("button", { name: /^Buffer/ }));
    const install = screen.getByLabelText("Install buffer");
    expect(install).toHaveValue(String(base.risk.warranty + base.risk.defect));
    await user.clear(install);
    await user.type(install, "6");
    await user.tab();
    await waitFor(() => expect(saveRateCalcState).toHaveBeenCalled(), { timeout: 3000 });
    const sent = saveRateCalcState.mock.calls.at(-1)![0];
    expect(sent.risk.warranty).toBe(6);
    expect(sent.risk.defect).toBe(0);
  });
});

describe("RateCalculator — vans", () => {
  it("lists Fleet's vans with their drivers, and says which has none", async () => {
    const user = userEvent.setup();
    renderCalc();
    await user.click(screen.getByRole("button", { name: /^Vans/ }));
    const ranger = screen.getByText("Ford Ranger").closest("tr")!;
    expect(within(ranger).getByText("No driver")).toBeInTheDocument();
    expect(within(ranger).getByText("The team's time")).toBeInTheDocument();
    expect(screen.getByText("Isuzu D-Max").closest("tr")).toHaveTextContent(team[1]!.name);
  });

  it("carries no van costs when there are no vans", async () => {
    const user = userEvent.setup();
    renderCalc();
    await user.click(screen.getByRole("button", { name: /^Vans/ }));
    await user.click(screen.getByRole("radio", { name: "No vans" }));
    expect(screen.getByText("Your rates carry no van costs.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Vans/ })).toHaveTextContent("No vans");
  });
});

describe("RateCalculator — overheads typed in", () => {
  it("adds a suggested cost in one press and removes one with a word", async () => {
    const user = userEvent.setup();
    const s = saved();
    s.costsSource = "manual";
    s.businessCosts = [{ name: "Public liability", amount: 5500, allocated_to: "shared" }];
    renderCalc({ initialState: s });
    await user.click(screen.getByRole("button", { name: "Go to overheads" }));
    expect(screen.queryByRole("button", { name: "Public liability" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Rent & utilities" }));
    expect(screen.getByDisplayValue("Rent & utilities")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Remove" })).toHaveLength(2);
    await user.click(screen.getAllByRole("button", { name: "Remove" })[0]);
    expect(screen.queryByDisplayValue("Public liability")).toBeNull();
  });
});

describe("RateCalculator — the crash buffer is kept per business", () => {
  it("never restores another business's unsaved setup", async () => {
    const other = saved();
    other.profit.margin = 44;
    localStorage.setItem("heytiff.rate-calc.buffer.org-b", JSON.stringify({ state: other, savedAt: 1 }));
    renderCalc({ initialState: null });
    await new Promise(r => setTimeout(r, 900));
    expect(saveRateCalcState).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /^Profit/ })).toHaveTextContent("20% margin");
  });
});

describe("RateCalculator — start fresh", () => {
  async function startFresh(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: "Start fresh" }));
    await user.click(screen.getByRole("button", { name: "Yes, clear everything" }));
  }

  it("clears the saved setup and this business's buffer", async () => {
    const user = userEvent.setup();
    localStorage.setItem("heytiff.rate-calc.buffer.org-a", JSON.stringify({ state: saved(), savedAt: 1 }));
    renderCalc();
    await startFresh(user);
    await waitFor(() => expect(resetRateCalcState).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem("heytiff.rate-calc.buffer.org-a")).toBeNull();
  });

  it("keeps the setup and says so when the clear fails", async () => {
    const user = userEvent.setup();
    resetRateCalcState.mockRejectedValue(new Error("network"));
    renderCalc();
    await startFresh(user);
    await waitFor(() => expect(screen.getByText(/Couldn't clear your setup/)).toBeInTheDocument());
  });
});


describe("RateCalculator — wages from Xero", () => {
  const gap: StaffMember = { id: "gap", name: "Ben Walsh", hourly_wage: 0, employment_type: "Full time", contracted_hours_per_week: 38, install_pct: 100, service_pct: 0, admin_pct: 0 };
  const paid = team[0]!;
  const roster = [paid, gap];
  beforeEach(() => {
    xeroLinks.readXeroWages.mockResolvedValue({ ok: true, rows: [
      { staffProfileId: "gap", linked: false, xero: 38.5 },
      { staffProfileId: String(paid.id), linked: true, xero: paid.hourly_wage + 1.2 },
    ] });
    xeroLinks.takeXeroWages.mockResolvedValue({ ok: true, linked: ["gap"], wages: [{ staffProfileId: "gap", rate: 38.5 }] });
    xeroLinks.undoXeroWages.mockClear();
    xeroLinks.adoptWage.mockClear();
  });

  it("reads nothing from Xero without a connection", () => {
    xeroLinks.readXeroWages.mockClear();
    renderCalc({ roster });
    expect(xeroLinks.readXeroWages).not.toHaveBeenCalled();
  });

  it("says who Xero has, shows what Xero pays under each wage, and takes the empty ones in one press", async () => {
    renderCalc({ roster, xeroConnected: true });
    await userEvent.click(screen.getByRole("switch", { name: "Show pay" }));
    expect(await screen.findByText("Xero's payroll has 2 of your team.")).toBeInTheDocument();
    const ben = screen.getByText("Ben Walsh").closest("tr")!;
    expect(within(ben).getByText("Xero pays $38.50")).toBeInTheDocument();
    const own = screen.getByText(paid.name).closest("tr")!;
    expect(within(own).getByText(`Xero pays $${(paid.hourly_wage + 1.2).toFixed(2)}`)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Use Xero's wages" }));
    expect(xeroLinks.takeXeroWages).toHaveBeenCalledTimes(1);
    expect(await within(ben).findByText("$38.50")).toBeInTheDocument();
    expect(within(ben).getByText("From Xero")).toBeInTheDocument();
    expect(screen.getByText("1 wage from Xero")).toBeInTheDocument();
    // a wage set here stays, with one button to take Xero's
    expect(within(own).getByText(`$${paid.hourly_wage}`)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: `Use Xero's for ${paid.name.split(" ")[0]}` }));
    expect(xeroLinks.adoptWage).toHaveBeenCalledWith(String(paid.id));
  });

  it("undoes the press", async () => {
    renderCalc({ roster, xeroConnected: true });
    await userEvent.click(screen.getByRole("switch", { name: "Show pay" }));
    await userEvent.click(await screen.findByRole("button", { name: "Use Xero's wages" }));
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(xeroLinks.undoXeroWages).toHaveBeenCalledWith({ linked: ["gap"], wages: ["gap"] });
    const ben = screen.getByText("Ben Walsh").closest("tr")!;
    await waitFor(() => expect(within(ben).getByText("No wage")).toBeInTheDocument());
  });

  it("says when Xero can't be read", async () => {
    xeroLinks.readXeroWages.mockResolvedValue({ ok: false, error: "Xero didn't answer. Try again in a moment." });
    renderCalc({ roster, xeroConnected: true });
    expect(await screen.findByText("Xero didn't answer. Try again in a moment.")).toBeInTheDocument();
  });
});

describe("RateCalculator — pay out of sight", () => {
  it("draws no wage or cost until Show pay is switched on; the total stays", async () => {
    renderCalc();
    const show = screen.getByRole("switch", { name: "Show pay" });
    expect(show).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByRole("columnheader", { name: "Wage an hour" })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "True cost a year" })).toBeNull();
    expect(screen.queryByText(`$${team[0]!.hourly_wage}`)).toBeNull();
    expect(screen.getByText("True labour cost")).toBeInTheDocument();
    await userEvent.click(show);
    expect(show).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("columnheader", { name: "Wage an hour" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "True cost a year" })).toBeInTheDocument();
  });
});

describe("RateCalculator — billable time is typed", () => {
  const typed = (pct: number | null) => { const st = saved(); st.billablePct = pct; return st; };

  it("prices on the typed figure, split the way the check-ins split", () => {
    render(<RateCalculator initialState={typed(80)} orgId="org-a" roster={team} timesheets={weeks} fleet={fleet} quotingRateCents={11800} />);
    expect(screen.getByRole("heading", { name: "Billable time, 80%" })).toBeInTheDocument();
    expect(screen.getByLabelText("Billed, of the hours you pay")).toHaveValue("80");
    const calc = runEngine(liveState(hydrateState(typed(80)), { staff: team, timesheets: weeks, vehicles: fleet }, null)).calc;
    expect(calc.utilTyped).toBe(true);
    expect(calc.instUtil + calc.svcUtil).toBeCloseTo(80);
  });

  const job = { paid: 1000, install: 500, service: 90, warranty: 0 };

  it("says what the check-ins measure before there are 12 weeks, with nothing to press", () => {
    const fewWeeks = Object.fromEntries(Object.entries(weeks).map(([id, es]) => {
      const keep = [...new Set(es.map(e => e.week_ending_date))].sort().slice(0, 4);
      return [id, es.filter(e => keep.includes(e.week_ending_date))];
    }));
    render(<RateCalculator initialState={typed(80)} orgId="org-a" roster={team} timesheets={fewWeeks} fleet={fleet} quotingRateCents={11800} jobTime={job} />);
    expect(screen.getByText("ServiceM8 check-ins say 59% so far, from 4 weeks. Offered here once there are 12.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Use 59%" })).toBeNull();
  });

  it("offers the check-ins' figure once there are 12 weeks, and takes it in one press", async () => {
    render(<RateCalculator initialState={typed(80)} orgId="org-a" roster={team} timesheets={weeks} fleet={fleet} quotingRateCents={11800} jobTime={job} />);
    await userEvent.click(screen.getByRole("button", { name: "Use 59%" }));
    expect(screen.getByRole("heading", { name: "Billable time, 59%" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Use 59%" })).toBeNull();
  });
});
