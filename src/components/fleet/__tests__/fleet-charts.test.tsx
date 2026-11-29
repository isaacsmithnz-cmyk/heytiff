import { render, screen, within } from "@testing-library/react";
import { FleetRegister } from "../register";
import { DrivingChart, RenewalsChart, WorthChart, drivingRows, renewalColumns } from "../fleet-charts";
import { smoothPath } from "../vehicle-page/charts";
import type { FleetState } from "../fleet-state";
import type { AiValuation, Vehicle, VehicleLog } from "../logic";

jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: jest.fn(), push: jest.fn() }) }));
jest.mock("@/lib/documents/upload-client", () => ({ uploadFile: jest.fn() }));
jest.mock("@/app/actions/fleet-ai", () => ({}));
jest.mock("@/app/actions/fleet", () => ({ saveVehicle: jest.fn(), removeVehicle: jest.fn() }));

/* TEAM › VEHICLES, TIDIED, AND ITS CHARTS (Isaac, 29 November 2026: "tidy
   up the vehicles page", "give me som dat charts", "colour is needed
   wisely", "give me some beautiful charts", then "Build it"). The rows are
   People's; over them, Renewals, Driving and Worth, colour spent only on
   what it means: red late, orange worth a look, purple kilometres. */

const TODAY = "2026-11-29";

const van = (over: Partial<Vehicle> & Pick<Vehicle, "id">): Vehicle => ({
  name: "",
  make: "Toyota",
  model: "Hiace",
  year: 2021,
  plate: `P${over.id}`,
  plateState: "NSW",
  status: "active",
  odometer: 60000,
  regoDays: 200,
  insuranceDays: null,
  ctpDays: null,
  serviceIntervalKm: 10000,
  lastServiceOdo: 55000,
  serviceIntervalMonths: null,
  serviceDays: null,
  motorised: true,
  assignedTo: null,
  value: 0,
  purchasePrice: 0,
  purchaseDateDays: 0,
  lastServiceDays: null,
  ...over,
});

const fill = (vehicleId: string, ago: number, odo: number, litres: number, cost = litres * 2): VehicleLog => ({
  id: `${vehicleId}-${ago}`,
  vehicleId,
  staffId: null,
  kind: "fuel",
  when: `day ${ago}`,
  ago,
  odo,
  litres,
  cost,
});

const tiff = (point: number, low: number, high: number): AiValuation => ({ point, low, high, note: "", atOdo: 60000 });

function fleetWith(vehicles: Vehicle[], logs: VehicleLog[] = [], aiValues: Record<string, AiValuation> = {}): FleetState {
  const noop = jest.fn();
  return {
    pending: false,
    error: null,
    clearError: noop,
    saveVehicle: noop,
    recordRenewal: noop,
    attachPolicyDocument: noop,
    setVehiclePhoto: noop,
    recordFinance: noop,
    attachFinanceDocument: noop,
    attachPurchaseDocument: noop,
    removeVehicle: noop,
    assignVehicle: noop,
    addLog: noop,
    attachLogDocument: noop,
    editLog: noop,
    deleteLog: noop,
    resolveIssue: noop,
    vehicles,
    logs,
    aiValues,
    documents: {},
    policies: {},
    finance: {},
  };
}

beforeEach(() => {
  global.fetch = jest.fn(async () => ({ ok: false })) as unknown as typeof fetch;
});

