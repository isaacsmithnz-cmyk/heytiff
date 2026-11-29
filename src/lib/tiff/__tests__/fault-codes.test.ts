import { brandAsked, brandVocab, faultCodes, faultQuery, sameBrand } from "../fault-codes";

/* Isaac, 30 November 2026, a second test set: "Daikin RZA throwing U4,
   what's that?" was answered from Fujitsu and Mitsubishi pages. */
describe("the fault code asked about", () => {
  it("reads the codes a fault question names, however cased", () => {
    expect(faultCodes("Daikin RZA throwing U4, what's that?")).toEqual(["U4"]);
    expect(faultCodes("p4 on a PEA ducted, what is it?")).toEqual(["P4"]);
    expect(faultCodes("VRV showing E9-02")).toEqual(["E9-02"]);
    expect(faultCodes("what does E9 - 2 mean")).toEqual(["E9-02"]);
  });

  /* "With any type of trade?" (Isaac, 30 November 2026) */
  it("reads any trade's codes: an inverter's, a hot water unit's, four digits", () => {
    expect(faultCodes("Fronius inverter showing F0021")).toEqual(["F0021"]);
    expect(faultCodes("Rinnai hot water flashing code 11")).toEqual(["11"]);
    expect(faultCodes("fault code 6840 on the controller")).toEqual(["6840"]);
    expect(faultCodes("heat pump error E01")).toEqual(["E01"]);
  });

  it("never takes a refrigerant, a model or a size for one", () => {
    expect(faultCodes("What does R32 mean for the error?")).toEqual([]);
    expect(faultCodes("RZA60C2V1 error, what is it")).toEqual([]);
    expect(faultCodes("PUMY-SP140 code")).toEqual([]);
    expect(faultCodes("Four 3.5 kW heads on a PUMY 125?")).toEqual([]);
  });

  it("asks nothing of a question that isn't about a fault", () => {
    expect(faultCodes("Book me on U4 street")).toEqual([]);
  });

  it("searches each code beside an error table's words", () => {
    expect(faultQuery(["U4"])).toBe("U4 error OR U4 fault OR U4 abnormality OR U4 malfunction OR U4 code OR U4 alarm");
    expect(faultQuery(["E9-02"])).toContain('"E9 02" error');
  });
});

/* Bear in mind, other companies will have entirely different manuals
   (Isaac, 30 November 2026): the makers come from the library, never a list. */
describe("which maker, by the library's own manuals", () => {
  const vocab = brandVocab([
    { title: "Daikin RZA R32 Ducted", brand: "Daikin" },
    { title: "VRV service diagnosis pocket manual (Si30-701)", brand: "Daikin" },
    { title: "PEA-M100-160HAA Jan2023", brand: "Mitsubishi Electric" },
    { title: "ARTG45/54LHTA and AOTG45/54LATL ducted service manual", brand: "Fujitsu" },
    { title: "SRK25ZS-W wall split manual", brand: "Mitsubishi Heavy Industries" },
    { title: "No maker here", brand: null },
  ]);

  it("knows a maker by its name or a range its manuals' titles start", () => {
    expect(brandAsked("Daikin RZA throwing U4", vocab)).toBe("Daikin");
    expect(brandAsked("RZA60C2V1 showing U4", vocab)).toBe("Daikin");
    expect(brandAsked("P2 on a PEA", vocab)).toBe("Mitsubishi Electric");
    expect(brandAsked("ARTG45 error", vocab)).toBe("Fujitsu");
  });

  it("names no maker for a word two share, or none", () => {
    /* Mitsubishi Electric and Mitsubishi Heavy Industries both start so */
    expect(brandAsked("Mitsubishi ducted E6", vocab)).toBeNull();
    expect(brandAsked("Mitsubishi Electric ducted E6", vocab)).toBe("Mitsubishi Electric");
    expect(brandAsked("what's E6", vocab)).toBeNull();
    expect(brandAsked("Daikin or Fujitsu, E6?", vocab)).toBeNull();
  });

  it("knows only the makers this library holds", () => {
    expect(brandAsked("Toshiba E6", vocab)).toBeNull();
    expect(brandAsked("Toshiba E6", brandVocab([{ title: "RAS-10 service manual", brand: "Toshiba" }]))).toBe("Toshiba");
  });

  it("matches a maker however it's written", () => {
    expect(sameBrand("Mitsubishi Electric", "mitsubishi-electric")).toBe(true);
    expect(sameBrand("Daikin", "Fujitsu")).toBe(false);
    expect(sameBrand(null, "Daikin")).toBe(false);
  });
});
