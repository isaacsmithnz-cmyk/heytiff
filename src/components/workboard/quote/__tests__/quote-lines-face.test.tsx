import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { priceBuildUp } from "@/lib/quotes/buildup";
import type { QuoteLine } from "@/lib/quotes/lines";
import { buildLineOf } from "@/lib/quotes/lines-price";
import type { QuotePrice } from "@/lib/quotes/quote-price-server";
import { cents2 } from "@/lib/quotes/quote-sum";
import { QuoteLinesFace } from "../quote-lines-face";

/* Manually decline's presses: the owner's status changes in ServiceM8 */
const markUnsuccessful = jest.fn(async (_input: { jobUuid: string; pressId: string }) => ({ ok: true as const, state: "sent" as const, rowId: "r1" }));
const reopenQuote = jest.fn(async (_input: { jobUuid: string; pressId: string }) => ({ ok: true as const, state: "sent" as const, rowId: "r2" }));
jest.mock("@/app/actions/booking-sm8", () => ({
  markUnsuccessful: (input: { jobUuid: string; pressId: string }) => markUnsuccessful(input),
  reopenQuote: (input: { jobUuid: string; pressId: string }) => reopenQuote(input),
}));

/* The quote by hand on its kept lines (the engine rebuild, slice 2.3, to
   Isaac's mock-ups of 7 October), on 3377's downstairs units. */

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
  name: "Ducted indoor, under the floor",
  code: "PEA-M125HAA",
  supplierKey: "mitsubishi",
  kind: "unit",
  qty: 1,
  unit: "",
  costCents: 106750,
  sellCents: null,
  source: "said",
  why: "“underfloor ducted 10 to 12 kW”",
  duct: false,
  ...o,
});
const indoor = line({});
const core = line({ id: "l2", system: "Core holes", group: "Core holes", name: "Core hole 200 mm", code: null, supplierKey: null, kind: "material", costCents: 0, source: "unknown", why: "" });
const build = priceBuildUp([buildLineOf(indoor)], [], settings);
const price: QuotePrice = { ok: true, options: [{ name: "Option 1", build, unpriced: [{ name: "Core hole 200 mm", qty: "1", why: "Not known yet" }], rows: 2, labourFrom: "none", profit: { costCents: 106750, profitCents: 26688, pct: 20, targetPct: 20, hourCostCents: 11200, short: null } }], chargeOutCents: 14000 };
/* the indoor unit and a day's labour, every line priced: Approve shows (layout C) */
const wholeBuild = priceBuildUp([buildLineOf(indoor)], [{ stage: "Install", people: 1, days: 1 }], settings);
const pricedWhole: QuotePrice = { ok: true, options: [{ name: "Option 1", build: wholeBuild, unpriced: [], rows: 2, labourFrom: "you", profit: { costCents: 106750, profitCents: 26688, pct: 20, targetPct: 20, hourCostCents: 11200, short: null } }], chargeOutCents: 14000 };

let posted: Record<string, unknown>[] = [];
const view = (lines: QuoteLine[]) => ({
  ok: true,
  engine: "lines",
  lines,
  changes: [
    { id: 7, lineId: "l1", action: "change", before: { qty: 2 }, after: { qty: 1 }, why: "", madeBy: "u-luke", madeAt: "2026-10-08T00:00:00Z" },
    { id: 6, lineId: "l2", action: "add", before: null, after: { name: "Core hole 200 mm" }, why: "“thick sandstone”", madeBy: "tiff", madeAt: "2026-10-07T23:00:00Z" },
  ],
  names: { "u-luke": "Luke Bennett" },
  me: "u-isaac",
  packs: [
    { key: "daikin", name: "Daikin" },
    { key: "mitsubishi-electric", name: "Mitsubishi Electric" },
  ],
});

beforeEach(() => {
  posted = [];
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async (url: string, init?: { body?: string }) => {
    if (init?.body) posted.push(JSON.parse(init.body));
    return {
    json: async () => {
      if (String(url).startsWith("/api/workboard/quote-lookup"))
        return { ok: true, hits: [{ product: { key: "aad|CMADJ", name: "ANTI VIBRATION FEET", category: "parts", offers: [], cheapest: { supplierKey: "aad", supplierName: "AAD", code: "CMADJ", name: "ANTI VIBRATION FEET", netCents: 1372 }, preferred: null, brand: null, quotes: 3 }, why: "On your quotes", buyCents: 1372 }] };
      return view([indoor, core]);
    },
  };
  });
});

const face = (onPriced = jest.fn()) => render(<QuoteLinesFace job="job-3377" price={price} onPriced={onPriced} />);
/* every group starts shut (Isaac, 2026-10-15), and each system is one row
   (the iPad's Breakdown, 20 November 2026) that opens to its groups: a test
   that reads a line opens its system first, as a person would; one that
   only needs the lines read waits for a system's row */
const linesRead = () =>
  waitFor(() => {
    const row = document.querySelector<HTMLButtonElement>(".qx-sysbtn");
    expect(row).not.toBeNull();
    return row!;
  });
const systemRow = (group: string) =>
  screen.getAllByRole("button", { expanded: false }).find((b) => b.classList.contains("qx-sysbtn") && `, ${b.querySelector("b")!.textContent}, ${b.querySelector("em")!.textContent}, `.includes(`, ${group}, `));
/* what moved off the panel's one-button foot to the head's Actions, told
   through onStage, and pressing one */
const headActs = (onStage: jest.Mock) => (onStage.mock.calls.at(-1)?.[0]?.actions ?? []) as { key: string; label: string }[];
const pressHead = (onStage: jest.Mock, key: string) => act(() => onStage.mock.calls.at(-1)![0].act(key));
/* the one Add beside the book's search, and what it adds */
const addFrom = async (item: string) => {
  fireEvent.click(within(screen.getByRole("region", { name: "Add a line" })).getByRole("button", { name: "Add" }));
  const pick = await screen.findByRole("menuitem", { name: item });
  await act(async () => {
    fireEvent.click(pick);
  });
};
const openGroup = async (name: string) => {
  await linesRead();
  if (screen.queryByRole("button", { name, expanded: true })) return;
  const band = screen.queryByRole("button", { name, expanded: false });
  fireEvent.click(band ?? systemRow(name)!);
};

it("shows the total in its card, each system with its total, and every line's qty, cost and sell", async () => {
  face();
  await openGroup("Units");
  await openGroup("Core holes");
  expect(screen.getByText("Ducted indoor, under the floor")).toBeInTheDocument();
  /* the rail's card: the total, and the profit as a figure; with the core
     hole and the labour still to price, both are so far, and the profit
     claims no state against the target */
  const card = within(screen.getByRole("region", { name: "The quote" }));
  expect(card.getByText("Total ex GST, so far").nextElementSibling).toHaveTextContent("$1,334.38");
  expect(card.getByText("Inc GST").nextElementSibling).toHaveTextContent("$1,467.82");
  const profit = card.getByText("Profit so far, 20%").nextElementSibling!;
  expect(profit).toHaveTextContent("$266.88");
  expect(profit).not.toHaveClass("good");
  expect(profit).not.toHaveClass("look");
  expect(card.queryByText(/your 20%/)).toBeNull();
  expect(screen.getByRole("region", { name: "Downstairs" })).toBeInTheDocument();
  expect(screen.getByLabelText("Quantity of Ducted indoor, under the floor")).toHaveValue("1");
  expect(screen.getByLabelText("What one Ducted indoor, under the floor costs you")).toHaveValue("1067.50");
  expect(screen.getByLabelText("What one Ducted indoor, under the floor sells for")).toHaveValue("1334.38");
  /* a line nobody knows the price of shows a dash, never $0 */
  expect(screen.getByRole("region", { name: "Core holes" })).toBeInTheDocument();
  expect(screen.getAllByText("—")).toHaveLength(1);
  /* what's left, said once under Approve quote (layout B): the core hole,
     and labour nobody's set */
  expect(screen.getByText("2 lines to price")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Mark ready to send" })).toBeDisabled();
});

/* Isaac, 2026-10-15: "when you hit view line items, I think have everything
   collapsed first… so it doesn't take up so much space. Collapsed with the
   total next to it"; each system one row since the iPad's Breakdown */
describe("every system starts shut", () => {
  const band = (name: string) => screen.getByRole("button", { name }).closest("tr")!;

  it("shows each system as one row, its groups named and its total, and none of its lines", async () => {
    face();
    await linesRead();
    expect(systemRow("Units")).toHaveTextContent(/^DownstairsUnits\$1,334\.38$/);
    expect(systemRow("Core holes")).toHaveTextContent(/^Core holesCore holes\$0\.00$/);
    expect(screen.queryByRole("button", { name: "Units" })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Qty" })).toBeNull();
    expect(screen.queryByLabelText("Quantity of Ducted indoor, under the floor")).toBeNull();
    expect(screen.queryByLabelText("Quantity of Core hole 200 mm")).toBeNull();
  });

  it("opens a system to its groups and their lines, and shuts it from anywhere on a group's band", async () => {
    face();
    await linesRead();
    const downstairs = systemRow("Units")!;
    fireEvent.click(downstairs);
    expect(downstairs).toHaveAttribute("aria-expanded", "true");
    const units = screen.getByRole("button", { name: "Units" });
    expect(units).toHaveAttribute("aria-expanded", "true");
    const rows = document.getElementById(units.getAttribute("aria-controls")!)!;
    expect(within(rows).getByLabelText("Quantity of Ducted indoor, under the floor")).toHaveValue("1");
    /* the others stay shut */
    expect(systemRow("Core holes")).toBeDefined();
    expect(screen.queryByLabelText("Quantity of Core hole 200 mm")).toBeNull();
    /* its total is the band's too: its one group shut, the system is */
    fireEvent.click(within(band("Units")).getByText("$1,334.38"));
    expect(downstairs).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByLabelText("Quantity of Ducted indoor, under the floor")).toBeNull();
  });

  it("opens the group a line just added lands in, and leaves the others shut", async () => {
    const byHand = line({ id: "l5", system: "", group: "Materials", name: "A line by hand", code: null, supplierKey: null, kind: "material", costCents: 0, source: "by_hand", why: "" });
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async (_url: string, init?: { body?: string }) => {
      if (init?.body) posted.push(JSON.parse(init.body));
      return { json: async () => view(init?.body ? [indoor, core, byHand] : [indoor, core]) };
    });
    face();
    await linesRead();
    await addFrom("A line by hand");
    expect(posted).toContainEqual(expect.objectContaining({ op: "add", line: expect.objectContaining({ group: "Materials" }) }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Materials" })).toHaveAttribute("aria-expanded", "true"));
    expect(screen.getByLabelText("Quantity of A line by hand")).toHaveValue("1");
    expect(systemRow("Units")).toBeDefined();
  });

  it("shows a tech how many lines a system and a group hold where the totals would stand", async () => {
    const outdoor = line({ id: "od", name: "Outdoor, single phase", code: "PUZ-M125VKA2", costCents: 0 });
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ json: async () => ({ ...view([{ ...indoor, costCents: 0 }, outdoor, core]), money: false }) }));
    render(<QuoteLinesFace job="job-3377" price={null} onPriced={jest.fn()} money={false} />);
    await linesRead();
    expect(systemRow("Units")).toHaveTextContent(/^DownstairsUnits2 lines$/);
    expect(systemRow("Core holes")).toHaveTextContent(/^Core holesCore holes1 line$/);
    await openGroup("Units");
    expect(band("Units")).toHaveTextContent(/^Units2 lines$/);
  });
});

it("changes a line against the version it was read at, and reads the price again", async () => {
  const onPriced = jest.fn();
  face(onPriced);
  await openGroup("Units");
  const qty = screen.getByLabelText("Quantity of Ducted indoor, under the floor");
  fireEvent.change(qty, { target: { value: "2" } });
  await act(async () => {
    fireEvent.blur(qty);
  });
  expect(posted).toContainEqual({ job: "job-3377", op: "change", id: "l1", version: 1, patch: { qty: 2 } });
  expect(onPriced).toHaveBeenCalled();
});

it("a sell price cleared goes back to the markup", async () => {
  face();
  await openGroup("Units");
  const sell = screen.getByLabelText("What one Ducted indoor, under the floor sells for");
  fireEvent.change(sell, { target: { value: "" } });
  await act(async () => {
    fireEvent.blur(sell);
  });
  expect(posted).toContainEqual({ job: "job-3377", op: "change", id: "l1", version: 1, patch: { sellCents: null } });
});

it("adds a line from the book, searched as the business buys", async () => {
  face();
  await linesRead();
  await act(async () => {
    fireEvent.change(screen.getByLabelText("Search your book for a line to add"), { target: { value: "feet" } });
  });
  await act(async () => {
    fireEvent.click(await screen.findByRole("button", { name: /ANTI VIBRATION FEET/ }));
  });
  await waitFor(() =>
    expect(posted).toContainEqual(expect.objectContaining({ op: "add", line: expect.objectContaining({ name: "ANTI VIBRATION FEET", code: "CMADJ", costCents: 1372, kind: "material", group: "Materials" }) }))
  );
});

/* Isaac, 2026-10-15: "[MITSUBISHI ELEC. DUCT OUT 10KW 1P R32]. That's like
   a line code from a supplier… simplified to indoor unit, outdoor unit" */
it("adds a unit from the book named by what it is, its model the code", async () => {
  const shown = (global as unknown as { fetch: jest.Mock }).fetch.getMockImplementation()!;
  const outdoor = { supplierKey: "aad", supplierName: "AAD", code: "PUZ-ZM100VKA2", name: "MITSUBISHI ELEC. DUCT OUT 10KW 1P R32", netCents: 310000 };
  (global as unknown as { fetch: jest.Mock }).fetch.mockImplementation(async (url: string, init?: { body?: string }) =>
    String(url).startsWith("/api/workboard/quote-lookup")
      ? { json: async () => ({ ok: true, hits: [{ product: { key: "aad|PUZ-ZM100VKA2", name: outdoor.name, category: "units", offers: [outdoor], cheapest: outdoor, preferred: null, brand: "Mitsubishi Electric", quotes: 0 }, why: "In your book", buyCents: 310000 }] }) }
      : shown(url, init)
  );
  face();
  await openGroup("Units");
  await screen.findByText("Ducted indoor, under the floor");
  await act(async () => {
    fireEvent.change(screen.getByLabelText("Search your book for a line to add"), { target: { value: "duct out" } });
  });
  await act(async () => {
    fireEvent.click(await screen.findByRole("button", { name: /DUCT OUT 10KW/ }));
  });
  await waitFor(() =>
    expect(posted).toContainEqual(expect.objectContaining({ op: "add", line: expect.objectContaining({ name: "Outdoor unit", code: "PUZ-ZM100VKA2", kind: "unit", group: "Units" }) }))
  );
});

