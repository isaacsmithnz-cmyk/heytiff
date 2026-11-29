import { fireEvent, render, screen, within } from "@testing-library/react";
import { priceBuildUp } from "@/lib/quotes/buildup";
import type { QuoteLine } from "@/lib/quotes/lines";
import { buildLineOf } from "@/lib/quotes/lines-price";
import { proposalOf } from "@/lib/quotes/lines-proposal";
import type { QuotePrice } from "@/lib/quotes/quote-price-server";
import { NO_BRAND } from "@/lib/org/brand";
import { fmtAud } from "@/lib/workboard/project-money";
import { LinesProposalPaper } from "../lines-proposal-paper";

/* The proposal for a quote built on its lines (slice 7.1, mock-up screen 7):
   option by option, price last, every figure the lines', each block of words
   edited where it sits. */

jest.mock("@/components/studio/summary/use-org-brand", () => ({ useOrgBrand: () => NO_BRAND }));

const settings = { unitMarkupPct: 25, materialMarkupPct: 40, chargeOutCents: 14000, dayHours: 8, contingency: null };
const line = (o: Partial<QuoteLine>): QuoteLine => ({
  id: "l1",
  version: 1,
  updatedAt: "",
  updatedBy: "u-isaac",
  optionIndex: 0,
  system: "Downstairs",
  group: "Units",
  position: 0,
  name: "Ducted indoor 12.5 kW",
  code: "PEA-M125HAA",
  supplierKey: "mitsubishi",
  kind: "unit",
  qty: 1,
  unit: "",
  costCents: 100000,
  sellCents: null,
  source: "said",
  why: "",
  duct: false,
  ...o,
});
const one = line({});
const two = line({ id: "l2", optionIndex: 1, name: "Ducted indoor 14 kW", code: "PEA-M140HAA", costCents: 120000 });
const option = (name: string, l: QuoteLine) => {
  const build = priceBuildUp([buildLineOf(l)], [], settings);
  return { name, build, unpriced: [], rows: 1, labourFrom: "none" as const, profit: { costCents: 0, profitCents: 0, pct: 0, targetPct: 20, hourCostCents: 0, short: null } };
};
const price: QuotePrice = { ok: true, options: [option("Option 1", one), option("Option 2", two)], chargeOutCents: 14000 };

const paper = (over: Partial<Parameters<typeof LinesProposalPaper>[0]> = {}) => {
  const onSave = jest.fn();
  render(
    <LinesProposalPaper
      proposal={proposalOf({ intro: "Thanks for having us out.", options: [{ summary: "The smaller unit.", areas: [{ name: "Roof", items: ["Duct to each room"] }], included: ["Commissioning"] }] })}
      lines={[one, two]}
      price={price}
      optionNames={["Good", ""]}
      noteLibrary={[
        { key: "access", heading: "Access", lines: ["Clear the roof space."], always: false },
        { key: "warranty", heading: "Warranty", lines: ["Five years on the units."], always: true },
      ]}
      paymentTerms={null}
      title="Air conditioning for 12 Smith St"
      client="Jo Bloggs"
      site="12 Smith St"
      preparedBy="Isaac"
      jobNumber="3377"
      busy={false}
      onSave={onSave}
      {...over}
    />,
  );
  return onSave;
};

it("lays out each option with its words, equipment and price, the price last", () => {
  paper();
  const first = screen.getByRole("region", { name: "Option 1" });
  expect(within(first).getByRole("heading", { name: "Good" })).toBeInTheDocument();
  expect(within(first).getByText("The smaller unit.")).toBeInTheDocument();
  expect(within(first).getByText("Duct to each room")).toBeInTheDocument();
  expect(within(first).getByText("Commissioning")).toBeInTheDocument();
  expect(within(first).getByText("12.5 kW")).toBeInTheDocument();
  expect(first.lastElementChild).toHaveClass("lp-price");

  const second = screen.getByRole("region", { name: "Option 2" });
  expect(within(second).getByRole("heading", { name: "Option 2" })).toBeInTheDocument();
  /* a unit option 1 hasn't got is marked */
  expect(within(second).getByText("Added")).toBeInTheDocument();
  /* nothing written yet: an empty box that says so */
  const empty = within(second).getByRole("textbox", { name: "Option 2's summary" });
  expect(empty).toHaveTextContent("");
  expect(empty).toHaveAttribute("data-empty", "No summary written yet.");
});

/* typed where it sits, as on a page in Word (the Price overhaul, 18 November 2026) */
const typeIn = (box: HTMLElement, words: string) => {
  fireEvent.focus(box);
  box.textContent = words;
  fireEvent.input(box);
  fireEvent.blur(box, { relatedTarget: null });
};

