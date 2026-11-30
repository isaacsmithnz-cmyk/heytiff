/* The components a quote prices, and the sums that price them. Names are
   the live price book's own (2026-09-30). */
import {
  colourOf,
  withoutColour,
  buyPerUnitCents,
  matchesComponent,
  profitSharePct,
  rollMetresOf,
  sellCents,
} from "../components";
import { normaliseQuoteSettings, quoteSettingsRow, starterTasksOf, DEFAULT_QUOTE_SETTINGS, STARTER_TASKS } from "../settings";
import { rankGroups, type ComponentGroup } from "../settings-query";

jest.mock("@/lib/supabase-server", () => ({ supabaseAdmin: {} }));

describe("which price-book items a component matches", () => {
  it("tells the pair coil sizes apart", () => {
    const name = "PAIRED COIL 1/4+1/2X20M (6.35-12.7) 9mm (R.61/.52)";
    expect(matchesComponent("pair_coil_14_12", name)).toBe(true);
    expect(matchesComponent("pair_coil_14_38", name)).toBe(false);
    expect(matchesComponent("pair_coil_14_12", "Pair Coil - 1/4 + 1/2")).toBe(true);
    expect(matchesComponent("pair_coil_38_58", "PAIRED COIL 3/8 + 5/8 X 10M 9mm(R.55/.49)")).toBe(true);
    /* Reece's own words, and its fire-rated coil kept apart */
    expect(matchesComponent("pair_coil_14_12", 'ARDENT PR CU 1/4" X 1/2"       R410A 20M (COIL)')).toBe(true);
    expect(matchesComponent("pair_coil_14_12", 'ARDENT PR CU FR 13MM 1/4"-1/2" R410A 20M (COIL)')).toBe(false);
  });

  it("takes the cable, not the slotted angle of the same gauge", () => {
    expect(matchesComponent("power_cable", "2.5mm Twin and Earth Flat Cable (Per Meter)")).toBe(true);
    expect(matchesComponent("power_cable", "SLOTTED ANGLE 40X40-2.5mm 3M")).toBe(false);
    /* Isaac's walk, 2026-10-05: twin and earth, never single core, twin active, flex or clips */
    expect(matchesComponent("power_cable", "Flat Twin 2C +E 2.5mm PVC/ PVC White 450- 750V per metre")).toBe(true);
    expect(matchesComponent("power_cable", "Cable Tps 2.5Mm 7/067 2C+E100M per metre")).toBe(true);
    expect(matchesComponent("power_cable", "2.5MMSQ 7/.67 T&E TPS 450/750V 90C WHITE 100M")).toBe(true);
    expect(matchesComponent("power_cable", "SDI 1 Core 7/0. 67 2.5mm PVC/ PVC Red Core White 450/ 750V per metre")).toBe(false);
    expect(matchesComponent("power_cable", "Flat Twin Active 2C 2.5mm PVC/ PVC Red/ White White 450/ 750V per metre")).toBe(false);
    expect(matchesComponent("power_cable", "Flex Cable O/ D 2C +E 2.5mm PVC/ PVC Black 250/ 440V per metre")).toBe(false);
    expect(matchesComponent("power_cable", "Cable Clips 2.5Mm")).toBe(false);
    /* a drain is PVC pipe by the length, never electrical conduit or tape */
    expect(matchesComponent("condensate_drain", "PVC 20mm 3.9M")).toBe(true);
    expect(matchesComponent("condensate_drain", "Flex Conduit M/ D 20mm 20M PVC Grey")).toBe(false);
    expect(matchesComponent("condensate_drain", "Rigid Conduit Medium Duty 20mm 4M PVC Grey")).toBe(false);
    expect(matchesComponent("condensate_drain", "Elect Insulation Tape GP L20M trxW 19mm x0.1 5mm PVC Blk")).toBe(false);
  });

  it("takes a length of cover, not a joint or a fitting", () => {
    expect(matchesComponent("pipe_cover", "SMARTDUCT DRAIN Y JOINT 0021GY (EA)")).toBe(false);
    expect(matchesComponent("pipe_cover", "SMARTDUCT FAST BLOCK 110MM 1203ST (EA)")).toBe(false);
    expect(matchesComponent("pipe_cover", "WOODLAND GREY METAL TRUNKING 2.4M (EA)")).toBe(true);
  });

  it("takes the isolator switch, not an anti-vibration mount", () => {
    expect(matchesComponent("isolator", "VIB ISOLATION MOUNT 15-30KG SILVER (EA)")).toBe(false);
    expect(matchesComponent("isolator", "240V 20A IP66 W/PROOF ISOLATOR LOCKABLE (EA)")).toBe(true);
  });

  it("takes a pump, not its adaptor kit", () => {
    expect(matchesComponent("condensate_pump", "ASPEN MINI ORANGE CONDENSATE PUMP")).toBe(true);
    expect(matchesComponent("condensate_pump", "CONDENSATE PUMP ADAPTOR KIT 6MM (EA)")).toBe(false);
  });
});