it("lists every change with who made it, and undoes one", async () => {
  face();
  /* This option's Changes row opens to them */
  fireEvent.click(await screen.findByRole("button", { name: /^Changes/ }));
  const changes = within(screen.getByRole("list", { name: "Changes" }));
  expect(changes.getByText("Luke Bennett")).toBeInTheDocument();
  expect(changes.getByText("changed qty")).toBeInTheDocument();
  /* Tiff's own changes say they're hers */
  expect(changes.getByText("Tiff")).toBeInTheDocument();
  await act(async () => {
    fireEvent.click(changes.getAllByRole("button", { name: "Undo" })[0]!);
  });
  expect(posted).toContainEqual({ job: "job-3377", op: "undo", change: 7 });
});

it("takes a line off with its version", async () => {
  face();
  await openGroup("Units");
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Remove Ducted indoor, under the floor" }));
  });
  expect(posted).toContainEqual({ job: "job-3377", op: "remove", id: "l1", version: 1 });
});

/* kits as data, slice 1.3: a whole install kit in one press */
it("adds a kit for a system: the outdoor named, the runs given, the rest read off its data pack", async () => {
  face();
  await linesRead();
  await addFrom("A kit");
  /* every installed pack, and none of them anyone's default (2026-10-15) */
  const pack = screen.getByLabelText("The outdoor's data pack");
  expect(pack).toHaveValue("");
  expect(within(pack).getAllByRole("option").map((o) => o.textContent)).toEqual(["None", "Daikin", "Mitsubishi Electric"]);
  fireEvent.change(pack, { target: { value: "mitsubishi-electric" } });
  fireEvent.change(screen.getByLabelText("The system it's for"), { target: { value: "Living room" } });
  fireEvent.change(screen.getByLabelText("Outdoor model"), { target: { value: "MUZ-AP60VG2" } });
  fireEvent.change(screen.getByLabelText("Pipe run"), { target: { value: "20" } });
  fireEvent.change(screen.getByLabelText("Power run"), { target: { value: "25" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Add the kit" }));
  });
  expect(posted).toContainEqual(
    expect.objectContaining({
      op: "kit",
      kit: "split",
      optionIndex: 0,
      system: "Living room",
      brand: "mitsubishi-electric",
      model: "MUZ-AP60VG2",
      facts: expect.objectContaining({ pipeM: "20", powerM: "25", pipe: "", mount: "ground" }),
    })
  );
  /* a split has no zones */
  expect((posted.find((p) => p.op === "kit")!.facts as Record<string, unknown>)).not.toHaveProperty("zones");
  expect(screen.queryByLabelText("Zones")).toBeNull();
});

/* a zoned ducted kit, as Tiff's add_kit gives it (2026-10-13): the zones a
   whole number, the control by its word, WiFi yes or no */
it("adds a zoned ducted kit with its zones, their control and WiFi, as Tiff's tool gives them", async () => {
  face();
  await linesRead();
  await addFrom("A kit");
  fireEvent.change(screen.getByLabelText("Kit"), { target: { value: "ducted" } });
  /* the zone system is read off the unit's pack: named, as a zoned kit needs */
  fireEvent.change(screen.getByLabelText("The outdoor's data pack"), { target: { value: "mitsubishi-electric" } });
  fireEvent.change(screen.getByLabelText("Outdoor model"), { target: { value: "PUZ-ZM100YKA" } });
  /* a whole number: the keypad without a point */
  expect(screen.getByLabelText("Zones")).toHaveAttribute("inputmode", "numeric");
  fireEvent.change(screen.getByLabelText("Zones"), { target: { value: "5" } });
  fireEvent.change(screen.getByLabelText("Zone control"), { target: { value: "on_off" } });
  fireEvent.change(screen.getByLabelText("WiFi"), { target: { value: "yes" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Add the kit" }));
  });
  const sent = posted.find((p) => p.op === "kit")!;
  expect(sent).toMatchObject({ kit: "ducted", brand: "mitsubishi-electric", model: "PUZ-ZM100YKA", facts: { zones: 5, zoneControl: "on_off", wifi: true } });
  /* none said: none sent, and WiFi no */
  posted = [];
  if (!screen.queryByLabelText("Kit")) await addFrom("A kit");
  fireEvent.change(screen.getByLabelText("Kit"), { target: { value: "ducted" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Add the kit" }));
  });
  const plain = posted.find((p) => p.op === "kit")!.facts as Record<string, unknown>;
  expect(plain).not.toHaveProperty("zones");
  expect(plain).toMatchObject({ zoneControl: "temperature", wifi: false });
});

/* options as whole jobs, slice 10.1 */
it("copies option 1 to a new option, and says what an option changed from it", async () => {
  const bigger = line({ id: "l9", optionIndex: 1, name: "XL Premium 9.5", code: "FTXM95WVMA", costCents: 76007 });
  const sameCore = { ...core, id: "l10", optionIndex: 1 };
  (global as unknown as { fetch: jest.Mock }).fetch = jest.fn(async (_url: string, init?: { body?: string }) => ({
    json: async () => {
      if (init?.body) posted.push(JSON.parse(init.body));
      return view([indoor, core, bigger, sameCore]);
    },
  }));
  face();
  await linesRead();
  fireEvent.click(screen.getByRole("button", { name: "Add an option" }));
  await act(async () => {
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy option 1 to a new option" }));
  });
  expect(posted).toContainEqual({ job: "job-3377", op: "copy", from: 0, to: 2 });
  fireEvent.click(within(screen.getByRole("tablist", { name: "Options" })).getByRole("tab", { name: /^Option 2/ }));
  await openGroup("Units");
  expect(screen.getByText("Added")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^Not in this option/ }));
  expect(screen.getByRole("list", { name: "Not in this option" })).toHaveTextContent("Ducted indoor, under the floor");
});

/* Select preferred item, slice 2.4 */
it("swaps a line for another item of its kind from the book, and makes it preferred from the next quote", async () => {
  face();
  await openGroup("Units");
  fireEvent.click(screen.getByRole("button", { name: "Swap Ducted indoor, under the floor" }));
  expect(screen.getByLabelText("Swap Ducted indoor, under the floor for")).toHaveValue("Ducted indoor");
  const pick = await screen.findByRole("button", { name: /ANTI VIBRATION FEET/ }, { timeout: 2000 });
  await act(async () => {
    fireEvent.click(pick);
  });
  await waitFor(() =>
    expect(posted).toContainEqual({
      job: "job-3377",
      op: "change",
      id: "l1",
      version: 1,
      patch: { name: "ANTI VIBRATION FEET", code: "CMADJ", supplierKey: "aad", costCents: 1372, sellCents: null },
      why: "Select preferred item",
    })
  );
  await waitFor(() => expect(posted.map((b) => b.ref ?? b.op)).toContain("aad|CMADJ"));
});

/* Isaac, 2026-10-15: a multi's head, "indoor unit study, then model" */
it("keeps a unit named by what it is, in its room, when another unit is picked for it", async () => {
  const head = line({ id: "h1", name: "Indoor unit, Bed 1", code: "MSZ-AP25VGD2", kind: "unit" });
  const bigger = { supplierKey: "aad", supplierName: "AAD", code: "MSZ-AP35VGD2", name: "MITSUBISHI ELEC. HWS IND 3.5KW", netCents: 120000 };
  (global as unknown as { fetch: jest.Mock }).fetch = jest.fn(async (url: string, init?: { body?: string }) => {
    if (init?.body) posted.push(JSON.parse(init.body));
    return {
      json: async () =>
        String(url).startsWith("/api/workboard/quote-lookup")
          ? { ok: true, hits: [{ product: { key: "aad|MSZ-AP35VGD2", name: bigger.name, category: "units", offers: [bigger], cheapest: bigger, preferred: null, brand: "Mitsubishi Electric", quotes: 0 }, why: "In your book", buyCents: 120000 }] }
          : view([head]),
    };
  });
  face();
  await openGroup("Units");
  await screen.findByText("Indoor unit, Bed 1");
  fireEvent.click(screen.getByRole("button", { name: "Swap Indoor unit, Bed 1" }));
  const pick = await screen.findByRole("button", { name: /HWS IND 3.5KW/ }, { timeout: 2000 });
  await act(async () => {
    fireEvent.click(pick);
  });
  await waitFor(() => expect(posted).toContainEqual(expect.objectContaining({ op: "change", id: "h1", patch: expect.objectContaining({ name: "Indoor unit, Bed 1", code: "MSZ-AP35VGD2" }) })));
});

/* provisional sums, slice 12.1 */
it("adds a provisional sum, and its price is its cost: nothing on top", async () => {
  const ps = line({ id: "p1", system: "", group: "Provisional sums", name: "Core hole 200 mm", code: null, supplierKey: null, kind: "material", costCents: 0, sellCents: null, source: "unknown", why: "" });
  (global as unknown as { fetch: jest.Mock }).fetch = jest.fn(async (_url: string, init?: { body?: string }) => {
    if (init?.body) posted.push(JSON.parse(init.body));
    return { json: async () => view([indoor, ps]) };
  });
  face();
  await linesRead();
  fireEvent.change(screen.getByLabelText("Search your book for a line to add"), { target: { value: "Ergovent round grille" } });
  await addFrom("A provisional sum");
  expect(posted).toContainEqual(expect.objectContaining({ op: "add", line: expect.objectContaining({ group: "Provisional sums", name: "Ergovent round grille", sellCents: null }) }));
  await openGroup("Provisional sums");
  const sell = screen.getByLabelText("What one Core hole 200 mm sells for");
  fireEvent.change(sell, { target: { value: "1300" } });
  await act(async () => {
    fireEvent.blur(sell);
  });
  expect(posted).toContainEqual({ job: "job-3377", op: "change", id: "p1", version: 1, patch: { sellCents: 130000, costCents: 130000 } });
});

/* fit checks on the page, slice 3.1 */
it("says under a part why it doesn't fit its system's outdoor unit", async () => {
  const iso = line({ id: "iso", group: "Pipe, power and controls", name: "Isolator 20 A", code: "ALSIPW201", kind: "material", costCents: 2279, source: "assumed" });
  (global as unknown as { fetch: jest.Mock }).fetch = jest.fn(async () => ({
    json: async () => ({ ...view([indoor, iso]), fits: [{ key: "iso", state: "misfit", why: "20 A is under the PUZ-ZM125VKA2-A's 28 A" }] }),
  }));
  face();
  /* it doesn't open its group: To confirm lists it */
  await linesRead();
  expect(screen.queryByText("20 A is under the PUZ-ZM125VKA2-A's 28 A")).toBeNull();
  expect(screen.getByText("Isolator 20 A: 20 A is under the PUZ-ZM125VKA2-A's 28 A")).toBeInTheDocument();
  await openGroup("Pipe, power and controls");
  expect(screen.getByText("20 A is under the PUZ-ZM125VKA2-A's 28 A")).toBeInTheDocument();
});

/* Keep the line (Isaac, 27 November 2026, on https://claude.ai/artifact/Tx16qpWRbxfusq6xCEWKYn) */
it("keeps a line that doesn't fit on purpose: it leaves To confirm, with Undo, until it changes", async () => {
  const pipe = line({ id: "pc", group: "Pipe, power and controls", name: "Pair coil 1/2 + 5/8", code: "PC1258", kind: "material", costCents: 9000, source: "said" });
  const misfit = { fits: [{ key: "pc", state: "misfit", why: "The PUZ-ZM125VKA2-A connects 3/8 + 5/8" }] };
  let kept: Record<string, string> = {};
  (global as unknown as { fetch: jest.Mock }).fetch = jest.fn(async (_url: string, init?: { body?: string }) => {
    const body = init?.body ? JSON.parse(init.body) : null;
    if (body) posted.push(body);
    if (body?.op === "keep-fit") kept = body.keep ? { pc: "PC1258|Pair coil 1/2 + 5/8|1" } : {};
    return { json: async () => ({ ...view([indoor, pipe]), ...misfit, keptFits: kept }) };
  });
  const onToast = jest.fn();
  render(<QuoteLinesFace job="job-3377" price={price} onPriced={jest.fn()} onToast={onToast} />);
  const flag = await screen.findByText("Pair coil 1/2 + 5/8: The PUZ-ZM125VKA2-A connects 3/8 + 5/8");
  fireEvent.click(within(flag.closest("li") as HTMLElement).getByRole("button", { name: "Keep the line" }));
  await waitFor(() => expect(screen.queryByText("Pair coil 1/2 + 5/8: The PUZ-ZM125VKA2-A connects 3/8 + 5/8")).toBeNull());
  expect(posted).toContainEqual(expect.objectContaining({ op: "keep-fit", id: "pc", keep: true }));
  expect(onToast).toHaveBeenCalledWith("Pair coil 1/2 + 5/8 kept as it is", expect.any(Function));
  await act(async () => {
    (onToast.mock.calls[0][1] as () => void)();
  });
  expect(await screen.findByText("Pair coil 1/2 + 5/8: The PUZ-ZM125VKA2-A connects 3/8 + 5/8")).toBeInTheDocument();
  expect(posted).toContainEqual(expect.objectContaining({ op: "keep-fit", id: "pc", keep: false }));
});

/* the review's own half, slice 11.1 */
it("lists what to confirm: what isn't known yet; the profit is the head's to say", async () => {
  face();
  expect(await screen.findByText("Core hole 200 mm: not known yet")).toBeInTheDocument();
  /* inside Where it's up to, between what needs a look and what's next */
  const confirmList = within(screen.getByRole("region", { name: "Where it's up to" })).getByRole("list", { name: "To confirm" });
  /* on its white card (#1868 took the card off by mistake) */
  expect(confirmList.closest(".qx-card")).not.toBeNull();
  expect(screen.queryByText("Profit 20%, target 20%")).toBeNull();
});

it("marks the option accepted from the rail once it's approved, says its parts went on the job, and shows what goes to ServiceM8", async () => {
  const onToast = jest.fn();
  let accepted: number[] = [];
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async (_url: string, init?: { body?: string }) => {
    if (init?.body) {
      posted.push(JSON.parse(init.body));
      accepted = [0];
    }
    return { json: async () => ({ ...view([indoor]), approved: true, accepted, onJob: init?.body ? { added: 1, removed: 0 } : null }) };
  });
  render(
    <QuoteLinesFace job="job-3377" price={price} onPriced={jest.fn()} onToast={onToast} send={(frame) => frame({ slot: <p>To ServiceM8</p>, details: null })} />
  );
  expect(screen.queryByText("To ServiceM8")).not.toBeInTheDocument();
  const mark = await screen.findByRole("button", { name: "Manually accept" });
  await act(async () => {
    fireEvent.click(mark);
  });
  expect(posted).toContainEqual({ job: "job-3377", op: "accept", option: 0 });
  expect(onToast).toHaveBeenCalledWith("The accepted option's parts are on the job's materials list");
  /* the client's yes is said once, pinned over the panel, with Undo beside
     it (Isaac, 1 December 2026: "the greens are too close", then 1) */
  const yes = screen.getByText("Manually accepted").closest(".qc-yes") as HTMLElement;
  expect(within(yes).getByRole("button", { name: "Undo accepted" })).toBeInTheDocument();
  expect(screen.queryByText("Customer accepted")).toBeNull();
  /* the send, in the ServiceM8 card at the foot */
  expect(within(screen.getByRole("region", { name: "ServiceM8" })).getByText("To ServiceM8")).toBeInTheDocument();
});