describe("Renewals", () => {
  it("puts each renewal in the month it falls due, the late ones in a column of their own, and nothing past twelve months", () => {
    const cols = renewalColumns(
      [
        van({ id: "a", regoDays: -3 }),
        van({ id: "b", regoDays: 10, ctpDays: 10 }),
        van({ id: "c", regoDays: 70 }),
        van({ id: "d", regoDays: 400 }),
        van({ id: "e", regoDays: 20, status: "sold" }),
      ],
      TODAY,
    );
    expect(cols[0]).toMatchObject({ key: "late", late: true });
    expect(cols[0]!.items.map((d) => d.vehicle.id)).toEqual(["a"]);
    expect(cols.slice(1).map((c) => c.label)).toEqual(["Nov", "Dec", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct"]);
    /* 10 days from 29 November is 9 December; 70 is 7 February */
    expect(cols[2]!.items.map((d) => `${d.vehicle.id} ${d.kind}`)).toEqual(["b rego", "b ctp"]);
    expect(cols[4]!.items.map((d) => d.vehicle.id)).toEqual(["c"]);
    expect(cols.flatMap((c) => c.items).some((d) => d.vehicle.id === "d" || d.vehicle.id === "e")).toBe(false);
  });

  it("draws a disc a renewal, red if late, orange inside the warning window, grey after, each opening its vehicle", () => {
    const { container } = render(<RenewalsChart vehicles={[van({ id: "a", regoDays: -3 }), van({ id: "b", regoDays: 10 }), van({ id: "c", regoDays: 70 })]} today={TODAY} warnDays={30} />);
    expect(screen.getByText("1 late")).toHaveClass("flc-late");
    expect(container.querySelectorAll("a.flc-disc--late")).toHaveLength(1);
    expect(container.querySelectorAll("a.flc-disc--soon")).toHaveLength(1);
    expect(container.querySelectorAll("a.flc-disc--later")).toHaveLength(1);
    expect(screen.getByRole("link", { name: /^Rego, Toyota Hiace Pb, due 9 Dec 2026$/ })).toHaveAttribute("href", "/dashboard/vehicles/b");
    expect(screen.getByText("Due in the next 30 days")).toBeInTheDocument();
  });
});

describe("Worth", () => {
  it("draws Tiff's range, her figure, and the book value, in orange where it's outside her range", () => {
    const { container } = render(
      <WorthChart
        vehicles={[van({ id: "a", value: 31000 }), van({ id: "b", value: 42000 }), van({ id: "c", value: 0 })]}
        values={{ a: tiff(30000, 26000, 34000), b: tiff(29000, 25000, 33000) }}
      />,
    );
    expect(screen.getByText("$59,000")).toHaveClass("flc-total");
    const rows = container.querySelectorAll(".flc-wrow");
    /* the most valuable first; one with neither figure isn't drawn */
    expect([...rows].map((r) => r.querySelector(".flc-wfig")!.textContent)).toEqual(["$30,000", "$29,000"]);
    expect(rows[0]!.querySelector(".flc-wbook")).not.toHaveClass("flc-wbook--off");
    expect(rows[1]!.querySelector(".flc-wbook")).toHaveClass("flc-wbook--off");
    expect(screen.getByText("Book outside her range")).toBeInTheDocument();
  });
});

describe("Driving", () => {
  const logs = [
    fill("a", 300, 10000, 50),
    fill("a", 200, 13000, 300),
    fill("a", 100, 16000, 300),
    fill("b", 300, 50000, 50),
    fill("b", 100, 52000, 300),
  ];

  it("reads each vehicle's kilometres a month and its fuel use over the year, the busiest first", () => {
    const rows = drivingRows([van({ id: "a" }), van({ id: "b" }), van({ id: "t", motorised: false })], logs);
    expect(rows.map((r) => r.v.id)).toEqual(["a", "b"]);
    expect(rows[0]).toMatchObject({ perMonth: 912, eco: 10 });
    expect(rows[1]).toMatchObject({ perMonth: 304, eco: 15 });
  });

  it("marks a vehicle a tenth or more over the fleet's fuel use in orange", () => {
    const { container } = render(<DrivingChart vehicles={[van({ id: "a" }), van({ id: "b" })]} logs={logs} />);
    expect(screen.getByText("15 L/100 km")).toHaveClass("flc-look");
    expect(screen.getByText("10 L/100 km")).not.toHaveClass("flc-look");
    expect(container.querySelectorAll(".flc-edot--look")).toHaveLength(1);
  });

  it("is left out until two readings a month apart say how far a vehicle goes", () => {
    const { container } = render(<DrivingChart vehicles={[van({ id: "a" })]} logs={[fill("a", 10, 1000, 40)]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("the curve", () => {
  it("passes through every point and never overshoots between two", () => {
    const pts = [
      { x: 0, y: 100 },
      { x: 10, y: 50 },
      { x: 20, y: 50 },
      { x: 30, y: 0 },
    ];
    const d = smoothPath(pts);
    expect(d.startsWith("M0.0 100.0")).toBe(true);
    for (const p of pts.slice(1)) expect(d).toContain(`${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
    /* the flat stretch stays flat: both handles sit on y = 50 */
    expect(d).toContain("C13.3 50.0 16.7 50.0 20.0 50.0");
  });
});

describe("the rows, drawn as People's", () => {
  it("leads with the make and model, says one figure, and has no menu on a row", () => {
    render(
      <FleetRegister
        fleet={fleetWith([van({ id: "a", name: "BLUEY", year: 2022, value: 45000 }), van({ id: "b", value: 0 })], [], { a: tiff(44000, 40000, 48000) })}
        staff={[]}
        today={TODAY}
        warnDays={30}
      />,
    );
    const table = within(screen.getByRole("table", { name: "Vehicles" }));
    const rows = table.getAllByRole("row").slice(1);
    expect(within(rows[0]!).getByRole("link", { name: "Toyota Hiace" })).toHaveAttribute("href", "/dashboard/vehicles/a");
    expect(rows[0]).toHaveTextContent("2022, BLUEY");
    /* Tiff's value where she has one; nothing where neither is known */
    expect(rows[0]).toHaveTextContent("$44,000");
    expect(rows[0]).not.toHaveTextContent("$45,000");
    expect(rows[1]).toHaveTextContent("Not valued");
    expect(screen.queryByRole("button", { name: "Actions" })).toBeNull();
    expect(screen.getByText(/2 vehicles, worth \$44,000/)).toBeInTheDocument();
  });

  it("opens Add a vehicle when Team's head asks, and shows sold vehicles only when asked", () => {
    const fleet = fleetWith([van({ id: "a" }), van({ id: "s", status: "sold", model: "Hilux" })]);
    const { rerender } = render(<FleetRegister fleet={fleet} staff={[]} today={TODAY} warnDays={30} />);
    expect(screen.queryByRole("link", { name: "Toyota Hilux" })).toBeNull();
    rerender(<FleetRegister fleet={fleet} staff={[]} today={TODAY} warnDays={30} showSold />);
    expect(screen.getByRole("link", { name: "Toyota Hilux" })).toBeInTheDocument();
    expect(screen.getByText("Sold")).toBeInTheDocument();
  });
});