describe("a roll's length, read off the name", () => {
  it.each([
    ["PAIRED COIL 1/4+1/2X20M (6.35-12.7) 9mm (R.61/.52)", 20],
    ["PAIRED COIL 1/4 + 1/2 X 5M 9mm(R.61/.52)", 5],
    ["2.5MMSQ 7/.67 T&E TPS 450/750V 90C WHITE 100M", 100],
    ["FLEX DRAIN HOSE 50M 16-18mm", 50],
    ["DURA FLEX COND DRAIN HOSE(16/18MM) 50MT (COIL)", 50],
    /* the same hose cut by the metre: its unit tag beats the roll size */
    ["DURA FLEX COND DRAIN HOSE(16/18MM) 50MT (MTR)", 1],
    ["2.5mm Twin and Earth Flat Cable (Per Meter)", 1],
    ["Pair Coil - 1/4 + 1/2", null],
  ])("%s → %s", (name, m) => expect(rollMetresOf(name)).toBe(m));
});

describe("the sums", () => {
  it("prices a metre of the 20 m roll, and sells it with the markup", () => {
    const perM = buyPerUnitCents("m", 18718, 20);
    expect(perM).toBe(936);
    expect(sellCents(perM!, 40)).toBe(1310);
    expect(buyPerUnitCents("m", 13000, null)).toBeNull();
    expect(buyPerUnitCents("each", 2795, null)).toBe(2795);
  });

  it("says what share of the sell price a markup is", () => {
    expect(profitSharePct(20)).toBe(16.7);
    expect(profitSharePct(40)).toBe(28.6);
    expect(profitSharePct(0)).toBe(0);
  });

  it("ranks the lowest a metre first, unpriced and $0.00 last, the most used breaking a tie", () => {
    const g = (code: string, uses: number, perUnitCents: number | null): ComponentGroup => ({
      code,
      name: code,
      rollM: null,
      uses,
      offers: [{ supplierKey: "aad", supplierName: "AAD", code, pack: null, buyCents: 0, perUnitCents }],
    });
    expect(
      rankGroups([g("a", 0, 900), g("b", 3, 1200), g("c", 0, null), g("d", 0, 800), g("z", 0, 0), g("e", 5, 900)]).map((x) => x.code)
    ).toEqual(["d", "e", "a", "b", "c", "z"]);
  });
});