/* which supplier, slice 3.2: the same item at another supplier, its own pick */
it("offers the same item from each supplier, and takes the one picked over the cheapest", async () => {
  const aad = { supplierKey: "aad", supplierName: "AAD", code: "CMADJ", name: "ANTI VIBRATION FEET", netCents: 1372 };
  const reece = { supplierKey: "reece", supplierName: "Reece", code: "9500123-1", name: "RUBBER FEET PAIR", netCents: 1490 };
  (global as unknown as { fetch: jest.Mock }).fetch = jest.fn(async (url: string, init?: { body?: string }) => {
    if (init?.body) posted.push(JSON.parse(init.body));
    return {
      json: async () =>
        String(url).startsWith("/api/workboard/quote-lookup")
          ? { ok: true, hits: [{ product: { key: "aad|CMADJ", name: "ANTI VIBRATION FEET", category: "parts", offers: [aad, reece], cheapest: aad, preferred: null, brand: null, quotes: 3 }, why: "Cheapest", buyCents: 1372 }] }
          : view([indoor, core]),
    };
  });
  face();
  await openGroup("Units");
  fireEvent.click(screen.getByRole("button", { name: "Swap Ducted indoor, under the floor" }));
  const fromReece = await screen.findByRole("button", { name: /From Reece/ }, { timeout: 2000 });
  expect(fromReece).toHaveTextContent("$14.90 each");
  await act(async () => {
    fireEvent.click(fromReece);
  });
  await waitFor(() =>
    expect(posted).toContainEqual(expect.objectContaining({ op: "change", patch: { name: "ANTI VIBRATION FEET", code: "9500123-1", supplierKey: "reece", costCents: 1490, sellCents: null } }))
  );
});

/* the business's own task hours, a check in To confirm (slice 8.1) */
it("sets the business's task hours beside the quote's own", async () => {
  (global as unknown as { fetch: jest.Mock }).fetch = jest.fn(async () => ({ json: async () => ({ ...view([indoor]), tasks: [{ hours: 18, words: "3 zones and 4 outlets", quoted: 24 }] }) }));
  face();
  expect(await screen.findByText("Your task hours make it 18 h for 3 zones and 4 outlets; the quote has 24 h")).toBeInTheDocument();
});

/* option names and loading (mock-ups of 8 October) */
const labour = line({ id: "lab", system: "", group: "Labour", name: "Install", code: null, supplierKey: null, kind: "labour", qty: 16, unit: "h", costCents: 11200, source: "by_hand", why: "" });

it("names the option the proposal heads it with", async () => {
  face();
  await linesRead();
  /* the open option's name is Breakdown's title, typed on where it sits */
  const title = document.querySelector<HTMLElement>("h2.qx-title")!;
  expect(title).toHaveAttribute("data-empty", "Name it for the proposal");
  title.textContent = "Underfloor ducted, 12.5 kW";
  await act(async () => {
    fireEvent.blur(title);
  });
  expect(posted).toContainEqual({ job: "job-3377", op: "name", option: 0, name: "Underfloor ducted, 12.5 kW" });
});

it("adds a loading to the labour, keeps it with its reason, and takes it off", async () => {
  let loading: Record<number, { pct: number; reason: string }> = {};
  (global as unknown as { fetch: jest.Mock }).fetch = jest.fn(async (_u: string, init?: { body?: string }) => {
    if (init?.body) posted.push(JSON.parse(init.body));
    return { json: async () => ({ ...view([indoor, labour]), loading }) };
  });
  const { unmount } = face();
  await linesRead();
  await addFrom("A loading on labour");
  expect(posted).toContainEqual({ job: "job-3377", op: "loading", option: 0, pct: 10, reason: "" });
  /* its reason is typed on its row, under the labour: Labour opens to show it */
  expect(screen.getByRole("button", { name: "Labour" })).toHaveAttribute("aria-expanded", "true");
  unmount();

  loading = { 0: { pct: 12, reason: "Parapet access" } };
  face();
  await openGroup("Labour");
  expect(screen.getByText("Hidden from the customer")).toBeInTheDocument();
  expect(screen.getByLabelText("Why the loading")).toHaveValue("Parapet access");
  const addButton = within(screen.getByRole("region", { name: "Add a line" })).getByRole("button", { name: "Add" });
  fireEvent.click(addButton);
  expect(screen.queryByRole("menuitem", { name: "A loading on labour" })).toBeNull();
  fireEvent.click(addButton);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Take the loading off" }));
  });
  expect(posted).toContainEqual({ job: "job-3377", op: "loading", option: 0, pct: null, reason: "" });
});

/* compare (slice 10.2): from a unit line, never its outdoor */
it("opens compare from an indoor unit's line", async () => {
  const outdoor = line({ id: "od", name: "Outdoor, single phase", code: "PUZ-M125VKA2", kind: "unit", costCents: 222320 });
  (global as unknown as { fetch: jest.Mock }).fetch = jest.fn(async (url: string) => ({
    json: async () => (String(url).startsWith("/api/workboard/quote-compare") ? { ok: false, reason: "Compare works from a unit on the quote." } : view([indoor, outdoor])),
  }));
  face();
  await openGroup("Units");
  const buttons = screen.getAllByRole("button", { name: "Compare" });
  expect(buttons).toHaveLength(1);
  await act(async () => {
    fireEvent.click(buttons[0]!);
  });
  expect(await screen.findByLabelText("Compare")).toBeInTheDocument();
});

/* one supplier for the whole job (8 October) */
it("picks the supplier the job buys from, and says where a line it doesn't sell comes from", async () => {
  (global as unknown as { fetch: jest.Mock }).fetch = jest.fn(async (_u: string, init?: { body?: string }) => {
    if (init?.body) posted.push(JSON.parse(init.body));
    return {
      json: async () => ({
        ...view([indoor, line({ id: "tps", group: "Pipe, power and controls", name: "TPS 2.5 mm²", code: "CBT2.5TEWH", supplierKey: "rexel", kind: "material", costCents: 198 })]),
        supplier: "aad",
        suppliers: [
          { key: "aad", name: "AAD" },
          { key: "rexel", name: "Rexel" },
        ],
      }),
    };
  });
  face();
  await openGroup("Pipe, power and controls");
  expect(screen.getByText("Not at AAD: Rexel")).toBeInTheDocument();
  /* This option's Buy from row, and its menu */
  const pick = screen.getByRole("button", { name: /^Buy from/ });
  expect(pick).toHaveTextContent("Buy fromAAD");
  fireEvent.click(pick);
  await act(async () => {
    fireEvent.click(screen.getByRole("menuitem", { name: "Rexel, else the lowest" }));
  });
  expect(posted).toContainEqual({ job: "job-3377", op: "supplier", key: "rexel" });
});