it("shows the notes always on, and each option's share of each payment stage", () => {
  paper();
  expect(screen.getByText("Warranty")).toBeInTheDocument();
  expect(screen.queryByText("Access")).not.toBeInTheDocument();
  const pay = screen.getByRole("region", { name: "Payment" });
  const deposit = within(pay).getByRole("row", { name: /Deposit/ });
  const inc = price.ok ? price.options.map((o) => o.build.incGstCents) : [];
  for (const c of inc) expect(deposit).toHaveTextContent(fmtAud(Math.round(c / 10)));
});

it("types a block where it sits, and saves only that block's words as you leave it", () => {
  const onSave = paper();
  expect(screen.queryByRole("button", { name: /^Edit option/ })).toBeNull();
  typeIn(screen.getByRole("textbox", { name: "Option 2's summary" }), "The bigger unit, for the open plan.");
  expect(onSave).toHaveBeenCalledWith({
    options: [
      { summary: "The smaller unit.", areas: [{ name: "Roof", items: ["Duct to each room"] }], included: ["Commissioning"] },
      { summary: "The bigger unit, for the open plan.", areas: [], included: [] },
    ],
  });
});

it("saves nothing when a block is left as it was", () => {
  const onSave = paper();
  typeIn(screen.getByRole("textbox", { name: "The introduction" }), "Thanks for having us out.");
  expect(onSave).not.toHaveBeenCalled();
});

it("types a list one item a line: Enter starts the next, and the list saves as you leave it", () => {
  const onSave = paper();
  const first = screen.getByRole("textbox", { name: "Roof, item 1" });
  fireEvent.focus(first);
  fireEvent.keyDown(first, { key: "Enter" });
  const next = screen.getByRole("textbox", { name: "Roof, item 2" });
  next.textContent = "Outdoor on brackets";
  fireEvent.input(next);
  fireEvent.blur(next, { relatedTarget: null });
  expect(onSave.mock.calls[0]![0].options[0].areas).toEqual([{ name: "Roof", items: ["Duct to each room", "Outdoor on brackets"] }]);
});

it("what isn't included is typed as a list too, and a blank item is left off", () => {
  const onSave = paper();
  const box = screen.getByRole("textbox", { name: "What isn't included, item 1" });
  fireEvent.keyDown(box, { key: "Enter" });
  typeIn(screen.getByRole("textbox", { name: "What isn't included, item 1" }), "Switchboard upgrades");
  expect(onSave).toHaveBeenCalledWith({ notIncluded: ["Switchboard upgrades"] });
});

it("picks the notes, the always-on ones fixed", () => {
  const onSave = paper();
  fireEvent.click(screen.getByRole("button", { name: "Edit the notes" }));
  expect(screen.getByRole("checkbox", { name: "Warranty" })).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: "Access" }));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(onSave).toHaveBeenCalledWith({ notes: ["access"] });
});

it("a payment preset brings its stages", () => {
  const onSave = paper();
  fireEvent.click(screen.getByRole("button", { name: "Edit the payment stages" }));
  fireEvent.change(screen.getByLabelText("The payment stages"), { target: { value: "domestic_construction" } });
  expect(onSave.mock.calls[0]![0].payment.stages).toHaveLength(4);
});

it("Escape puts the words back as they were", () => {
  const onSave = paper();
  const box = screen.getByRole("textbox", { name: "The introduction" });
  fireEvent.focus(box);
  box.textContent = "Changed";
  fireEvent.keyDown(box, { key: "Escape" });
  expect(box).toHaveTextContent("Thanks for having us out.");
  fireEvent.blur(box, { relatedTarget: null });
  expect(onSave).not.toHaveBeenCalled();
});

it("drawn to read (the Price tab's preview, the PDF), has no box to type in and nothing to edit", () => {
  paper({ readOnly: true });
  expect(screen.queryAllByRole("textbox")).toHaveLength(0);
  expect(screen.queryByRole("button", { name: /^Edit/ })).toBeNull();
  expect(screen.getByText("Thanks for having us out.")).toBeInTheDocument();
  expect(screen.getByText("Duct to each room")).toBeInTheDocument();
});

/* job 3608, 26 November 2026: the unit table read "Indoor unit, Master Bed
   4" and the code's number, and undersold every unit */
it("says each unit's cooling as its maker's pack has it, read by the server", () => {
  paper({ coolKw: { l1: 9 } });
  const first = screen.getByRole("region", { name: "Option 1" });
  expect(within(first).getByText("9.0 kW")).toBeInTheDocument();
  expect(within(first).queryByText("12.5 kW")).toBeNull();
});