describe("the settings", () => {
  it("starts with nothing set — no markup, rate or day, never another business's", () => {
    expect(normaliseQuoteSettings({})).toEqual(DEFAULT_QUOTE_SETTINGS);
    expect(DEFAULT_QUOTE_SETTINGS).toEqual({
      unitMarkupPct: null,
      materialMarkupPct: null,
      chargeOutCents: null,
      serviceRateCents: null,
      dayHours: null,
      contingencyPct: null,
      contingencyHours: null,
      allowances: { consumables: null, newCircuit: null, flush: null, recovery: null },
      usualLayout: null,
      showLines: false,
      staffRoughPrice: false,
      profitTargetPct: null,
      labourCostCents: null,
      taskHours: { zone: null, grille: null, metre: null, visit: null },
      /* words, not figures: the basics every job starts with (Isaac, 10 Oct) */
      starterTasks: STARTER_TASKS,
      preferred: {},
      groupSuppliers: {},
    });
    expect(normaliseQuoteSettings({ unit_markup_pct: null, material_markup_pct: "" })).toMatchObject({ unitMarkupPct: null, materialMarkupPct: null });
  });

  it("keeps a preferred item and a corrected roll, and drops what it doesn't know", () => {
    const s = normaliseQuoteSettings({
      unit_markup_pct: "25",
      material_markup_pct: 900,
      day_hours: 7.5,
      preferred: {
        pair_coil_14_12: { supplier_key: "aad", code: "PC1412", roll_m: 20 },
        drain_hose: { material_uuid: "an old-style pick" },
        not_a_part: { supplier_key: "aad", code: "x" },
      },
    });
    expect(s).toEqual({
      unitMarkupPct: 25,
      materialMarkupPct: 300,
      chargeOutCents: null,
      serviceRateCents: null,
      dayHours: 7.5,
      contingencyPct: null,
      contingencyHours: null,
      allowances: { consumables: null, newCircuit: null, flush: null, recovery: null },
      usualLayout: null,
      showLines: false,
      staffRoughPrice: false,
      profitTargetPct: null,
      labourCostCents: null,
      taskHours: { zone: null, grille: null, metre: null, visit: null },
      starterTasks: STARTER_TASKS,
      preferred: { pair_coil_14_12: { supplierKey: "aad", code: "PC1412", rollM: 20 } },
      groupSuppliers: {},
    });
    expect(normaliseQuoteSettings({ charge_out_cents: "16500" }).chargeOutCents).toBe(16500);
    expect(normaliseQuoteSettings({ charge_out_cents: 0 }).chargeOutCents).toBeNull();
    expect(quoteSettingsRow(s).preferred).toEqual({ pair_coil_14_12: { supplier_key: "aad", code: "PC1412", roll_m: 20 } });
  });
});

describe("what every job starts with (Isaac, 2026-10-10)", () => {
  it("is the starter set until the business saves its own; an empty list is none", () => {
    expect(STARTER_TASKS.map((t) => [t.when, t.photos])).toEqual([["first", true], ["every", false], ["last", true]]);
    expect(starterTasksOf(null)).toEqual(STARTER_TASKS);
    expect(starterTasksOf([])).toEqual([]);
    expect(starterTasksOf([{ name: "  Check the  switchboard ", when: "first" }, { name: "", when: "last" }, { name: "Sweep", when: "sometimes", photos: "yes" }])).toEqual([
      { name: "Check the switchboard", when: "first", photos: false },
      { name: "Sweep", when: "every", photos: false },
    ]);
    expect(quoteSettingsRow(normaliseQuoteSettings({ starter_tasks: [] })).starter_tasks).toEqual([]);
  });
});

describe("a part's colours", () => {
  it("reads the colour off the name, and groups the colours as one part", () => {
    expect(colourOf("WOODLAND GREY METAL TRUNKING 2.4M (EA)")).toBe("Woodland Grey");
    expect(colourOf("PAIRED COIL 1/4+1/2X20M")).toBeNull();
    expect(withoutColour("SURF MIST METAL TRUNKING 2.4M (EA)")).toBe("METAL TRUNKING 2.4M (EA)");
    expect(withoutColour("WOODLAND GREY METAL TRUNKING 2.4M (EA)")).toBe("METAL TRUNKING 2.4M (EA)");
    expect(withoutColour("BASALT METAL TRUNKING 2.4M (EA)")).toBe("METAL TRUNKING 2.4M (EA)");
  });
});


describe("an outdoor's ground mount", () => {
  it("is a condenser mount, pad, stand or block — never an electrician's block, a fan's feet or a floor-standing indoor", () => {
    for (const n of ["NEOPRENE COND MOUNT ADJUSTABLE NSW", "QUIKFIT RUBBER COND MOUNT 210KG - 4 PK (EA)", "PLASTIC FORESTS MOUNTING BLOCK 450MM EA (EA)", "COMPOSITE GROUND PAD 900X450", "OUTDOOR UNIT STAND 600", "ANTI-VIBRATION PADS (4)"])
      expect(matchesComponent("ground_mount", n)).toBe(true);
    for (const n of ["Iconic Mounting Block Standard Rectangular 1G Vivid White", "Mounting Block 34Mm", "Mounting Block 40A 500V 112x 80x3 4mm", "Mounting Feet Inline Axial Fans 560mm", "Floor Standing - Wireless R/C", "CON WALL BRACKET 180KG"])
      expect(matchesComponent("ground_mount", n)).toBe(false);
  });
});