describe("the proposal (7.1)", () => {
  const mountPriced = (p: QuotePrice = pricedWhole) => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async (_url: string, init?: { body?: string }) => {
      if (init?.body) posted.push(JSON.parse(init.body));
      return { json: async () => view([indoor]) };
    });
    render(<QuoteLinesFace job="job-3377" price={p} onPriced={jest.fn()} meta={{ title: "Air conditioning for 12 Smith St", client: "Jo Bloggs", site: "12 Smith St", jobNumber: "3377" }} />);
  };

  it("the Proposal tab shows the paper, and Mark ready to send says this version is right", async () => {
    mountPriced();
    fireEvent.click(await screen.findByRole("tab", { name: "Proposal" }));
    expect(screen.getByRole("article", { name: "The proposal" })).toHaveTextContent("Jo Bloggs");
    expect(screen.getByRole("heading", { name: "Air conditioning for 12 Smith St" })).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Mark ready to send" }));
    });
    expect(posted.at(-1)).toMatchObject({ op: "approve" });
    /* no conversation here (Tiff isn't on): the way back is Breakdown */
    fireEvent.click(screen.getByRole("tab", { name: "Breakdown" }));
    expect(screen.queryByRole("article", { name: "The proposal" })).not.toBeInTheDocument();
  });

  /* THE PHONE'S THREE TABS (the Price overhaul, 18 November 2026): Build,
     Breakdown and Proposal across the quote, All ex GST at their right; the
     total beside Build and Breakdown, Proposal the page at full width */
  it("in its own tab, lays Build, Breakdown and Proposal across the quote, the panel beside each", async () => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ json: async () => view([indoor]) }));
    render(<QuoteLinesFace job="job-3377" price={pricedWhole} onPriced={jest.fn()} meta={{ title: "Air conditioning for 12 Smith St", client: "Jo Bloggs", site: "12 Smith St", jobNumber: "3377" }} />);
    const tabs = await screen.findByRole("tablist", { name: "The quote" });
    /* no conversation here (Tiff isn't on): no Build */
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Breakdown", "Proposal"]);
    expect(within(tabs).getByRole("tab", { name: "Breakdown" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("All ex GST")).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "On this quote" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Preview quote" })).toBeNull();
    fireEvent.click(within(tabs).getByRole("tab", { name: "Proposal" }));
    expect(screen.getByRole("article", { name: "The proposal" })).toHaveTextContent("Jo Bloggs");
    /* beside the Proposal the panel stays ("Build all three", 21 November
       2026): the total alone, then the paper's own choices as rows */
    const panel = within(screen.getByRole("complementary", { name: "On this quote" }));
    expect(within(panel.getByRole("region", { name: "The quote" })).queryByText(/^Labour/)).toBeNull();
    const choices = within(panel.getByRole("region", { name: "The proposal's choices" }));
    expect(choices.getAllByRole("button").map((b) => b.textContent)).toEqual(["Customer picksOne option", "NotesNone"]);
    expect(choices.getAllByRole("radio").map((b) => b.textContent)).toEqual(["Small job", "Construction", "Business"]);
    /* the kind of job is one of three, the one it is checked, and a press
       sends the kind alone: its stages come from Templates as it's saved
       (the payment switch, 29 November 2026) */
    const pay = within(choices.getByRole("radiogroup", { name: "Payment" }));
    expect(pay.getByRole("radio", { name: "Small job" })).toHaveAttribute("aria-checked", "true");
    const posts = (global as unknown as { fetch: jest.Mock }).fetch;
    fireEvent.click(pay.getByRole("radio", { name: "Construction" }));
    await waitFor(() => expect(posts.mock.calls.some((c) => typeof c[1]?.body === "string" && c[1].body.includes('"payment":{"preset":"domestic_construction"}'))).toBe(true));
    /* the price broken down, off as every quote starts, one press to show it
       (Isaac, 30 November 2026, on 3569: "Client wants a breakdown of quote") */
    const breakdown = choices.getByRole("switch", { name: "Not shown" });
    expect(breakdown).toHaveAttribute("aria-checked", "false");
    await waitFor(() => expect(breakdown).not.toBeDisabled());
    fireEvent.click(breakdown);
    await waitFor(() => expect(posts.mock.calls.some((c) => typeof c[1]?.body === "string" && c[1].body.includes('"breakdown":true'))).toBe(true));
    fireEvent.click(within(tabs).getByRole("tab", { name: "Breakdown" }));
    expect(screen.queryByRole("article", { name: "The proposal" })).not.toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "On this quote" })).toBeInTheDocument();
  });

  /* the customer's yes is said once, pinned over the panel, with Undo
     beside it; the foot is the ServiceM8 card alone, and Update quote is in
     the head's Actions (Isaac, 1 December 2026, on 3625: "the greens are too
     close", then 1). It tells the tab's head no word for it, and no title:
     the proposal's is written to the customer, never a fact for the head
     (bug 57) */
  it("in its own tab, says Manually accepted once over the panel, leaves the foot to ServiceM8, and puts Update quote in the head's Actions", async () => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ json: async () => ({ ...view([indoor]), approved: true, accepted: [0], acceptedMark: { at: "2026-12-01T03:00:00Z", by: "u-1" }, proposal: null }) }));
    const onStage = jest.fn();
    render(<QuoteLinesFace job="job-3377" price={pricedWhole} onPriced={jest.fn()} onStage={onStage} meta={{ title: "Air conditioning for 12 Smith St", client: "Jo Bloggs", site: "12 Smith St", jobNumber: "3377" }} />);
    const group = await screen.findByRole("group", { name: "The next step" });
    expect(within(group).queryByRole("button", { name: "Update quote" })).toBeNull();
    expect(within(group).queryByRole("button", { name: "Manually decline" })).toBeNull();
    await waitFor(() => expect(headActs(onStage)).toEqual([{ key: "update", label: "Update quote" }]));
    /* Share stands over the Proposal's page, not in the foot or the head
       (Isaac, 21 November 2026: "share could be in proposal view?") */
    expect(within(group).queryByRole("button", { name: "Share" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Proposal" }));
    const bar = (await screen.findByRole("button", { name: "Share" })).closest(".qc-fmt");
    expect(bar).not.toBeNull();
    const yes = screen.getByText("Manually accepted").closest(".qc-yes") as HTMLElement;
    expect(within(yes).getByText("Tue 1 Dec")).toBeInTheDocument();
    expect(within(yes).getByRole("button", { name: "Undo accepted" })).toBeInTheDocument();
    expect(screen.queryByText("Customer accepted")).toBeNull();
    await waitFor(() => expect(onStage).toHaveBeenLastCalledWith(expect.objectContaining({ word: "", good: true, undo: null })));
    expect(onStage.mock.calls.at(-1)![0]).not.toHaveProperty("title");
  });

  /* THE QUOTE'S TAB AS AN IPAD AND AN IPHONE (Isaac, 20 and 21 November
     2026: "pretend that this section is on an ipad", "and the right panel
     is on an iphone", "B but better", "Build all three" to
     https://claude.ai/artifact/EAB8Y8FsbnPbcuBXKDhT93) */
  describe("the quote's own tab, laid out as an iPad and an iPhone", () => {
    const second = line({ id: "o2", optionIndex: 1, system: "Existing system", group: "Pipe, power and controls", name: "Refrigerant", code: "R-10", kind: "material", costCents: 5000 });
    const twoBuilds = [wholeBuild, priceBuildUp([buildLineOf(second)], [{ stage: "Commissioning", people: 1, days: 0.625 }], settings)];
    const two: QuotePrice = { ok: true, chargeOutCents: 14000, options: twoBuilds.map((b, i) => ({ name: `Option ${i + 1}`, build: b, unpriced: [], rows: 1, labourFrom: "you", profit: { costCents: 1, profitCents: 26688, pct: 20, targetPct: 20, hourCostCents: 11200, short: null } })) };
    const open = (answer: Record<string, unknown> = {}) => {
      (global as unknown as { fetch: unknown }).fetch = jest.fn(async (_url: string, init?: { body?: string }) => {
        if (init?.body) posted.push(JSON.parse(init.body));
        return { json: async () => ({ ...view([indoor, second]), optionNames: ["Ducted, downstairs", "Repair the existing system"], suppliers: [{ key: "reece", name: "Reece" }], supplier: null, ...answer }) };
      });
      render(<QuoteLinesFace job="job-3377" price={two} onPriced={jest.fn()} meta={{ title: "Quote", client: "Bloggs, Jo", site: "12 Smith St", jobNumber: "3377" }} />);
    };

    it("says the total on one card, every figure in a column, and no Units row at $0", async () => {
      open();
      const slider = await screen.findByRole("tablist", { name: "Options" });
      fireEvent.click(within(slider).getByRole("tab", { name: /^Option 2/ }));
      const card = within(screen.getByRole("region", { name: "The quote" }));
      expect(card.getByText("Total ex GST").nextElementSibling).toHaveTextContent(cents2(twoBuilds[1]!.exGstCents));
      expect(card.getByText("Inc GST").nextElementSibling).toHaveTextContent(cents2(twoBuilds[1]!.incGstCents));
      /* option 2 has no units: the row isn't drawn; option 1 has */
      expect(card.queryByText("Units")).toBeNull();
      expect(card.getByText("Materials")).toBeInTheDocument();
      expect(card.getByText("Labour")).toBeInTheDocument();
      /* at its target the profit says its figure and no more */
      expect(card.getByText("Profit in that, 20%").nextElementSibling).toHaveClass("good");
      expect(card.queryByText(/your 20%/)).toBeNull();
      fireEvent.click(within(slider).getByRole("tab", { name: /^Option 1/ }));
      expect(card.getByText("Units")).toBeInTheDocument();
    });

    it("says where it's up to as rows: the last step done, what needs a look, what's next", async () => {
      open({ approved: true, proposal: null });
      const where = within(await screen.findByRole("region", { name: "Where it's up to" }));
      await where.findByText("Ready to send");
      const rows = where.getAllByRole("listitem").map((li) => li.textContent);
      expect(rows[0]).toMatch(/^Ready to send/);
      expect(rows.at(-1)).toBe("SentNot yet");
      /* not all seven: Brief, Scope and Priced are behind it */
      expect(where.queryByText("Brief")).toBeNull();
      expect(where.queryByText("Priced")).toBeNull();
    });

    it("picks an option on Breakdown's slider, each with its total, and adds one from the quiet button beside it", async () => {
      open();
      const slider = within(await screen.findByRole("tablist", { name: "Options" }));
      expect(slider.getAllByRole("tab").map((t) => t.textContent)).toEqual([`Option 1${cents2(twoBuilds[0]!.exGstCents)}`, `Option 2${cents2(twoBuilds[1]!.exGstCents)}`]);
      expect(slider.getByRole("tab", { name: /^Option 1/ })).toHaveAttribute("aria-selected", "true");
      /* the open option's name is the title, typed on */
      expect(screen.getByRole("heading", { name: "Ducted, downstairs" })).toHaveAttribute("contenteditable");
      fireEvent.click(slider.getByRole("tab", { name: /^Option 2/ }));
      expect(screen.getByRole("heading", { name: "Repair the existing system" })).toBeInTheDocument();
      /* the rail's own list of options isn't drawn twice */
      expect(screen.queryByRole("region", { name: "Options" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Add an option" }));
      await act(async () => {
        fireEvent.click(screen.getByRole("menuitem", { name: "Copy option 1 to a new option" }));
      });
      expect(posted).toContainEqual({ job: "job-3377", op: "copy", from: 0, to: 2 });
    });

    it("adds from one Add beside the book search, and draws no column heads until a system opens", async () => {
      open();
      await screen.findByRole("tablist", { name: "Options" });
      expect(screen.queryByRole("columnheader", { name: "Qty" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Add a line by hand" })).toBeNull();
      fireEvent.click(within(screen.getByRole("region", { name: "Add a line" })).getByRole("button", { name: "Add" }));
      expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["A line by hand", "Labour", "A provisional sum", "A kit"]);
      await act(async () => {
        fireEvent.click(screen.getByRole("menuitem", { name: "A line by hand" }));
      });
      expect(posted).toContainEqual(expect.objectContaining({ op: "add", line: expect.objectContaining({ name: "A line by hand", source: "by_hand" }) }));
      /* a system is one row, its groups under its name and its total once */
      const system = screen.getByRole("button", { name: /^Downstairs/, expanded: false });
      expect(system).toHaveTextContent(/^DownstairsUnits\$/);
      fireEvent.click(system);
      expect(screen.getByRole("columnheader", { name: "Qty" })).toBeInTheDocument();
      expect(screen.getByText("Ducted indoor, under the floor")).toBeInTheDocument();
    });

    it("keeps where a line goes, who it buys from, what's missing and the changes as This option's rows, each opening", async () => {
      open();
      const slider = await screen.findByRole("tablist", { name: "Options" });
      fireEvent.click(within(slider).getByRole("tab", { name: /^Option 2/ }));
      expect(screen.getByRole("button", { name: /^New lines go in/ })).toHaveTextContent("New lines go inWhole job");
      fireEvent.click(screen.getByRole("button", { name: /^Buy from/ }));
      await act(async () => {
        fireEvent.click(screen.getByRole("menuitem", { name: "Reece, else the lowest" }));
      });
      expect(posted).toContainEqual({ job: "job-3377", op: "supplier", key: "reece" });
      /* what option 1 has that this one doesn't: one row that opens to the names */
      const missing = screen.getByRole("button", { name: /^Not in this option/ });
      expect(missing).toHaveTextContent("Not in this option1 line");
      expect(screen.queryByRole("list", { name: "Not in this option" })).toBeNull();
      fireEvent.click(missing);
      expect(screen.getByRole("list", { name: "Not in this option" })).toHaveTextContent("Ducted indoor, under the floor");
      /* Changes is shut as the page opens, and opens to every change and its Undo */
      const changes = screen.getByRole("button", { name: /^Changes/ });
      expect(changes).toHaveTextContent("Changes2");
      expect(changes).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByRole("list", { name: "Changes" })).toBeNull();
      fireEvent.click(changes);
      expect(within(screen.getByRole("list", { name: "Changes" })).getAllByRole("button", { name: "Undo" })).toHaveLength(2);
    });

    it("names who a sent quote went to in the Update dialog: the given name of \"Bloggs, Jo\"", async () => {
      const { sentTo } = jest.requireActual("../quote-lines-face") as typeof import("../quote-lines-face");
      expect(sentTo("Bloggs, Jo")).toBe("Jo");
      expect(sentTo("Example Building Co")).toBe("Example Building Co");
      expect(sentTo("Jo Bloggs")).toBe("Jo Bloggs");
      expect(sentTo(null)).toBe("the customer");
    });
  });

  /* layout B (Isaac, 21 October 2026): "Price on top, buttons pinned" */
  it("pins the next step at the panel's foot, out of its scroll, the main button", async () => {
    mountPriced();
    await linesRead();
    const group = screen.getByRole("group", { name: "The next step" });
    const approve = within(group).getByRole("button", { name: "Mark ready to send" });
    expect(approve).toHaveClass("pt-btn--main", "pt-btn--36");
    expect(approve).toBeEnabled();
    expect(within(group).getAllByRole("button")).toHaveLength(1);
    const rail = screen.getByRole("complementary", { name: "On this quote" });
    expect(rail.lastElementChild).toBe(group);
    expect(group.closest(".qc-scroll")).toBeNull();
    /* nothing left: no orange line */
    expect(within(group).queryByText(/to price|to answer/)).toBeNull();
  });

  it("holds Approve quote back while anything on the option is left to price, and says what in orange", async () => {
    mountPriced(price);
    await linesRead();
    expect(screen.getByRole("button", { name: "Mark ready to send" })).toBeDisabled();
    expect(screen.getByText("2 lines to price").closest(".pt-state")).toHaveClass("pt-state--look");
  });

  it("holds Approve back while the quote has no lines", async () => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ json: async () => view([]) }));
    render(<QuoteLinesFace job="job-3377" price={pricedWhole} onPriced={jest.fn()} />);
    await screen.findByText("No lines yet.");
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Preview quote" })).toBeNull();
  });

  it("says Ready to send in the steps once it's marked, the foot Customer accepted, and Update quote in the head's Actions (T3)", async () => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ json: async () => ({ ...view([indoor]), approved: true, proposal: null }) }));
    const onStage = jest.fn();
    render(<QuoteLinesFace job="job-3377" price={pricedWhole} onPriced={jest.fn()} onStage={onStage} />);
    const where = within(await screen.findByRole("region", { name: "Where it's up to" }));
    expect((await where.findByText("Ready to send")).closest("li")).toHaveClass("done");
    expect(screen.queryByRole("button", { name: /Approve|Mark ready to send/ })).toBeNull();
    /* the client can say yes now, and the quote can change */
    const group = within(await screen.findByRole("group", { name: "The next step" }));
    expect(group.getAllByRole("button").map((b) => b.textContent)).toEqual(["Manually accept"]);
    await waitFor(() => expect(headActs(onStage)).toEqual([{ key: "update", label: "Update quote" }]));
  });

  /* Isaac, 21 October 2026: "share becomes available once approved" */
  it("offers Share only once it's approved: the PDF, or the quote's link", async () => {
    const first = render(<QuoteLinesFace job="job-3377" price={pricedWhole} onPriced={jest.fn()} />);
    expect(await screen.findByRole("button", { name: "Mark ready to send" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Proposal" }));
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
    first.unmount();
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ json: async () => ({ ...view([indoor]), approved: true, proposal: null }) }));
    render(<QuoteLinesFace job="job-3377" price={pricedWhole} onPriced={jest.fn()} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Proposal" }));
    /* over the Proposal's page, in its bar */
    const share = await screen.findByRole("button", { name: "Share" });
    expect(share.closest(".qc-fmt")).not.toBeNull();
    fireEvent.click(share);
    const menu = within(screen.getByRole("menu", { name: "Share the quote" }));
    expect(menu.getByRole("menuitem", { name: /Download PDF/ })).toBeInTheDocument();
    expect(menu.getByRole("menuitem", { name: /Copy the quote's link/ })).toBeInTheDocument();
  });

  it("makes Send to ServiceM8 the next step once it's ready, in the ServiceM8 card, told whether it went", async () => {
    const sendQuote = jest.fn((_onSent: () => void, sentAt: string | null, frame: (p: { slot: React.ReactNode; details: React.ReactNode }) => React.ReactNode) =>
      frame({ slot: <button type="button">{sentAt ? `Sent ${sentAt}` : "Send to ServiceM8"}</button>, details: null })
    );
    let sent: Record<string, unknown> | null = null;
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ json: async () => ({ ...view([indoor]), approved: true, proposal: null, sent }) }));
    const { unmount } = render(<QuoteLinesFace job="job-3377" price={pricedWhole} onPriced={jest.fn()} sendQuote={sendQuote} />);
    const group = within(await screen.findByRole("group", { name: "The next step" }));
    expect(await group.findByRole("button", { name: "Send to ServiceM8" })).toBeInTheDocument();
    unmount();
    /* a trial run went nowhere: still to send */
    sent = { at: "2026-10-21T04:00:00Z", by: "u-isaac", trial: true };
    const trial = render(<QuoteLinesFace job="job-3377" price={pricedWhole} onPriced={jest.fn()} sendQuote={sendQuote} />);
    expect(await screen.findByRole("button", { name: "Send to ServiceM8" })).toBeInTheDocument();
    trial.unmount();
    sent = { at: "2026-10-21T04:00:00Z", by: "u-isaac", trial: false };
    render(<QuoteLinesFace job="job-3377" price={pricedWhole} onPriced={jest.fn()} sendQuote={sendQuote} />);
    /* gone for real: Where it's up to says Status · Sent to ServiceM8, once, and the foot moves on to the customer's yes */
    const where = within(screen.getByRole("region", { name: "Where it's up to" }));
    expect((await where.findByText("Sent to ServiceM8")).closest("li")).toHaveTextContent("StatusSent to ServiceM8");
    expect(where.queryByText("Sent")).toBeNull();
    expect(where.queryByText("Customer accepted")).toBeNull();
    expect(within(await screen.findByRole("group", { name: "The next step" })).getByRole("button", { name: "Manually accept" })).toBeInTheDocument();
    /* and the ServiceM8 card's Details says this quote went, and what it came to */
    fireEvent.click(within(screen.getByRole("region", { name: "ServiceM8" })).getByRole("button", { name: "Details" }));
    const card = within(await screen.findByRole("dialog", { name: "ServiceM8" }));
    expect(card.getByText("This quote, sent Wed 21 Oct")).toBeInTheDocument();
    expect(card.getByText("This quote, sent Wed 21 Oct").nextElementSibling).toHaveTextContent(/^\$[\d,]+\.\d{2} inc GST$/);
  });

  it("holds Approve quote back while Tiff's questions are open, and counts them", async () => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async (url: string) => ({
      json: async () =>
        String(url).startsWith("/api/workboard/quote-session")
          ? {
              ok: true,
              on: true,
              working: false,
              me: "u-isaac",
              names: {},
              events: [
                { id: 1, turnId: "t1", kind: "question", author: "tiff", at: "", body: { question: "Single or three phase?", answers: [] } },
                { id: 2, turnId: "t1", kind: "question", author: "tiff", at: "", body: { question: "How far to the board?", answers: [] } },
              ],
              questions: { 1: { deltas: [], answered: null }, 2: { deltas: [], answered: null } },
            }
          : view([indoor]),
    }));
    render(<QuoteLinesFace job="job-3377" price={pricedWhole} onPriced={jest.fn()} />);
    /* answering them is the next step, as on the phone: one button, to her questions */
    expect(await screen.findByRole("button", { name: "Settle 2 questions" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Mark ready to send" })).not.toBeInTheDocument();
  });
});