/* TIFF'S CHECK (review.ts, 26 November 2026): what's kept with a reason is
   said under Qualifications, and the block a finding is on is outlined */
it("says what Tiff's check kept, and outlines the block a finding is on", () => {
  paper({ qualifications: ["Copper tees for CMY joints: Budget estimate; CMY joints on the firm price."], spot: "units-0" });
  const q = screen.getByRole("region", { name: "Qualifications" });
  expect(q.textContent).toMatch(/Copper tees for CMY joints: Budget estimate/);
  expect(document.querySelector('[data-block="units-0"]')?.className).toMatch(/lp-spot/);
  expect(document.querySelector('[data-block="payment"]')?.className).not.toMatch(/lp-spot/);
});

it("has no Qualifications when nothing was kept", () => {
  paper({ qualifications: [] });
  expect(screen.queryByRole("region", { name: "Qualifications" })).toBeNull();
});

/* THE CUSTOMER'S CHOICES (Isaac, 29 November 2026: "Yes, build it" to the
   Proposal board): after an option's included and units, before its price,
   each choice a small label over its alternatives, the one in the price
   ticked and Included, each other what it does to the price, ex GST; then
   the total as ticked. Drawn, never pressed (decision 4). */
describe("the customer's choices on an option", () => {
  const UNIT = "unit-size-a1b2";
  const VENTS = "vents-c3d4";
  const choices = [
    { key: UNIT, name: "Unit size", option: 0, inPrice: 0, alts: [{ name: "14 kW, PUZ-ZM140 with PEA-M140" }, { name: "16 kW, PUZ-ZM160 with PEA-M160" }] },
    { key: VENTS, name: "Vents", option: 0, inPrice: 0, alts: [{ name: "Double slots, every room" }, { name: "Triple slots in the bedrooms" }, { name: "Bar grilles, every room" }] },
  ];
  const withChoices: QuotePrice = price.ok
    ? { ...price, choices: { diffs: { [UNIT]: [0, 41910], [VENTS]: [0, 39740, -189950] }, ranges: {} } }
    : price;
  const asBuilt = price.ok ? price.options[0]!.build.exGstCents : 0;

  it("lists each choice under its name, the one in the price ticked, and the total as ticked, before the option's price", () => {
    paper({ price: withChoices, choices });
    const first = screen.getByRole("region", { name: "Option 1" });
    const mine = within(first).getByRole("region", { name: "Option 1's choices" });
    expect(within(mine).getByRole("heading", { name: "Your choices" })).toBeInTheDocument();
    const unit = within(mine).getByRole("group", { name: "Unit size" });
    const [a, b] = within(unit).getAllByRole("listitem");
    expect(a).toHaveTextContent("14 kW, PUZ-ZM140 with PEA-M140Included");
    expect(a!.querySelector(".lp-tick")).toHaveClass("on");
    expect(b).toHaveTextContent("16 kW, PUZ-ZM160 with PEA-M160+$419.10");
    expect(b!.querySelector(".lp-tick")).not.toHaveClass("on");
    const vents = within(within(mine).getByRole("group", { name: "Vents" }).querySelector("ul")!).getAllByRole("listitem");
    expect(vents.map((li) => li.querySelector("em")!.textContent)).toEqual(["Included", "+$397.40", "−$1,899.50"]);
    expect(within(mine).getByText("Your total, as ticked").nextElementSibling).toHaveTextContent(`${fmtAud(asBuilt)} + GST`);
    /* after the units, before the option's price */
    expect(mine.nextElementSibling).toHaveClass("lp-price");
    expect(mine.previousElementSibling).toHaveClass("lp-eq");
    /* nothing to press: a price changes only in Breakdown */
    expect(within(mine).queryAllByRole("button")).toHaveLength(0);
    expect(within(mine).queryAllByRole("checkbox")).toHaveLength(0);
    /* option 2 has none */
    expect(within(screen.getByRole("region", { name: "Option 2" })).queryByRole("region", { name: /choices/ })).toBeNull();
    /* with several options, the choice of option stays as it is */
    expect(screen.getByRole("region", { name: "Your choice" })).toBeInTheDocument();
  });

  it("draws the same on the PDF, read only", () => {
    paper({ price: withChoices, choices, readOnly: true });
    const mine = screen.getByRole("region", { name: "Option 1's choices" });
    expect(within(mine).getAllByRole("listitem")).toHaveLength(5);
    expect(within(mine).queryAllByRole("button")).toHaveLength(0);
  });

  it("on a quote of one option, leaves out the table to choose one option of one: its choices are what the customer picks", () => {
    paper({ lines: [one], price: price.ok ? { ...withChoices, options: [price.options[0]!] } as QuotePrice : price, optionNames: ["Ducted"], choices });
    expect(screen.queryByRole("region", { name: "Your choice" })).toBeNull();
    /* the panel's Customer picks brings them into view */
    expect(screen.getByRole("region", { name: "Option 1's choices" })).toHaveAttribute("data-block", "choice");
  });

  it("with no choices, has none, and the choice of option as before", () => {
    paper({ lines: [one], price: price.ok ? ({ ...price, options: [price.options[0]!] } as QuotePrice) : price });
    expect(screen.queryByRole("region", { name: /choices/ })).toBeNull();
    expect(screen.getByRole("region", { name: "Your choice" })).toBeInTheDocument();
  });
});

