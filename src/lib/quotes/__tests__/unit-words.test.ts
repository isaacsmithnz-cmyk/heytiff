import { byHandOf } from "../lines-job";
import { proposalOf } from "../lines-proposal";
import { followUnits, swapCode, swapKw } from "../unit-words";

/* THE WORDS FOLLOW THE UNITS (3615, 30 November 2026: the design's 6.0 kW
   pair joined to the quote under a Proposal that still said 7.1 kW and the
   M71s; Isaac: "this show be automatic"). The units are as 3615's; the
   words are made up. */

describe("a model named in the words", () => {
  it("becomes the new one, as far as the words name it", () => {
    expect(swapCode("PEAD-M71 low-profile ducted indoor unit", "PEAD-M71JAADR1.TH", "PEAD-M60JAAD.TH")).toBe("PEAD-M60 low-profile ducted indoor unit");
    expect(swapCode("The PEAD-M71JAADR1.TH indoor", "PEAD-M71JAADR1.TH", "PEAD-M60JAAD.TH")).toBe("The PEAD-M60JAAD.TH indoor");
    expect(swapCode("SUZ-M71 outdoor unit on rubber feet", "SUZ-M71VAD-A.TH", "SUZ-M60VAD2-A.TH")).toBe("SUZ-M60 outdoor unit on rubber feet");
  });
  it("leaves a brand's series alone, and a longer code that only starts the same", () => {
    expect(swapCode("A PEAD ducted unit", "PEAD-M71JAADR1.TH", "PEAD-M60JAAD.TH")).toBe("A PEAD ducted unit");
    expect(swapCode("PEAD-M710 is another", "PEAD-M71JAADR1.TH", "PEAD-M60JAAD.TH")).toBe("PEAD-M710 is another");
  });
});

describe("a size named in the words", () => {
  it("becomes the new one, written the same way", () => {
    expect(swapKw("A Mitsubishi Electric 7.1 kW ducted system", 7.1, 6)).toBe("A Mitsubishi Electric 6.0 kW ducted system");
    expect(swapKw("a 7.1kW unit", 7.1, 6)).toBe("a 6.0kW unit");
    expect(swapKw("a 6 kW unit", 6, 7.1)).toBe("a 7.1 kW unit");
  });
  it("leaves another size alone, and a figure that isn't a size", () => {
    expect(swapKw("17.1 kW and 7.15 kW", 7.1, 6)).toBe("17.1 kW and 7.15 kW");
    expect(swapKw("7.1 m of pipe", 7.1, 6)).toBe("7.1 m of pipe");
  });
});

describe("the Proposal and the option's name", () => {
  const swap = { codes: [["PEAD-M71JAADR1.TH", "PEAD-M60JAAD.TH"], ["SUZ-M71VAD-A.TH", "SUZ-M60VAD2-A.TH"]] as [string, string][], kws: [[7.1, 6]] as [number, number][] };
  const proposal = (typed: string[] = []) =>
    proposalOf({
      title: "Ducted air conditioning, upstairs bedrooms",
      intro: "Supply and installation of a 7.1 kW ducted air conditioning system.",
      options: [
        {
          summary: "A Mitsubishi Electric 7.1 kW ducted system serving the three upstairs bedrooms.",
          areas: [{ name: "Units", items: ["PEAD-M71 low-profile ducted indoor unit with drain pump", "SUZ-M71 outdoor unit on rubber isolation feet"] }],
          included: ["All equipment listed"],
        },
      ],
      updatedAt: "2026-11-30T02:21:59.028Z",
      typed,
    });
  const quote = (typed: string[] = []) => ({ ...byHandOf({ byHand: { names: ["Ducted upstairs, Mitsubishi Electric 7.1 kW, three bedrooms"] } }), proposal: proposal(typed) });

  it("says the new unit wherever Tiff wrote the old one", () => {
    const b = followUnits(quote(), 0, swap, "2026-11-30T03:40:00.000Z")!;
    expect(b.names[0]).toBe("Ducted upstairs, Mitsubishi Electric 6.0 kW, three bedrooms");
    expect(b.proposal!.intro).toBe("Supply and installation of a 6.0 kW ducted air conditioning system.");
    expect(b.proposal!.options[0]!.summary).toBe("A Mitsubishi Electric 6.0 kW ducted system serving the three upstairs bedrooms.");
    expect(b.proposal!.options[0]!.areas[0]!.items).toEqual(["PEAD-M60 low-profile ducted indoor unit with drain pump", "SUZ-M60 outdoor unit on rubber isolation feet"]);
    expect(b.proposal!.updatedAt).toBe("2026-11-30T03:40:00.000Z");
  });

  it("leaves a block a person typed as they typed it", () => {
    const b = followUnits(quote(["summary-0"]), 0, swap, "2026-11-30T03:40:00.000Z")!;
    expect(b.proposal!.options[0]!.summary).toContain("7.1 kW");
    expect(b.proposal!.intro).toContain("6.0 kW");
    expect(b.proposal!.typed).toEqual(["summary-0"]);
  });

  it("changes nothing where nothing names the unit", () => {
    expect(followUnits(quote(), 0, { codes: [["MSZ-AP25VGD", "MSZ-AP35VGD"]], kws: [[2.5, 3.5]] }, "now")).toBeNull();
    expect(followUnits(quote(), 0, { codes: [], kws: [] }, "now")).toBeNull();
  });
});