describe("watching her build it (5.2)", () => {
  it("lists her parts under the total: done with its price, the one she's on, what's to come", async () => {
    const plan = { name: "plan_parts", label: "Planned the quote", ok: true, detail: { option: 0, parts: [{ system: "Downstairs", group: "Units", detail: "PEA-M125HAA" }, { system: "Core holes", group: "Core holes" }, { system: "", group: "Labour" }] } };
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async (url: string) => ({
      json: async () =>
        String(url).startsWith("/api/workboard/quote-session")
          ? { ok: true, on: true, working: true, spentUsd: 0, me: "u-isaac", names: {}, events: [{ id: 1, turnId: "t1", kind: "tool", author: "tiff", at: "", body: plan }] }
          : view([indoor, core]),
    }));
    face();
    const list = await screen.findByRole("region", { name: "Building the quote" });
    expect(list).toHaveTextContent("1 of 3 parts done");
    const rows = within(list).getAllByRole("listitem");
    expect(rows[0]).toHaveClass("done");
    expect(rows[0]).toHaveTextContent("$1,334.38");
    expect(rows[1]).toHaveClass("now");
    expect(rows[1]).toHaveTextContent("1 item so far");
    expect(rows[2]).not.toHaveClass("done");
  });
});

it("on the proposal, reviews every option before it's approved (11.1)", async () => {
  const second = { ...core, id: "l3", optionIndex: 1, name: "Core hole 100 mm" };
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ json: async () => view([indoor, core, second]) }));
  render(<QuoteLinesFace job="job-3377" price={price} onPriced={jest.fn()} />);
  fireEvent.click(await screen.findByRole("tab", { name: "Proposal" }));
  expect(screen.getByRole("list", { name: "Before you approve" })).toBeInTheDocument();
  expect(screen.getByText("Option 1: Core hole 200 mm: not known yet")).toBeInTheDocument();
  expect(screen.getByText("Option 2: Core hole 100 mm: not known yet")).toBeInTheDocument();
});

describe("a labour line's tasks under it (slice 8.2)", () => {
  const visit = {
    stage: "Rough-in",
    people: 2,
    dayHours: 8,
    tasks: [
      { task: "Travel and setup", hours: 5, was: null, byHand: false },
      { task: "Sandstone core hole", hours: 6, was: 4, byHand: true },
    ],
  };
  const rough = line({ id: "l9", system: "", group: "Labour", name: "Rough-in: 2 people, 1 day", code: null, supplierKey: null, kind: "labour", qty: 11, unit: "h", costCents: 11200, source: "assumed", why: "Worked out task by task", visit });
  const labourOnly = () => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async (_url: string, init?: { body?: string }) => {
      if (init?.body) posted.push(JSON.parse(init.body));
      return { json: async () => view([rough]) };
    });
  };

  it("shows each task with its hours, says what a person changed, and the line's hours are its tasks'", async () => {
    labourOnly();
    face();
    await openGroup("Labour");
    const list = screen.getByRole("list", { name: "The tasks in Rough-in: 2 people, 1 day" });
    expect(within(list).getByLabelText("Hours for Travel and setup")).toHaveValue("5 h");
    expect(within(list).getByText("Changed, was 4 h")).toBeInTheDocument();
    expect(screen.getByText("11 h, 2 people for half a day")).toBeInTheDocument();
    /* read, not typed: a change is to a task */
    expect(screen.queryByLabelText("Quantity of Rough-in: 2 people, 1 day")).toBeNull();
  });

  it("an hour typed changes the line's tasks, keeping what Tiff had", async () => {
    labourOnly();
    face();
    await openGroup("Labour");
    const hours = screen.getByLabelText("Hours for Travel and setup");
    fireEvent.change(hours, { target: { value: "7" } });
    await act(async () => {
      fireEvent.blur(hours);
    });
    expect(posted).toContainEqual({
      job: "job-3377",
      op: "change",
      id: "l9",
      version: 1,
      patch: { visit: { ...visit, tasks: [{ task: "Travel and setup", hours: 7, was: 5, byHand: true }, visit.tasks[1]] } },
    });
  });

  it("adds a task with its hours, and takes one off", async () => {
    labourOnly();
    face();
    await openGroup("Labour");
    fireEvent.click(screen.getByRole("button", { name: "Add a task" }));
    fireEvent.change(screen.getByLabelText("The task"), { target: { value: "Scaffold" } });
    const h = screen.getByLabelText("Its hours");
    fireEvent.change(h, { target: { value: "3" } });
    await act(async () => {
      fireEvent.keyDown(h, { key: "Enter" });
    });
    expect(posted).toContainEqual(expect.objectContaining({ op: "change", id: "l9", patch: { visit: { ...visit, tasks: [...visit.tasks, { task: "Scaffold", hours: 3, was: null, byHand: true }] } } }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Take Travel and setup off" }));
    });
    expect(posted).toContainEqual(expect.objectContaining({ op: "change", id: "l9", patch: { visit: { ...visit, tasks: [visit.tasks[1]] } } }));
  });
});

/* the panel's card (Isaac, 2026-10-13, the chat-first page; one white card
   the panel's width since 20 November 2026) */
describe("the quote card", () => {
  const only = (lines: QuoteLine[], extra: Record<string, unknown> = {}) => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ json: async () => ({ ...view(lines), ...extra }) }));
  };
  const cardIn = () => within(screen.getByRole("region", { name: "The quote" }));
  /* the indoor unit and a day's labour, every line priced: nothing left */
  const whole = priceBuildUp([buildLineOf(indoor)], [{ stage: "Install", people: 1, days: 1 }], settings);
  const pricedAt = (profit: Record<string, unknown>) =>
    render(
      <QuoteLinesFace
        job="job-3377"
        price={{ ok: true, options: [{ name: "Option 1", build: whole, unpriced: [], rows: 2, labourFrom: "you", profit: { costCents: 106750, profitCents: 26688, pct: 20, targetPct: 20, hourCostCents: 11200, short: null, ...profit } }], chargeOutCents: 14000 }}
        onPriced={jest.fn()}
      />
    );

  it("says the profit in green at or over the target, and no more", async () => {
    only([indoor]);
    pricedAt({});
    await linesRead();
    const profit = cardIn().getByText("Profit in that, 20%").nextElementSibling!;
    expect(profit).toHaveTextContent("$266.88");
    expect(profit).toHaveClass("good");
    expect(cardIn().queryByText(/your 20%/)).toBeNull();
    expect(cardIn().getByText("Units").nextElementSibling).toHaveTextContent("$1,334.38");
  });

  it("says how far under the target it is, in amber, and the price that would meet it", async () => {
    only([indoor]);
    pricedAt({ targetPct: 30, short: { cents: 18062, priceCents: 152500 } });
    await linesRead();
    const word = cardIn().getByText("Under your 30% target by $180.62. $1,525.00 ex GST would meet it");
    expect(word.closest(".pt-state")).toHaveClass("pt-state--look");
    expect(cardIn().getByText("Profit in that, 20%").nextElementSibling).toHaveClass("look");
  });

  /* a price to meet the target, worked out from part of the quote, is a wrong price */
  it("claims no state, and no price to meet the target, while anything is still to price", async () => {
    only([indoor, core]);
    const short = { ...(price as Extract<QuotePrice, { ok: true }>).options[0]!, profit: { costCents: 106750, profitCents: 26688, pct: 20, targetPct: 30, hourCostCents: 11200, short: { cents: 18062, priceCents: 152500 } } };
    render(<QuoteLinesFace job="job-3377" price={{ ok: true, options: [short], chargeOutCents: 14000 }} onPriced={jest.fn()} />);
    await linesRead();
    const profit = cardIn().getByText("Profit so far, 20%").nextElementSibling!;
    expect(profit).toHaveTextContent("$266.88");
    expect(profit).not.toHaveClass("look");
    expect(cardIn().queryByText(/would meet it/)).toBeNull();
    expect(cardIn().queryByText(/under your/i)).toBeNull();
  });

  /* the groups are the line items' to say, once */
  it("leaves the groups to the line items, and with no target says the figures alone", async () => {
    only([indoor]);
    const damper = { key: "d", group: "Ductwork and grilles", name: "Damper", code: "QZD1024V", supplierKey: null, qty: 5, unitBuyCents: 4521, kind: "material" as const, duct: true };
    const pipe = { key: "p", group: "Pipe, power and controls", name: "Pipe", code: "9800008-1", supplierKey: null, qty: 1, unitBuyCents: 13694, kind: "material" as const };
    const b = priceBuildUp([buildLineOf(indoor), pipe, damper], [{ stage: "Install", people: 1, days: 2 }], { ...settings, contingency: { pct: 15, hours: 3 } });
    const profit = { costCents: 0, profitCents: 50000, pct: 12.3, targetPct: null, hourCostCents: 11200, short: null };
    render(<QuoteLinesFace job="job-3377" price={{ ok: true, options: [{ name: "Option 1", build: b, unpriced: [], rows: 3, labourFrom: "you", profit }], chargeOutCents: 14000 }} onPriced={jest.fn()} />);
    await linesRead();
    expect(cardIn().queryByText("Ductwork and grilles")).toBeNull();
    /* no target: the figures alone, in no state's colour */
    const figure = cardIn().getByText("Profit in that, 12.3%").nextElementSibling!;
    expect(figure).not.toHaveClass("good");
    expect(figure).not.toHaveClass("look");
    expect(cardIn().queryByText(/your \d+%/)).toBeNull();
  });

  /* on Breakdown the slider picks and the card says which; on the Proposal
     its quiet word opens every option and its total */
  it("says which option it totals, and picks another from its word on the Proposal", async () => {
    only([indoor, { ...indoor, id: "l3", optionIndex: 1 }], { optionNames: ["Mitsubishi Electric ducted", ""] });
    face();
    fireEvent.click(within(await screen.findByRole("tablist", { name: "Options" })).getByRole("tab", { name: /^Option 2/ }));
    expect(cardIn().getByText("Option 2")).toBeInTheDocument();
    expect(cardIn().queryByRole("button", { name: "Option 2" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Proposal" }));
    fireEvent.click(cardIn().getByRole("button", { name: "Option 2" }));
    const first = screen.getByRole("menuitem", { name: /^Option 1, \$[\d,]+\.\d\d/ });
    expect(first).toHaveTextContent("Mitsubishi Electric ducted");
    fireEvent.click(first);
    expect(cardIn().getByRole("button", { name: "Option 1" })).toBeInTheDocument();
  });

  it("keeps today's words while Quoting isn't set", async () => {
    only([indoor]);
    render(<QuoteLinesFace job="job-3377" price={{ ok: false, unset: ["rate", "hours"] }} onPriced={jest.fn()} />);
    await linesRead();
    expect(cardIn().getByText("Not set")).toBeInTheDocument();
    expect(cardIn().getByText("Set a charge-out rate and a working day in Quoting to price this quote.")).toBeInTheDocument();
  });
});

it("shows an estimate on its line and in To confirm, and confirms it from there", async () => {
  const cons = line({ id: "l7", system: "Downstairs", group: "Allowances", name: "Consumables", code: null, supplierKey: null, kind: "material", costCents: 1542, source: "assumed", why: "An estimate from your book: duct tape, cable ties, silicone", estimate: true });
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async (_url: string, init?: { body?: string }) => {
    if (init?.body) posted.push(JSON.parse(init.body));
    return { json: async () => view([indoor, cons]) };
  });
  face();
  await openGroup("Allowances");
  expect(screen.getByText("Estimate")).toBeInTheDocument();
  expect(screen.getByText("Consumables: An estimate from your book: duct tape, cable ties, silicone")).toBeInTheDocument();
  /* Scope needs a look: something's still to settle */
  expect(within(screen.getByRole("list", { name: "Where the quote is" })).getByText("Scope").closest("li")).toHaveClass("look");
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
  });
  expect(posted).toContainEqual({ job: "job-3377", op: "change", id: "l7", version: 1, patch: { estimate: false }, why: "Confirmed the estimate" });
});

/* Isaac, 2026-10-10: "show me how that workflow goes from a completed quote
   to update quote, even after it's been approved… it'll be variation then" */
describe("a variation to the accepted quote", () => {
  const settings2 = { unitMarkupPct: 25, materialMarkupPct: 40, chargeOutCents: 14000, dayHours: 8, contingency: null };
  const diffuser = line({ id: "d1", group: "Ductwork and grilles", name: "CONE DIFFUSER PLASTIC 200", code: "CD200", kind: "material", qty: 3, costCents: 1289, source: "assumed", why: "" });
  const varied = [line({ ...indoor, id: "v1", optionIndex: 1 }), line({ ...diffuser, id: "v2", optionIndex: 1, qty: 4 })];
  const priceFor = (ls: QuoteLine[]) => ({
    ok: true as const,
    chargeOutCents: 14000,
    options: [0, 1]
      .filter((i) => ls.some((l) => l.optionIndex === i))
      .map((i) => ({ name: `Option ${i + 1}`, build: priceBuildUp(ls.filter((l) => l.optionIndex === i).map(buildLineOf), [], settings2), unpriced: [], rows: 1, labourFrom: "none" as const, profit: null })),
  });
  const variation = { n: 1, option: 1, of: 0, what: "Client wants the upstairs hallway done too.", startedAt: "2026-10-15T00:00:00Z", startedBy: "u-isaac", approvedAt: null, acceptedAt: null };

  it("starts from Update quote on an accepted quote, asking what's changing", async () => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async (_url: string, init?: { body?: string }) => {
      if (init?.body) posted.push(JSON.parse(init.body));
      return { json: async () => (init?.body ? { ...view([indoor, diffuser, ...varied]), accepted: [0], variations: [variation], opened: 1 } : { ...view([indoor, diffuser]), accepted: [0] }) };
    });
    const onStage = jest.fn();
    render(<QuoteLinesFace job="job-3377" price={priceFor([indoor, diffuser])} onPriced={jest.fn()} onStage={onStage} />);
    /* Update quote is in the head's Actions */
    await waitFor(() => expect(headActs(onStage)).toContainEqual({ key: "update", label: "Update quote" }));
    await pressHead(onStage, "update");
    const dialog = screen.getByRole("dialog", { name: "Update the quote" });
    expect(within(dialog).getByText(/^The quote is accepted and stays as it is\. This starts a variation, priced as the difference, which the customer accepts on its own\.$/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("What to change"), { target: { value: "Client wants the upstairs hallway done too." } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Start variation 1" }));
    });
    expect(posted).toContainEqual({ job: "job-3377", op: "variation", what: "Client wants the upstairs hallway done too." });
  });

  it("says its own price as the difference, what it adds or changes, and goes to the client on its own paper", async () => {
    let approvedAt: string | null = null;
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async (_url: string, init?: { body?: string }) => {
      const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      if (body) posted.push(body);
      if (body?.op === "variation-approve") approvedAt = "2026-10-16T00:00:00Z";
      return { json: async () => ({ ...view([indoor, diffuser, ...varied]), accepted: [0], variations: [{ ...variation, approvedAt }], ...(body ? { onJob: { added: 1, removed: 0 } } : {}) }) };
    });
    const onToast = jest.fn();
    render(<QuoteLinesFace job="job-3377" price={priceFor([indoor, diffuser, ...varied])} onPriced={jest.fn()} onToast={onToast} meta={{ title: "Ducted", client: "Adrian", site: null, jobNumber: "3377" }} />);
    const variationTab = within(await screen.findByRole("tablist", { name: "Options" })).getByRole("tab", { name: /^Variation 1/ });
    fireEvent.click(variationTab);
    /* one more diffuser at $12.89 + 40%, the line rounded to the cent */
    expect(variationTab).toHaveTextContent("+$18.04");
    expect(screen.getByText("Variation 1, ex GST")).toBeInTheDocument();
    expect(screen.getByText(/^New total/)).toBeInTheDocument();
    await openGroup("Units");
    await openGroup("Ductwork and grilles");
    expect(document.querySelectorAll(".ql-vs")).toHaveLength(1);
    expect(document.querySelector(".ql-vs")).toHaveTextContent("Changed");
    expect(screen.queryByRole("button", { name: "Update quote" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Proposal" }));
    const paper = within(screen.getByRole("article", { name: "Variation 1" }));
    expect(paper.getByText("Client wants the upstairs hallway done too.")).toBeInTheDocument();
    expect(paper.getByText("CONE DIFFUSER PLASTIC 200")).toBeInTheDocument();
    expect(paper.getByText("+$18.04")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Approve variation" }));
    });
    expect(posted).toContainEqual({ job: "job-3377", op: "variation-approve", option: 1 });
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Mark variation 1 accepted" }));
    });
    expect(posted).toContainEqual({ job: "job-3377", op: "variation-accept", option: 1 });
    expect(onToast).toHaveBeenCalledWith("The variation's new work is on the job's task list, and its new parts on the materials list");
  });
});

