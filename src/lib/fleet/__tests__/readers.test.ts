import * as readers from "@/lib/fleet/readers";
import {
  parseFinanceRead,
  parsePurchaseInvoice,
  parseRegoCertificate,
  parseRenewalRead,
  parseServiceRecord,
  renewalPrompt,
} from "../readers";

/* The model's answer is INPUT. These pin what we believe of it, field by
   field, against the two real documents that drove the work: the Triton's
   QBE green slip and its Transport for NSW Certificate of Registration. */

const TRITON_CERT = {
  plate: "YLI59V",
  plateState: "NSW",
  make: "Mitsubishi",
  model: "Triton",
  variant: "MR4W30-",
  year: 2022,
  bodyType: "ute",
  colour: null,
  vin: "MMAWLKL10NH035826",
  engineNumber: "4N15ULB0443",
  engineCapacityCc: 2442.0,
  seating: 4,
  tareKg: 2180,
  gvmKg: 2900,
  atmKg: null,
  expiresOn: "2027-09-29",
  renewalAmount: 1008,
  customerNo: "21970756",
  issuer: "Transport for NSW",
};

describe("parseRegoCertificate", () => {
  it("reads the Triton's certificate as the form will receive it", () => {
    expect(parseRegoCertificate(TRITON_CERT)).toEqual({
      ...TRITON_CERT,
      engineCapacityCc: 2442, // 2442.0 cc is an integer measurement
      renewalAmount: 1008,
    });
  });

  it("expands the abbreviation NSW prints and lands on the make picker's own name", () => {
    expect(parseRegoCertificate({ ...TRITON_CERT, make: "MIT" }).make).toBe("Mitsubishi");
    expect(parseRegoCertificate({ ...TRITON_CERT, make: "TOYT" }).make).toBe("Toyota");
    // a make the picker doesn't know is kept as printed, for the "not listed" path
    expect(parseRegoCertificate({ ...TRITON_CERT, make: "Bucher Municipal" }).make).toBe("Bucher Municipal");
  });

  it("normalises the plate the way a person would type it", () => {
    expect(parseRegoCertificate({ ...TRITON_CERT, plate: "yli 59v" }).plate).toBe("YLI59V");
    expect(parseRegoCertificate({ ...TRITON_CERT, plate: "YLI-59V" }).plate).toBe("YLI59V");
    expect(parseRegoCertificate({ ...TRITON_CERT, plate: "X" }).plate).toBeNull();
    expect(parseRegoCertificate({ ...TRITON_CERT, plate: "TOOLONGPLATE" }).plate).toBeNull();
  });

  it("only accepts a state code we have a constraint for", () => {
    expect(parseRegoCertificate({ ...TRITON_CERT, plateState: "nsw" }).plateState).toBe("NSW");
    expect(parseRegoCertificate({ ...TRITON_CERT, plateState: "New South Wales" }).plateState).toBeNull();
  });

  it("shape-checks the VIN without length-locking it — the field is 'VIN / chassis number'", () => {
    expect(parseRegoCertificate({ ...TRITON_CERT, vin: "mmawlkl10nh035826" }).vin).toBe("MMAWLKL10NH035826");
    expect(parseRegoCertificate({ ...TRITON_CERT, vin: "TR 1234" }).vin).toBe("TR1234"); // an old trailer
    expect(parseRegoCertificate({ ...TRITON_CERT, vin: "ABC" }).vin).toBeNull();
    expect(parseRegoCertificate({ ...TRITON_CERT, vin: "MMAWLKL10NH035826EXTRA" }).vin).toBeNull();
  });

  /* Zero is never a measurement here. `0 kg` on a form is a figure somebody
     will save, and the tare of a real vehicle is not zero. */
  it("turns a missing or nonsense measurement into null, never 0", () => {
    const r = parseRegoCertificate({ ...TRITON_CERT, tareKg: 0, gvmKg: -5, seating: "four", engineCapacityCc: NaN });
    expect(r.tareKg).toBeNull();
    expect(r.gvmKg).toBeNull();
    expect(r.seating).toBeNull();
    expect(r.engineCapacityCc).toBeNull();
  });

  it("keeps a plausible year and drops an impossible one", () => {
    const now = new Date("2026-09-02");
    expect(parseRegoCertificate({ ...TRITON_CERT, year: 2022 }, now).year).toBe(2022);
    expect(parseRegoCertificate({ ...TRITON_CERT, year: 2027 }, now).year).toBe(2027); // next year's plate
    expect(parseRegoCertificate({ ...TRITON_CERT, year: 2040 }, now).year).toBeNull();
    expect(parseRegoCertificate({ ...TRITON_CERT, year: 1850 }, now).year).toBeNull();
  });

  it("refuses a date that isn't a date and a body type that isn't ours", () => {
    const r = parseRegoCertificate({ ...TRITON_CERT, expiresOn: "29/09/2027", bodyType: "spaceship" });
    expect(r.expiresOn).toBeNull();
    expect(r.bodyType).toBeNull();
  });

  it("reads garbage as nothing recorded, not as a crash", () => {
    const r = parseRegoCertificate("not even an object");
    expect(Object.values(r).every((v) => v === null)).toBe(true);
  });
});