describe("the price broken down, where the switch is on", () => {
  const UNIT = "unit-size-a1b2";
  const unitLine = line({ choice: UNIT });
  const pipe = line({ id: "l3", group: "Pipe, power and controls", name: "Pair coil", kind: "material", code: "PC3858", qty: 10, costCents: 2000 });
  const build = priceBuildUp([buildLineOf(unitLine), buildLineOf(pipe)], [{ stage: "Install", people: 2, days: 1 }], settings);
  const built = { name: "Ducted", build, unpriced: [], rows: 2, labourFrom: "you" as const, profit: null };
  const unitSell = build.groups.find((g) => g.name === "Units")!.sellCents;
  const choices = [{ key: UNIT, name: "Unit size", option: 0, inPrice: 0, alts: [{ name: "14 kW" }, { name: "16 kW" }] }];
  const broken: QuotePrice = { ok: true, options: [built], chargeOutCents: 14000, choices: { diffs: { [UNIT]: [0, 40000] }, ranges: {}, without: { [UNIT]: build.exGstCents - unitSell } } };
  const on = (words: Record<string, { name: string; detail: string }> = {}) =>
    proposalOf({ options: [{ summary: "", areas: [], included: [] }], breakdown: true, breakdownWords: words });

  it("draws the rows, the choice at its whole prices and the total, in place of Your choices", () => {
    paper({ lines: [unitLine, pipe], price: broken, optionNames: ["Ducted"], choices, proposal: on() });
    const mine = screen.getByRole("region", { name: "Option 1's price breakdown" });
    expect(screen.queryByRole("region", { name: "Option 1's choices" })).toBeNull();
    const rows = within(mine.querySelector(".lp-bdl") as HTMLElement).getAllByRole("listitem");
    expect(rows.map((r) => r.querySelector(".lp-bdn")!.textContent)).toEqual(["Pipe, power and controls", "Installation and commissioning"]);
    const alts = within(within(mine).getByRole("group", { name: "Unit size" }).querySelector("ul")!).getAllByRole("listitem");
    expect(alts.map((li) => li.querySelector("em")!.textContent)).toEqual([fmtAud(Math.round(unitSell / 100) * 100), fmtAud(Math.round(unitSell / 100) * 100 + 40000)]);
    expect(within(mine).getByText("Your total, as ticked").nextElementSibling).toHaveTextContent(`${fmtAud(build.exGstCents)} + GST`);
    /* one option: Customer picks brings it into view */
    expect(mine).toHaveAttribute("data-block", "choice");
  });

  it("saves a row's name typed over, keyed by its option and row", () => {
    const onSave = paper({ lines: [unitLine, pipe], price: broken, optionNames: ["Ducted"], choices, proposal: on() });
    const name = screen.getByRole("textbox", { name: "The name of the Pipe, power and controls row" });
    name.textContent = "Pipe and power";
    fireEvent.blur(name);
    expect(onSave).toHaveBeenCalledWith({ breakdownWords: { "0:g:Pipe, power and controls": { name: "Pipe and power", detail: "" } } });
  });

  it("keeps the words typed, and is off as every quote starts", () => {
    paper({ lines: [unitLine, pipe], price: broken, optionNames: ["Ducted"], choices, proposal: on({ "0:labour": { name: "Install", detail: "Two of us for a day" } }), readOnly: true });
    expect(screen.getByText("Install")).toBeInTheDocument();
    expect(screen.getByText("Two of us for a day")).toBeInTheDocument();
  });

  it("isn't there with the switch off", () => {
    paper({ lines: [unitLine, pipe], price: broken, optionNames: ["Ducted"], choices });
    expect(screen.queryByRole("region", { name: /price breakdown/ })).toBeNull();
    expect(screen.getByRole("region", { name: "Option 1's choices" })).toBeInTheDocument();
  });
});