/* the round-2 mock: "Before it's accepted (approved or sent), the same
   button makes version 2 of the quote: the approval comes off and it goes
   back through Approve and Send" */
describe("version 2 before it's accepted", () => {
  const kept = {
    n: 1,
    what: "Client wants a bigger unit in the lounge.",
    approvedAt: "2026-10-11T01:00:00Z",
    madeAt: "2026-10-11T02:00:00Z",
    options: [{ name: "Option 1", exGstCents: 133438, incGstCents: 146782, lines: [{ name: "Ducted indoor, under the floor", code: "PEA-M125HAA", qty: 1, unit: "", totalCents: 133438 }] }],
  };
  const onStage = jest.fn();
  const mount = (answer: Record<string, unknown>) => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async (_url: string, init?: { body?: string }) => {
      if (init?.body) posted.push(JSON.parse(init.body));
      return { json: async () => ({ ...view([indoor, core]), ...answer }) };
    });
    render(<QuoteLinesFace job="job-3377" price={price} onPriced={jest.fn()} onStage={onStage} meta={{ title: "Ducted", client: "Adrian", site: null, jobNumber: "3377" }} />);
  };

  it("starts from Update quote on an approved quote nobody has accepted", async () => {
    mount({ approved: true });
    await waitFor(() => expect(headActs(onStage)).toContainEqual({ key: "update", label: "Update quote" }));
    await pressHead(onStage, "update");
    const dialog = screen.getByRole("dialog", { name: "Update the quote" });
    /* two short sentences, in the steps' own names (wording A; "wording is weird") */
    expect(within(dialog).getByText("Version 1 is marked ready to send and stays as it stands. Version 2 starts from it and goes out through Mark ready to send and Send to ServiceM8.")).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent(/Approve and Send/);
    fireEvent.change(within(dialog).getByLabelText("What to change"), { target: { value: "Client wants a bigger unit in the lounge." } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Start version 2" }));
    });
    expect(posted).toContainEqual({ job: "job-3377", op: "version", what: "Client wants a bigger unit in the lounge." });
  });

  it("isn't offered on a quote not yet approved", async () => {
    mount({});
    await screen.findByRole("button", { name: "Mark ready to send" });
    expect(screen.queryByRole("button", { name: "Update quote" })).toBeNull();
    expect(headActs(onStage)).toEqual([]);
  });

  /* the stage line said "Version 2" under Approved until layout B (21
     October 2026) took its words off: the versions are the line items' */
  it("opens a past version as it stood, read only", async () => {
    mount({ versions: [kept] });
    /* This option's Versions row, at the line items' foot */
    fireEvent.click(await screen.findByRole("button", { name: /^Versions/ }));
    const rail = within(screen.getByRole("list", { name: "Versions" }));
    expect(rail.getByText("Option 1: $1,467.82 inc GST")).toBeInTheDocument();
    fireEvent.click(rail.getByRole("button", { name: "Open" }));
    const paper = within(screen.getByRole("article", { name: "Version 1" }));
    expect(paper.getByText("Client wants a bigger unit in the lounge.")).toBeInTheDocument();
    expect(paper.getByText("What changed for version 2")).toBeInTheDocument();
    expect(paper.getByText("Ducted indoor, under the floor")).toBeInTheDocument();
    expect(paper.getByText("$1,467.82")).toBeInTheDocument();
    /* nothing to approve or accept on a kept version */
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Manually accept" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Breakdown" }));
    expect(screen.queryByRole("article", { name: "Version 1" })).not.toBeInTheDocument();
  });
});

/* Isaac, 6 November 2026, on 3054: "Need to be able to remove line items,
   swap them out etc on web and mobile" */
describe("Swap and Remove on a line", () => {
  const twin = line({ id: "l1b", optionIndex: 1 });
  /* a remove answers with its change, so its Undo can name it */
  const withTwin = () => {
    let n = 20;
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async (url: string, init?: { body?: string }) => {
      const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      if (body) posted.push(body);
      const v = view([indoor, core, twin]);
      return {
        json: async () => {
          if (String(url).startsWith("/api/workboard/quote-lookup")) return { ok: true, hits: [] };
          return body?.op === "remove" ? { ...v, changes: [{ id: n++, lineId: body.id, action: "remove", before: {}, after: null, why: "", madeBy: "u-isaac", madeAt: "" }, ...v.changes] } : v;
        },
      };
    });
  };

  it("asks whether a line on both options comes off this one or both, and its toast's Undo puts both back", async () => {
    withTwin();
    const onToast = jest.fn();
    render(<QuoteLinesFace job="job-3377" price={price} onPriced={jest.fn()} onToast={onToast} />);
    await openGroup("Units");
    fireEvent.click(screen.getByRole("button", { name: "Remove Ducted indoor, under the floor" }));
    expect(screen.getByRole("menuitem", { name: "From Option 1" })).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "From both options" }));
    });
    expect(posted).toContainEqual({ job: "job-3377", op: "remove", id: "l1", version: 1 });
    expect(posted).toContainEqual({ job: "job-3377", op: "remove", id: "l1b", version: 1 });
    expect(onToast).toHaveBeenCalledWith("Ducted indoor, under the floor removed from both options", expect.any(Function));
    await act(async () => {
      onToast.mock.calls[0][1]();
    });
    expect(posted.filter((b) => b.op === "undo")).toEqual([
      { job: "job-3377", op: "undo", change: 21 },
      { job: "job-3377", op: "undo", change: 20 },
    ]);
  });

  it("takes a line that's on one option off at a press", async () => {
    const onToast = jest.fn();
    render(<QuoteLinesFace job="job-3377" price={price} onPriced={jest.fn()} onToast={onToast} />);
    await openGroup("Core holes");
    await act(async () => {
      fireEvent.click(within(screen.getByRole("region", { name: "Core holes" })).getByRole("button", { name: "Remove Core hole 200 mm" }));
    });
    expect(screen.queryByRole("menuitem")).toBeNull();
    expect(posted).toContainEqual({ job: "job-3377", op: "remove", id: "l2", version: 1 });
  });

  it("swaps the same line on the other option as well, unless unticked", async () => {
    withTwin();
    (global as unknown as { fetch: jest.Mock }).fetch.mockImplementation(async (url: string, init?: { body?: string }) => {
      if (init?.body) posted.push(JSON.parse(init.body));
      return {
        json: async () =>
          String(url).startsWith("/api/workboard/quote-lookup")
            ? { ok: true, hits: [{ product: { key: "mitsubishi|PEA-M140HAA", name: "PEA-M140HAA", category: "units", offers: [], cheapest: { supplierKey: "mitsubishi", supplierName: "Mitsubishi", code: "PEA-M140HAA", name: "PEA-M140HAA", netCents: 120000 }, preferred: null, brand: null, quotes: 0 }, why: "In your book", buyCents: 120000 }] }
            : view([indoor, core, twin]),
      };
    });
    face();
    await openGroup("Units");
    fireEvent.click(screen.getByRole("button", { name: "Swap Ducted indoor, under the floor" }));
    expect(screen.getByLabelText("On Option 2 as well")).toBeChecked();
    fireEvent.click(await screen.findByRole("button", { name: /PEA-M140HAA/ }));
    await waitFor(() => expect(posted).toContainEqual(expect.objectContaining({ op: "change", id: "l1b", patch: expect.objectContaining({ code: "PEA-M140HAA", costCents: 120000 }) })));
    expect(posted).toContainEqual(expect.objectContaining({ op: "change", id: "l1", patch: expect.objectContaining({ code: "PEA-M140HAA" }) }));
  });

  it("offers Swap and Remove beside Price it on a line nobody knows the price of", async () => {
    face();
    fireEvent.click(await screen.findByRole("button", { name: "Swap" }));
    expect(screen.getByLabelText("Swap Core hole 200 mm for")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "Remove Core hole 200 mm" })[0]!);
    });
    expect(posted).toContainEqual({ job: "job-3377", op: "remove", id: "l2", version: 1 });
  });
});

/* Isaac, 2026-10-11 (3343): "it says its length isn't known yet… doesn't actually give me anywhere to put that" */
it("takes a line nobody knows the price of from To confirm to its own cost box", async () => {
  face();
  const price = await screen.findByRole("button", { name: "Price it" });
  fireEvent.click(price);
  expect(screen.getByLabelText("What one Core hole 200 mm costs you")).toHaveFocus();
});

/* Isaac, 2026-10-12: "For techs who are quoting a job… the money visibility can be hidden" */
it("shows a tech the work without its money: no price head, no cost or sell, no pricing or approving", async () => {
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ json: async () => ({ ...view([{ ...indoor, costCents: 0, sellCents: null }]), money: false }) }));
  render(<QuoteLinesFace job="job-3377" price={null} onPriced={jest.fn()} />);
  await openGroup("Units");
  expect(screen.getByLabelText("Quantity of Ducted indoor, under the floor")).toHaveValue("1");
  expect(screen.queryByLabelText("What one Ducted indoor, under the floor costs you")).toBeNull();
  expect(screen.queryByLabelText("What one Ducted indoor, under the floor sells for")).toBeNull();
  expect(screen.queryByRole("columnheader", { name: "Sell each" })).toBeNull();
  expect(screen.queryByRole("region", { name: "The quote" })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Approve|Mark ready to send/ })).toBeNull();
  expect(screen.queryByLabelText("Search your book for a line to add")).toBeNull();
  expect(screen.queryByRole("tab", { name: "Proposal" })).toBeNull();
  expect(screen.getByRole("group", { name: "The next step" })).toBeEmptyDOMElement();
  expect(screen.queryByRole("button", { name: /Manually accept/ })).toBeNull();
  /* the work is still theirs */
  expect(within(screen.getByRole("region", { name: "Add a line" })).getByRole("button", { name: "Add" })).toBeInTheDocument();
});

/* Isaac, 2026-10-03: "if a quote has been generated in sm8 it should show on
   our quote page"; since 1 December 2026 the ServiceM8 card pinned at the
   panel's foot, under the quote's price, its facts in Details ("pop up for
   remianing info"), its buttons never an underlined link */
it("shows ServiceM8's quote in the ServiceM8 card's Details, its value and day as a row, its PDF and the job opening from the card", async () => {
  const paper = {
    remoteId: "att-q",
    name: "Quote #3377",
    fileType: ".pdf",
    kind: "document" as const,
    origin: "Quote",
    takenAt: "2026-10-01 14:25:35",
    url: "https://files.example/q.pdf",
    width: null,
    height: null,
    fromClaim: null,
  };
  const onOpenPaper = jest.fn();
  const job = "a3539c01-9527-42a6-893b-24376269efbb";
  render(<QuoteLinesFace job={job} price={price} onPriced={jest.fn()} sm8={{ papers: [paper], sentOn: "2026-10-01", value: "$45,430 inc GST" }} onOpenPaper={onOpenPaper} />);
  const group = await screen.findByRole("region", { name: "ServiceM8" });
  expect(within(group).getByRole("heading", { name: "ServiceM8" })).toBeInTheDocument();
  fireEvent.click(within(group).getByRole("button", { name: "Details" }));
  const details = within(await screen.findByRole("dialog", { name: "ServiceM8" }));
  expect(details.getByText("Their quote, sent Thu 1 Oct").parentElement).toHaveTextContent("$45,430 inc GST");
  fireEvent.click(details.getByRole("button", { name: "Close" }));
  /* the rail's card follows the price it sits under */
  const before = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  expect(before(screen.getByRole("region", { name: "The quote" }), group)).toBe(true);
  expect(within(group).getByRole("link", { name: "Open in ServiceM8" })).toHaveAttribute("href", `https://go.servicem8.com/OpenJob/${job}`);
  expect(group.querySelector(".pt-link")).toBeNull();
  fireEvent.click(within(group).getByRole("button", { name: "Open their PDF" }));
  expect(onOpenPaper).toHaveBeenCalledWith(paper);
});

/* the row opens its PDF only once it's brought across: until then the PDF
   is a row of its own, with its name and its "not brought across yet" */
it("keeps a ServiceM8 PDF not brought across yet on the page, with nothing to open", async () => {
  const paper = { remoteId: "att-q", name: "Quote #3377", fileType: ".pdf", kind: "document" as const, origin: "Quote", takenAt: "2026-10-01 14:25:35", url: null, width: null, height: null, fromClaim: null };
  render(<QuoteLinesFace job="job-3377" price={price} onPriced={jest.fn()} sm8={{ papers: [paper], sentOn: "2026-10-01", value: null }} />);
  const card = within(await screen.findByRole("region", { name: "ServiceM8" }));
  expect(card.queryByRole("button", { name: "Open their PDF" })).toBeNull();
  fireEvent.click(card.getByRole("button", { name: "Details" }));
  const group = within(await screen.findByRole("dialog", { name: "ServiceM8" }));
  expect(group.getByText("Their quote, sent Thu 1 Oct")).toBeInTheDocument();
  expect(group.getByText("Quote #3377")).toBeInTheDocument();
  expect(group.getByText(/not brought across yet/)).toBeInTheDocument();
});