/* The green slip, as the same reader now returns it with the extras. */
const GREEN_SLIP = {
  provider: "QBE",
  premium: 945.54,
  startsOn: "2026-09-30",
  expiresOn: "2027-09-29",
  policyNumber: "36-01023321955",
  cover: null,
  excess: null,
  termMonths: 12,
  garagingPostcode: "2031",
  inspectionOn: null,
};

describe("parseRenewalRead", () => {
  it("reads the Triton's green slip, extras included", () => {
    expect(parseRenewalRead(GREEN_SLIP, "ctp")).toEqual(GREEN_SLIP);
  });

  /* Which extras a kind can even HAVE is enforced here, not trusted to the
     prompt: a rego notice has no policy number, and a green slip has no
     excess. A model offering one has misread something, and the wrong field
     filled is worse than the right one blank. */
  it("keeps only the extras that belong to the kind", () => {
    const everything = { ...GREEN_SLIP, cover: "comprehensive", excess: 800, inspectionOn: "2026-08-30" };
    const rego = parseRenewalRead(everything, "rego");
    expect(rego.policyNumber).toBeNull();
    expect(rego.cover).toBeNull();
    expect(rego.excess).toBeNull();
    expect(rego.garagingPostcode).toBeNull();
    expect(rego.inspectionOn).toBe("2026-08-30");
    expect(rego.termMonths).toBe(12);

    const ins = parseRenewalRead(everything, "insurance");
    expect(ins.cover).toBe("comprehensive");
    expect(ins.excess).toBe(800);
    expect(ins.policyNumber).toBe("36-01023321955");
    expect(ins.garagingPostcode).toBeNull();
    expect(ins.inspectionOn).toBeNull();
    /* A MOTOR POLICY HAS NO SEPARATE TERM. Its period is startsOn to
       expiresOn, so a months figure beside those two dates is a second source
       of truth that can disagree with them. Rego and CTP keep theirs: 3, 6 and
       12 months are a real choice made at the counter. */
    expect(ins.termMonths).toBeNull();

    const ctp = parseRenewalRead(everything, "ctp");
    expect(ctp.cover).toBeNull();
    expect(ctp.excess).toBeNull();
    expect(ctp.garagingPostcode).toBe("2031");
    expect(ctp.termMonths).toBe(12);
  });

  it("only believes a cover that is one of ours, and a postcode that is four digits", () => {
    expect(parseRenewalRead({ ...GREEN_SLIP, cover: "gold plated" }, "insurance").cover).toBeNull();
    expect(parseRenewalRead({ ...GREEN_SLIP, garagingPostcode: "Madeupton" }, "ctp").garagingPostcode).toBeNull();
    expect(parseRenewalRead({ ...GREEN_SLIP, garagingPostcode: "20311" }, "ctp").garagingPostcode).toBeNull();
  });

  it("drops a negative premium, a zero term, and a date in the wrong shape", () => {
    const r = parseRenewalRead({ ...GREEN_SLIP, premium: -3, termMonths: 0, expiresOn: "29/09/2027" }, "ctp");
    expect(r.premium).toBeNull();
    expect(r.termMonths).toBeNull();
    expect(r.expiresOn).toBeNull();
  });

  it("rounds money to cents rather than carrying float noise into a numeric(10,2)", () => {
    expect(parseRenewalRead({ ...GREEN_SLIP, premium: 945.5400000001 }, "ctp").premium).toBe(945.54);
  });
});

describe("renewalPrompt", () => {
  it("asks each kind for its own paper and its own provider", () => {
    expect(renewalPrompt("ctp")).toMatch(/Green Slip/);
    expect(renewalPrompt("ctp")).toMatch(/CTP insurer/);
    expect(renewalPrompt("ctp")).toMatch(/take the TOTAL, not the premium line/);
    expect(renewalPrompt("rego")).toMatch(/road authority/);
    expect(renewalPrompt("rego")).toMatch(/safety check/);
    expect(renewalPrompt("insurance")).toMatch(/third_party_fire_theft/);
    // the one rule every kind shares
    for (const k of ["rego", "insurance", "ctp"] as const)
      expect(renewalPrompt(k)).toMatch(/the LATER date is expiresOn/);
  });

  /* A field a kind cannot have is NAMED as absent, never left unmentioned.
     Structured output makes the model emit every key whatever the prompt says,
     so a key the prompt skips is one it fills from whatever on the page looks
     closest — a term from a payment frequency, an excess from policy wording.
     Told there is none, it does not. */
  it("names every absent field rather than leaving the model to guess", () => {
    expect(renewalPrompt("insurance")).toMatch(/termMonths: null/);
    expect(renewalPrompt("rego")).toMatch(/policyNumber: null/);
    expect(renewalPrompt("ctp")).toMatch(/excess: null/);
    // and asks for a term where one is genuinely chosen at the counter
    expect(renewalPrompt("rego")).toMatch(/registration term in months/);
    expect(renewalPrompt("ctp")).toMatch(/period of cover in months/);
  });
});

/* ---- phase 2: the finance agreement and the fuller invoice ---- */

const AGREEMENT = {
  lender: "Macquarie Leasing",
  agreementNo: "402193",
  kind: "chattel_mortgage",
  startsOn: "2022-09-01",
  termMonths: 60,
  repayment: 742.18,
  frequency: "monthly",
  ratePct: 7.45,
  balloon: 12000,
  amountFinanced: 38500,
};

describe("parseFinanceRead", () => {
  it("reads an agreement as the record panel will receive it", () => {
    expect(parseFinanceRead(AGREEMENT)).toEqual(AGREEMENT);
  });

  it("believes only a kind and a frequency the table has a check for", () => {
    expect(parseFinanceRead({ ...AGREEMENT, kind: "personal loan", frequency: "quarterly" })).toMatchObject({
      kind: null,
      frequency: null,
    });
  });

  it("keeps a rate as a percentage and refuses one that cannot be", () => {
    expect(parseFinanceRead({ ...AGREEMENT, ratePct: 7.4549 }).ratePct).toBe(7.455);
    expect(parseFinanceRead({ ...AGREEMENT, ratePct: 120 }).ratePct).toBeNull();
    expect(parseFinanceRead({ ...AGREEMENT, ratePct: "7.45%" }).ratePct).toBeNull();
  });

  it("refuses a term no lender writes, and a negative money figure", () => {
    expect(parseFinanceRead({ ...AGREEMENT, termMonths: 600 }).termMonths).toBeNull();
    expect(parseFinanceRead({ ...AGREEMENT, termMonths: 0 }).termMonths).toBeNull();
    expect(parseFinanceRead({ ...AGREEMENT, balloon: -1 }).balloon).toBeNull();
  });

  it("returns nulls, not a crash, for an answer that isn't an object", () => {
    expect(Object.values(parseFinanceRead(null)).every((v) => v === null)).toBe(true);
    expect(Object.values(parseFinanceRead("nope")).every((v) => v === null)).toBe(true);
  });
});

const INVOICE = {
  cost: 41990,
  purchasedOn: "2025-01-14",
  supplier: "Sydney City Mitsubishi",
  invoiceNo: "TI-88213",
  exGst: 36354.55,
  gst: 3635.45,
  onRoadCosts: 2000,
  deposit: 4000,
  odometer: 12,
};

describe("parsePurchaseInvoice", () => {
  it("reads the dealer's invoice as printed", () => {
    expect(parsePurchaseInvoice(INVOICE)).toEqual(INVOICE);
  });

  it("keeps a zero odometer — a new vehicle's — and drops a negative one", () => {
    expect(parsePurchaseInvoice({ ...INVOICE, odometer: 0 }).odometer).toBe(0);
    expect(parsePurchaseInvoice({ ...INVOICE, odometer: -5 }).odometer).toBeNull();
    expect(parsePurchaseInvoice({ ...INVOICE, odometer: 12.4 }).odometer).toBe(12);
  });

  it("never derives GST or a total from the other lines", () => {
    expect(parsePurchaseInvoice({ ...INVOICE, gst: null })).toMatchObject({ gst: null, cost: 41990 });
    expect(parsePurchaseInvoice({ ...INVOICE, cost: null, exGst: 36354.55, gst: 3635.45 }).cost).toBeNull();
  });

  it("still carries the three fields the form always read", () => {
    const r = parsePurchaseInvoice({ cost: 30000, purchasedOn: "2024-03-01", supplier: "Private sale" });
    expect(r).toMatchObject({ cost: 30000, purchasedOn: "2024-03-01", supplier: "Private sale", invoiceNo: null, exGst: null });
  });
});