it("shows no ServiceM8 quote on a job ServiceM8 never quoted", async () => {
  render(<QuoteLinesFace job="job-3377" price={price} onPriced={jest.fn()} sm8={{ papers: [], sentOn: null, value: null }} />);
  expect(await linesRead()).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "ServiceM8" })).toBeNull();
});

/* 2026-10-14: the page knew a tech had no money only once the lines came
   back, so the money columns, the book search and an estimate's Confirm
   (whose change the route strips) showed until then, and the Confirm after */
it("shows no money and no estimate to confirm to someone the server says doesn't see it", async () => {
  const est = line({ id: "l3", system: "Downstairs", group: "Allowances", name: "Consumables", code: null, supplierKey: null, kind: "material", costCents: 6850, source: "assumed", why: "An estimate from your book", estimate: true });
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ json: async () => view([indoor, est]) }));
  render(<QuoteLinesFace job="job-3377" price={null} onPriced={jest.fn()} money={false} />);
  expect(screen.queryByPlaceholderText("Add a line from your book")).toBeNull();
  await openGroup("Units");
  expect(screen.getByText("Ducted indoor, under the floor")).toBeInTheDocument();
  expect(screen.queryByRole("columnheader", { name: "Cost each" })).toBeNull();
  expect(screen.queryByPlaceholderText("Add a line from your book")).toBeNull();
  expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
});

/* THE PAGE TURNED ROUND (Isaac, 2026-10-13, the chat-first quote page): the
   conversation is the main column, the line items a tab away, the rail the
   quote's card */
describe("the page turned round", () => {
  const session = { ok: true, on: true, working: false, spentUsd: 0.71, me: "u-isaac", names: {}, events: [{ id: 1, turnId: "t1", kind: "reply", author: "tiff", at: "", body: { text: "Priced from your book." } }], questions: {} };
  const tiffOn = (spentUsd: number | null = 0.71) => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async (url: string, init?: { body?: string }) => {
      if (init?.body) posted.push(JSON.parse(init.body));
      return { json: async () => (String(url).startsWith("/api/workboard/quote-session") ? { ...session, ...(spentUsd == null ? { spentUsd: undefined } : { spentUsd }) } : view([indoor, core])) };
    });
  };
  const before = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;


  /* "open groups stay open while you're on the page" (2026-10-15) */
  it("keeps a group open while the page is up, to Build and back", async () => {
    tiffOn();
    face();
    const tabs = within(await screen.findByRole("tablist", { name: "The quote" }));
    expect(tabs.getByRole("tab", { name: "Build" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(tabs.getByRole("tab", { name: "Breakdown" }));
    await openGroup("Units");
    fireEvent.click(tabs.getByRole("tab", { name: "Build" }));
    expect(screen.queryByRole("button", { name: "Units" })).toBeNull();
    fireEvent.click(tabs.getByRole("tab", { name: "Breakdown" }));
    expect(screen.getByRole("button", { name: "Units" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText("Quantity of Ducted indoor, under the floor")).toHaveValue("1");
  });

  /* the total at the panel's top, then where it's up to (Isaac, 20 November
     2026, "and the right panel is on an iphone") */
  it("puts the total at the top of the panel, then where it's up to", async () => {
    tiffOn();
    face();
    await screen.findByText("Priced from your book.");
    const rail = within(screen.getByRole("complementary", { name: "On this quote" }));
    expect(before(rail.getByRole("region", { name: "The quote" }), rail.getByRole("region", { name: "Where it's up to" }))).toBe(true);
    expect(within(rail.getByRole("list", { name: "Where the quote is" })).getByText("Brief").closest("li")).toHaveClass("done");
  });

  it("tells the page the quote's state word for the line under the job's name", async () => {
    tiffOn();
    const onStage = jest.fn();
    render(<QuoteLinesFace job="job-3377" price={price} onStage={onStage} onPriced={jest.fn()} />);
    await screen.findByText("Priced from your book.");
    /* the phone's words and its count: the lines still to price, across the options (it said "1 to settle") */
    expect(onStage).toHaveBeenLastCalledWith(expect.objectContaining({ word: "2 to price", settle: true }));
  });


  /* layout B (21 October 2026): what she cost left the rail */
  it("says nothing of what Tiff has cost, even to someone who sees money", async () => {
    tiffOn();
    face();
    expect(await screen.findByText("Priced from your book.")).toBeInTheDocument();
    expect(screen.queryByText(/Tiff on this quote/)).toBeNull();
  });

  it("says nothing of what Tiff has cost to a tech", async () => {
    tiffOn(null);
    render(<QuoteLinesFace job="job-3377" price={null} onPriced={jest.fn()} money={false} />);
    expect(await screen.findByText("Priced from your book.")).toBeInTheDocument();
    expect(screen.queryByText(/Tiff on this quote/)).toBeNull();
    expect(screen.queryByRole("region", { name: "The quote" })).toBeNull();
  });


  it("opens on Breakdown where Tiff isn't on, with no Build, and To confirm in where it's up to", async () => {
    face();
    expect(await linesRead()).toBeInTheDocument();
    const tabs = within(screen.getByRole("tablist", { name: "The quote" }));
    expect(tabs.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Breakdown", "Proposal"]);
    const rail = within(screen.getByRole("complementary", { name: "On this quote" }));
    const where = rail.getByRole("region", { name: "Where it's up to" });
    expect(within(where).getByRole("list", { name: "To confirm" })).toBeInTheDocument();
    expect(before(rail.getByRole("region", { name: "The quote" }), where)).toBe(true);
  });

  it("lays out nothing of the column until it knows whether Tiff is on", () => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(() => new Promise(() => undefined));
    face();
    expect(screen.queryByRole("tablist", { name: "The quote" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Add a line" })).toBeNull();
  });
});

/* the Design step (Isaac, 28 October 2026: "Brief, Scope, Design
   (skippable), Priced, with the Studio opening from the Design step") */
describe("the Design step", () => {
  const answering = (extra: Record<string, unknown>) => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async (_url: string, init?: { body?: string }) => {
      const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      if (body) posted.push(body);
      const skipped = body?.op === "design" ? { noDesign: body.skip ? { at: "2026-10-28T00:00:00Z", by: "u-isaac" } : null } : {};
      return { json: async () => ({ ...view([indoor, core]), ...extra, ...skipped }) };
    });
  };
  const stages = () => screen.getByRole("list", { name: "Where the quote is" });

  it("opens the Studio on the job, or passes the step by and says No design", async () => {
    answering({ designs: [], noDesign: null });
    render(<QuoteLinesFace job="job-3406" price={price} onPriced={jest.fn()} />);
    const group = await screen.findByRole("region", { name: "Design" });
    expect(within(group).getByRole("link", { name: "Design it" })).toHaveAttribute("href", "/dashboard/studio?job=job-3406");
    fireEvent.click(within(group).getByRole("button", { name: "Price without a design" }));
    await waitFor(() => expect(posted).toContainEqual(expect.objectContaining({ op: "design", skip: true })));
    expect(await within(screen.getByRole("region", { name: "Design" })).findByText("Priced without a design")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Design" })).getByRole("link", { name: "Design it" })).toBeInTheDocument();
  });

  it("lists the job's designs, each opening in the Studio", async () => {
    answering({ designs: [{ id: "dsn_1", name: "6 Nostrud Avenue", updatedAt: "2026-10-27T03:00:00Z" }], noDesign: null });
    render(<QuoteLinesFace job="job-3406" price={price} onPriced={jest.fn()} />);
    const group = await screen.findByRole("region", { name: "Design" });
    expect(within(group).getByText("6 Nostrud Avenue")).toBeInTheDocument();
    expect(within(group).getByRole("link", { name: "Open design" })).toHaveAttribute("href", "/dashboard/studio?design=dsn_1");
    expect(within(group).queryByRole("button", { name: "Price without a design" })).toBeNull();
  });

  /* 2749, 28 October 2026: a work order in ServiceM8 has gone on past its
     Design step, though its quote here was never marked accepted */
  it("counts a job won in ServiceM8 as gone on without a design, still offering Design it", async () => {
    answering({ designs: [], noDesign: null });
    render(<QuoteLinesFace job="job-2749" price={price} onPriced={jest.fn()} jobStatus="Work Order" />);
    const group = await screen.findByRole("region", { name: "Design" });
    expect(within(group).getByText("Priced without a design")).toBeInTheDocument();
    expect(within(group).getByRole("link", { name: "Design it" })).toHaveAttribute("href", "/dashboard/studio?job=job-2749");
    expect(within(group).queryByRole("button", { name: "Price without a design" })).toBeNull();
  });

  it("isn't on the quote for someone without the Studio", async () => {
    answering({ designs: null });
    render(<QuoteLinesFace job="job-3406" price={price} onPriced={jest.fn()} />);
    await screen.findByRole("list", { name: "Where the quote is" });
    expect(screen.queryByRole("region", { name: "Design" })).toBeNull();
    expect(within(stages()).queryByText("Design")).toBeNull();
  });
});

/* AFTER IT'S SENT (slice 4, Isaac, 4 November 2026: "yes" to the mock's
   page "After it's sent"): opened from the job's Since the quote, Update
   quote has what's changing written in; starting version 2 asks Tiff to
   price it, and it comes off Since the quote */
describe("after it's sent", () => {
  const study = { text: "Concealed fan coil unit next to the Study", from: "Anna Kettlewell's email, Tue 3 Nov" };
  const brief = { description: "", lede: "", systems: [], added: [study], notOurs: [], clarify: [], updates: [], undoSaid: "", stamp: "s", writtenAt: "", canUndo: false, sincePriced: [study], quoted: { on: "Wed 28 Oct", version: 1 }, accepted: false };
  const session = { ok: true, on: true, working: false, spentUsd: 0, me: "u-isaac", names: {}, events: [], questions: {} };
  beforeEach(() => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async (url: string, init?: { body?: string }) => {
      const body = init?.body ? JSON.parse(init.body) : null;
      if (body) posted.push({ url: String(url).split("?")[0], ...body });
      const answer = String(url).startsWith("/api/workboard/quote-session")
        ? session
        : String(url).startsWith("/api/workboard/job-scope")
          ? { ok: true, scope: body?.off ? { ...brief, sincePriced: [] } : brief }
          : { ...view([indoor, core]), ok: true, approved: true, proposal: null };
      return { json: async () => answer };
    });
  });

  it("opens Update quote from Since the quote, written in, and has Tiff price version 2", async () => {
    render(<QuoteLinesFace job="job-3377" price={price} onPriced={jest.fn()} update />);
    const dialog = within(await screen.findByRole("dialog", { name: "Update the quote" }));
    /* who it went to and the day, then where version 2 goes; nobody named on the job is the customer */
    expect(dialog.getByText("Version 1 went to the customer on Wed 28 Oct and stays as it was sent. Version 2 starts from it and goes out through Mark ready to send and Send to ServiceM8.")).toBeInTheDocument();
    expect(dialog.getByLabelText("What to change")).toHaveValue("Concealed fan coil unit next to the Study (Anna Kettlewell's email, Tue 3 Nov).");
    await act(async () => {
      fireEvent.click(dialog.getByRole("button", { name: "Start version 2" }));
    });
    expect(posted).toContainEqual(expect.objectContaining({ op: "version", what: "Concealed fan coil unit next to the Study (Anna Kettlewell's email, Tue 3 Nov)." }));
    await waitFor(() => expect(posted).toContainEqual(expect.objectContaining({ url: "/api/workboard/quote-session", message: "Price what's been added: Concealed fan coil unit next to the Study." })));
    await waitFor(() => expect(posted).toContainEqual(expect.objectContaining({ url: "/api/workboard/job-scope", off: [study.text], into: 2 })));
  });

  it("says on the rail what's landed since it was sent, with Update quote", async () => {
    render(<QuoteLinesFace job="job-3377" price={price} onPriced={jest.fn()} />);
    expect(await screen.findByRole("heading", { name: "1 added since it was sent" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Price them" })).toBeNull();
    expect(screen.queryByRole("dialog", { name: "Update the quote" })).toBeNull();
    /* one Update quote: the rail's, with what's landed written in */
    expect(screen.getAllByRole("button", { name: "Update quote" })).toHaveLength(1);
    fireEvent.click(within(screen.getByRole("region", { name: "1 added since it was sent" })).getByRole("button", { name: "Update quote" }));
    expect(within(screen.getByRole("dialog", { name: "Update the quote" })).getByLabelText("What to change")).toHaveValue(
      "Concealed fan coil unit next to the Study (Anna Kettlewell's email, Tue 3 Nov).",
    );
  });

  it("leaves what's in version 2 off the rail, and keeps the actions' Update quote", async () => {
    const inV2 = { ...brief, sincePriced: [{ ...study, version: 2 }] };
    (global as unknown as { fetch: jest.Mock }).fetch = jest.fn(async (url: string) => ({
      json: async () =>
        String(url).startsWith("/api/workboard/quote-session")
          ? session
          : String(url).startsWith("/api/workboard/job-scope")
            ? { ok: true, scope: inV2 }
            : { ...view([indoor, core]), ok: true, approved: true, proposal: null },
    }));
    const onStage = jest.fn();
    render(<QuoteLinesFace job="job-3377" price={price} onPriced={jest.fn()} onStage={onStage} />);
    await waitFor(() => expect(headActs(onStage)).toContainEqual({ key: "update", label: "Update quote" }));
    expect(screen.queryByRole("heading", { name: /added since it was/ })).toBeNull();
  });
});

/* THE CUSTOMER'S CHOICES (Isaac, 29 November 2026: "Yes, build it" to the
   Breakdown board): one build, and pick-one groups of its lines that plus
   or minus the price, between Line items and This option */
describe("the customer's choices", () => {
  const KEY = "unit-size-a1b2";
  const sized = { ...indoor, choice: KEY };
  const unitSize = {
    key: KEY,
    name: "Unit size",
    option: 0,
    inPrice: 0,
    alts: [
      { name: "14 kW", lines: ["Ducted indoor, under the floor"] },
      { name: "16 kW", lines: ["Ducted indoor, 16 kW"] },
    ],
  };
  const withChoices: QuotePrice = { ...price, ok: true, options: price.ok ? price.options : [], chargeOutCents: 14000, choices: { diffs: { [KEY]: [0, 41900] }, ranges: { 0: { lowCents: 133500, highCents: 175500, every: true, low: { [KEY]: 0 }, high: { [KEY]: 1 }, lowBuyCents: 106750 } } } };
  const answering = (choices: unknown[], lines: QuoteLine[]) => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async (url: string, init?: { body?: string }) => {
      if (init?.body) posted.push(JSON.parse(init.body));
      return {
        json: async () => (String(url).startsWith("/api/workboard/quote-lookup") ? { ok: true, hits: [] } : { ...view(lines), choices }),
      };
    });
  };
  const choicesHead = () => screen.getByRole("heading", { name: "Choices" });

  it("shows a choice as a row: what's in the price, how many others, and what each other does to the price", async () => {
    answering([unitSize], [sized, core]);
    render(<QuoteLinesFace job="job-3377" price={withChoices} onPriced={jest.fn()} />);
    await linesRead();
    expect(choicesHead()).toBeInTheDocument();
    const row = screen.getByRole("button", { name: /Unit size/ });
    expect(row).toHaveTextContent("14 kW in the price, or 1 other");
    expect(row).toHaveTextContent("+$419.00");
    expect(row).toHaveAttribute("aria-expanded", "false");
    /* between Line items and This option */
    const heads = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(heads.indexOf("Choices")).toBeGreaterThan(heads.indexOf("Line items"));
    expect(heads.indexOf("Choices")).toBeLessThan(heads.indexOf("This option"));
    /* a line in the choice says so under its name */
    await openGroup("Units");
    expect(within(screen.getByRole("region", { name: "Downstairs" })).getByText("Unit size: 14 kW")).toBeInTheDocument();
    /* the panel: the option as built, and the lowest and highest with the customer's choices */
    const card = within(screen.getByRole("region", { name: "The quote" }));
    expect(card.getByText("As built: 14 kW")).toBeInTheDocument();
    const range = within(screen.getByRole("region", { name: "With the customer's choices" }));
    expect(range.getByText("Lowest").nextElementSibling).toHaveTextContent("$1,335.00");
    expect(range.getByText("Highest").nextElementSibling).toHaveTextContent("$1,755.00");
  });

  it("opens to its alternatives, the one in the price ticked, and puts another in the price with a toast whose Undo puts it back", async () => {
    answering([unitSize], [sized, core]);
    const onToast = jest.fn();
    render(<QuoteLinesFace job="job-3377" price={withChoices} onPriced={jest.fn()} onToast={onToast} />);
    await linesRead();
    fireEvent.click(screen.getByRole("button", { name: /Unit size/ }));
    const alts = within(screen.getByRole("group", { name: "Unit size, to pick from" }));
    const now = alts.getByRole("button", { name: /14 kW/ });
    expect(now).toHaveAttribute("aria-pressed", "true");
    expect(now).toHaveTextContent("In the price");
    const other = alts.getByRole("button", { name: /16 kW/ });
    expect(other).toHaveAttribute("aria-pressed", "false");
    expect(other).toHaveTextContent("+$419.00");
    expect(other).toHaveTextContent("Ducted indoor, 16 kW");
    expect(alts.getByRole("button", { name: "Add another" })).toBeInTheDocument();
    /* pressing the one in the price does nothing */
    fireEvent.click(now);
    expect(posted.filter((b) => b.op === "choice-price")).toEqual([]);
    await act(async () => {
      fireEvent.click(other);
    });
    expect(posted).toContainEqual({ job: "job-3377", op: "choice-price", key: KEY, alt: 1, altName: "16 kW" });
    expect(onToast).toHaveBeenCalledWith("Unit size: 16 kW in the price", expect.any(Function));
    await act(async () => {
      onToast.mock.calls[0][1]();
    });
    expect(posted).toContainEqual({ job: "job-3377", op: "choice-price", key: KEY, alt: 0, altName: "14 kW" });
  });

  it("with none, has the label and Add a choice alone; Add a choice ticks the build's lines, grouped as Line items groups them", async () => {
    answering([], [indoor, core]);
    render(<QuoteLinesFace job="job-3377" price={price} onPriced={jest.fn()} />);
    await linesRead();
    expect(choicesHead()).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Choices" })).toBeNull();
    expect(screen.queryByRole("region", { name: "With the customer's choices" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add a choice" }));
    const dialog = within(screen.getByRole("dialog", { name: "Add a choice" }));
    const add = dialog.getByRole("button", { name: "Add the choice" });
    expect(add).toBeDisabled();
    fireEvent.change(dialog.getByLabelText("The choice"), { target: { value: "Core holes" } });
    fireEvent.change(dialog.getByLabelText("In the price now"), { target: { value: "Through sandstone" } });
    /* each system, and its groups, as Line items has them */
    expect(within(dialog.getByRole("group", { name: "Units" })).getByLabelText("Ducted indoor, under the floor")).not.toBeChecked();
    fireEvent.click(within(dialog.getByRole("group", { name: "Core holes" })).getByLabelText("Core hole 200 mm"));
    await act(async () => {
      fireEvent.click(add);
    });
    expect(posted).toContainEqual({ job: "job-3377", op: "choice-add", option: 0, name: "Core holes", inName: "Through sandstone", lineIds: ["l2"] });
  });

  it("names another alternative from Add another, and changes a choice's lines and names in its dialog", async () => {
    answering([unitSize], [sized, core]);
    render(<QuoteLinesFace job="job-3377" price={withChoices} onPriced={jest.fn()} />);
    await linesRead();
    fireEvent.click(screen.getByRole("button", { name: /Unit size/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add another" }));
    const naming = within(screen.getByRole("dialog", { name: "Add to Unit size" }));
    fireEvent.change(naming.getByLabelText("Its name"), { target: { value: "14 kW" } });
    expect(naming.getByText("Unit size has one of that name.")).toBeInTheDocument();
    fireEvent.change(naming.getByLabelText("Its name"), { target: { value: "12 kW" } });
    await act(async () => {
      fireEvent.click(naming.getByRole("button", { name: "Add the alternative" }));
    });
    expect(posted).toContainEqual({ job: "job-3377", op: "choice-alt", key: KEY, name: "12 kW" });

    fireEvent.click(screen.getByRole("button", { name: "Change the choice" }));
    const dialog = within(screen.getByRole("dialog", { name: "Change Unit size" }));
    expect(dialog.getByLabelText("The choice")).toHaveValue("Unit size");
    expect(dialog.getByLabelText("In the price now")).toHaveValue("14 kW");
    expect(dialog.getByLabelText("Ducted indoor, under the floor")).toBeChecked();
    fireEvent.change(dialog.getByLabelText("The alternative 16 kW"), { target: { value: "16 kW, PEA-M160" } });
    fireEvent.click(dialog.getByLabelText("Core hole 200 mm"));
    await act(async () => {
      fireEvent.click(dialog.getByRole("button", { name: "Save the choice" }));
    });
    expect(posted).toContainEqual({ job: "job-3377", op: "choice-name", key: KEY, alt: 1, altName: "16 kW", name: "16 kW, PEA-M160" });
    expect(posted).toContainEqual({ job: "job-3377", op: "choice-lines", key: KEY, lineIds: ["l1", "l2"] });
  });

  /* Isaac, 29 November 2026: the office puts in the price what the customer
     ticked, then presses Customer accepted, which says what it accepts */
  it("says under Customer accepted, and beside it in the head's Actions, the option as built", async () => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ json: async () => ({ ...view([sized]), approved: true, proposal: null, choices: [unitSize] }) }));
    const onStage = jest.fn();
    render(<QuoteLinesFace job="job-3377" price={{ ...withChoices, options: pricedWhole.ok ? pricedWhole.options : [] }} onPriced={jest.fn()} onStage={onStage} />);
    const group = within(await screen.findByRole("group", { name: "The next step" }));
    expect(await group.findByRole("button", { name: "Manually accept" })).toBeInTheDocument();
    expect(group.getByText("As built: 14 kW")).toBeInTheDocument();
  });

  it("says it in the head's Actions while Send to ServiceM8 is the panel's step", async () => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ json: async () => ({ ...view([sized]), approved: true, proposal: null, choices: [unitSize] }) }));
    const onStage = jest.fn();
    const sendQuote = () => <button type="button">Send to ServiceM8</button>;
    render(<QuoteLinesFace job="job-3377" price={{ ...withChoices, options: pricedWhole.ok ? pricedWhole.options : [] }} onPriced={jest.fn()} onStage={onStage} sendQuote={sendQuote} />);
    expect(await within(await screen.findByRole("group", { name: "The next step" })).findByRole("button", { name: "Send to ServiceM8" })).toBeInTheDocument();
    await waitFor(() => expect(headActs(onStage)).toContainEqual({ key: "accept", label: "Manually accept", hint: "As built: 14 kW" }));
  });

  it("shows a tech no choices: they're priced", async () => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ json: async () => ({ ...view([sized, core]), money: false, choices: [unitSize] }) }));
    render(<QuoteLinesFace job="job-3377" price={undefined} onPriced={jest.fn()} money={false} />);
    await linesRead();
    expect(screen.queryByRole("heading", { name: "Choices" })).toBeNull();
  });
});