/* The mechanic's invoice. What is believed of it follows the docket: the
   figures that reach a BAS are refused rather than corrected. */
describe("parseServiceRecord", () => {
  const INVOICE = {
    workshop: "Braeside Auto",
    servicedOn: "2026-07-28",
    odometer: 120000,
    cost: 812.5,
    gst: 73.86,
    abn: "51 824 753 556",
    summary: "120,000 km logbook service",
    workDone: ["Engine oil and filter", "Brake pads, front", "Wheel alignment"],
  };

  it("reads the invoice as the form will receive it", () => {
    expect(parseServiceRecord(INVOICE)).toEqual({ ...INVOICE, abn: "51824753556" });
  });

  it("drops a GST above an eleventh of the total — it came off the wrong line", () => {
    expect(parseServiceRecord({ ...INVOICE, gst: 200 }).gst).toBeNull();
    // and a GST with no total to check it against
    expect(parseServiceRecord({ ...INVOICE, cost: null, gst: 73.86 }).gst).toBeNull();
    expect(parseServiceRecord({ ...INVOICE, cost: 812.5, gst: 73.86 }).gst).toBe(73.86);
  });

  it("keeps only an ABN that is eleven digits", () => {
    expect(parseServiceRecord({ ...INVOICE, abn: "004085616" }).abn).toBeNull(); // an ACN
    expect(parseServiceRecord({ ...INVOICE, abn: null }).abn).toBeNull();
  });

  it("takes the work list as lines and nothing else as one", () => {
    expect(parseServiceRecord({ ...INVOICE, workDone: ["  Oil  ", "", 4, null] }).workDone).toEqual(["Oil"]);
    expect(parseServiceRecord({ ...INVOICE, workDone: "Oil" }).workDone).toEqual([]);
    expect(parseServiceRecord({ ...INVOICE, workDone: undefined }).workDone).toEqual([]);
  });

  it("refuses a zero cost, a bad date and a reading that isn't one", () => {
    const r = parseServiceRecord({ ...INVOICE, cost: 0, servicedOn: "28/07/2026", odometer: "120000" });
    expect(r.cost).toBeNull();
    expect(r.servicedOn).toBeNull();
    expect(r.odometer).toBeNull();
  });

  it("is all null and an empty list for a document that isn't one", () => {
    expect(parseServiceRecord(null)).toEqual({
      workshop: null,
      servicedOn: null,
      odometer: null,
      cost: null,
      gst: null,
      abn: null,
      summary: null,
      workDone: [],
    });
  });
});

/* The API refuses a structured-output schema with more than 16 nullable or
   union-typed fields (400), so a reader over that fails on every paper before
   Tiff sees it: the rego certificate's had 19 (bug 147, Isaac, 29 November 2026). */
describe("every reader's schema is one the API takes", () => {
  const unions = (s: unknown): number => {
    if (!s || typeof s !== "object") return 0;
    const o = s as Record<string, unknown>;
    const own = Array.isArray(o.type) || Array.isArray(o.anyOf) ? 1 : 0;
    return own + Object.values(o).reduce<number>((n, v) => n + (Array.isArray(v) ? v.reduce<number>((m, x) => m + unions(x), 0) : unions(v)), 0);
  };
  it.each(Object.entries(readers).filter(([k]) => k.endsWith("_SCHEMA")))("%s has 16 unions or fewer", (_name, schema) => {
    expect(unions(schema)).toBeLessThanOrEqual(16);
  });

  it("reads an empty text field as nothing", () => {
    const r = readers.parseRegoCertificate({ plate: "", make: "", vin: "", expiresOn: "", issuer: "", year: null });
    expect([r.plate, r.make, r.vin, r.expiresOn, r.issuer, r.year]).toEqual([null, null, null, null, null, null]);
  });
});