/* Isaac, 1 December 2026: "or manually decline?", then "Yes, build it" to
   https://claude.ai/artifact/NxEusvMXTF2usg8Xhg4SUP, "also show options if
   change of mind", "either way" */
describe("Manually decline", () => {
  const SM8_JOB = "0b6f0b3e-0000-4000-8000-000000000001";
  const sentView = (over: Record<string, unknown> = {}) => ({
    ...view([indoor]),
    approved: true,
    proposal: null,
    sent: { at: "2026-12-01T01:00:00Z", by: "u-isaac", trial: false },
    sm8Job: SM8_JOB,
    owner: true,
    ...over,
  });
  beforeEach(() => {
    markUnsuccessful.mockClear();
    reopenQuote.mockClear();
  });

  it("is the owner's, under Manually accept once it's sent; it asks, then marks the job Unsuccessful and says Declined", async () => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ json: async () => sentView() }));
    render(<QuoteLinesFace job="job-3377" price={pricedWhole} onPriced={jest.fn()} jobStatus="Quote" />);
    const group = within(await screen.findByRole("group", { name: "The next step" }));
    expect(await group.findByRole("button", { name: "Manually accept" })).toBeInTheDocument();
    fireEvent.click(group.getByRole("button", { name: "Manually decline" }));
    const ask = within(await screen.findByRole("dialog", { name: "Decline the quote?" }));
    expect(ask.getByText("The job goes to Unsuccessful in ServiceM8. Undo puts it back to Quote.")).toBeInTheDocument();
    fireEvent.click(ask.getByRole("button", { name: "Decline quote" }));
    await waitFor(() => expect(markUnsuccessful).toHaveBeenCalledWith(expect.objectContaining({ jobUuid: SM8_JOB })));
    const where = within(screen.getByRole("region", { name: "Where it's up to" }));
    expect((await where.findByText("Declined")).closest("li")).toHaveClass("bad");
    expect(where.queryByText("Sent to ServiceM8")).toBeNull();
    /* changed their mind: Manually accept is still the foot's */
    const foot = within(screen.getByRole("group", { name: "The next step" }));
    expect(foot.getByRole("button", { name: "Manually accept" })).toBeInTheDocument();
    expect(foot.queryByRole("button", { name: "Manually decline" })).toBeNull();
  });

  /* accepted, it's in the head's Actions, not at the foot (Isaac, 1 December
     2026, on 3625: "manually decline, which shouldn't be an option easily if
     it's been accepted") */
  it("accepted, then they back out: from the head's Actions, the yes taken back first, then the job Unsuccessful", async () => {
    const order: string[] = [];
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async (_u: string, init?: { body?: string }) => {
      if (init?.body && JSON.parse(init.body).op === "accept") order.push("unaccept");
      return { json: async () => sentView({ accepted: order.includes("unaccept") ? [] : [0] }) };
    });
    markUnsuccessful.mockImplementationOnce(async () => {
      order.push("unsuccessful");
      return { ok: true as const, state: "sent" as const, rowId: "r1" };
    });
    const onStage = jest.fn();
    render(<QuoteLinesFace job="job-3377" price={pricedWhole} onPriced={jest.fn()} jobStatus="Quote" onStage={onStage} />);
    await waitFor(() => expect(headActs(onStage)).toEqual([{ key: "update", label: "Update quote" }, { key: "decline", label: "Manually decline" }]));
    expect(within(screen.getByRole("group", { name: "The next step" })).queryByRole("button", { name: "Manually decline" })).toBeNull();
    await pressHead(onStage, "decline");
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Decline the quote?" })).getByRole("button", { name: "Decline quote" }));
    await waitFor(() => expect(order).toEqual(["unaccept", "unsuccessful"]));
  });

  it("isn't offered to someone who isn't an owner, or before it's sent", async () => {
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ json: async () => sentView({ owner: false }) }));
    const { unmount } = render(<QuoteLinesFace job="job-3377" price={pricedWhole} onPriced={jest.fn()} jobStatus="Quote" />);
    expect(await within(await screen.findByRole("group", { name: "The next step" })).findByRole("button", { name: "Manually accept" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Manually decline" })).toBeNull();
    unmount();
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ json: async () => sentView({ sent: null }) }));
    render(<QuoteLinesFace job="job-3377" price={pricedWhole} onPriced={jest.fn()} jobStatus="Quote" />);
    await screen.findByRole("group", { name: "The next step" });
    expect(screen.queryByRole("button", { name: "Manually decline" })).toBeNull();
  });

  it("declined in ServiceM8: Undo makes it a Quote again, and Manually accept does that, then marks the yes", async () => {
    const posted: Record<string, unknown>[] = [];
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async (_u: string, init?: { body?: string }) => {
      if (init?.body) posted.push(JSON.parse(init.body));
      return { json: async () => sentView() };
    });
    render(<QuoteLinesFace job="job-3377" price={pricedWhole} onPriced={jest.fn()} jobStatus="Unsuccessful" />);
    const where = within(await screen.findByRole("region", { name: "Where it's up to" }));
    expect((await where.findByText("Declined")).closest("li")).toHaveClass("bad");
    fireEvent.click(where.getByRole("button", { name: "Undo declined" }));
    await waitFor(() => expect(reopenQuote).toHaveBeenCalledWith(expect.objectContaining({ jobUuid: SM8_JOB })));
    expect(await where.findByText("Sent to ServiceM8")).toBeInTheDocument();
    expect(posted.some((p) => p.op === "accept")).toBe(false);
  });

  it("declined, then Manually accept: a Quote again in ServiceM8 first, then the customer's yes", async () => {
    const posted: Record<string, unknown>[] = [];
    (global as unknown as { fetch: unknown }).fetch = jest.fn(async (_u: string, init?: { body?: string }) => {
      if (init?.body) posted.push(JSON.parse(init.body));
      return { json: async () => sentView() };
    });
    render(<QuoteLinesFace job="job-3377" price={pricedWhole} onPriced={jest.fn()} jobStatus="Unsuccessful" />);
    fireEvent.click(await within(await screen.findByRole("group", { name: "The next step" })).findByRole("button", { name: "Manually accept" }));
    await waitFor(() => expect(posted).toContainEqual(expect.objectContaining({ op: "accept" })));
    expect(reopenQuote).toHaveBeenCalledTimes(1);
  });
});
