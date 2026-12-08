import { latestInstalledPack, loadInstalledPack } from "@/lib/studio/packs/server";
import type { DataPack } from "@/lib/studio/packs/schema";
import { cardsFor, findUnit, pipeWords, unitCard, type CardLine } from "../unit-card";

/* A unit's specs on the quote, off its maker's own pack (bug 103): read
   against the packs as installed, so a figure here is the book's. */

const packs: Record<string, DataPack> = {};
beforeAll(async () => {
  for (const brand of ["fujitsu", "mitsubishi-electric", "daikin"]) {
    const ref = await latestInstalledPack(brand);
    packs[brand] = (await loadInstalledPack(ref!.brand, ref!.version)).pack;
  }
});
const all = () => [packs["mitsubishi-electric"]!, packs.daikin!, packs.fujitsu!];
const value = (rows: { label: string; value: string }[], label: string) => rows.find((r) => r.label === label)?.value;

describe("a unit's specs off its maker's pack", () => {
  it("finds a unit in whichever pack names it, not only Mitsubishi Electric's", () => {
    const f = findUnit(all(), "AOTH09KBTA");
    expect(f?.role).toBe("outdoor");
    expect(f?.pack).toBe(packs.fujitsu);
    expect(findUnit(all(), "NOT-A-UNIT-123")).toBeNull();
  });

  it("says a pipe in the inches a trade buys it by, the book's mm where it isn't one", () => {
    expect(pipeWords(6.35, 12.7)).toBe("1/4 and 1/2 inch");
    expect(pipeWords(6.35, 9.52)).toBe("1/4 and 3/8 inch");
    expect(pipeWords(7, 11)).toBe("7 and 11 mm");
  });

  it("gives an outdoor its size, weight, power, breaker, pipe and sound, as its book prints them", () => {
    const card = unitCard(findUnit(all(), "AOTH09KBTA")!);
    expect(card.kind).toBe("Outdoor");
    expect(value(card.rows, "Capacity")).toBe("2.5 kW cooling, 3.2 kW heating");
    expect(value(card.rows, "Size")).toBe("799 mm wide, 542 high, 290 deep");
    expect(value(card.rows, "Weight")).toBe("32 kg");
    expect(value(card.rows, "Power")).toBe("Single phase, draws up to 7.4 A");
    expect(value(card.rows, "Breaker")).toBe("10 A, cable 1.5 mm² or bigger");
    expect(value(card.rows, "Pipe")).toBe("1/4 and 3/8 inch, R32");
    expect(value(card.rows, "Sound")).toBe("41 dB(A)");
  });

  it("leaves out a row the pack doesn't hold, never a figure of our own", () => {
    const card = unitCard(findUnit(all(), "RXJ25TVMA")!);
    expect(value(card.rows, "Breaker")).toBeUndefined();
    expect(value(card.rows, "Size")).toBe("675 mm wide, 550 high, 284 deep");
  });

  it("reads a split's pipe run with the indoor on its system, in the same option", () => {
    const lines: CardLine[] = [
      { id: "o", code: "SUZ-M50VAD-A", optionIndex: 0, system: "Living" },
      { id: "i", code: "PEAD-M50JAA(D)", optionIndex: 0, system: "Living" },
      { id: "x", code: "PEAD-M50JAA(D)", optionIndex: 1, system: "Bed" },
      { id: "n", code: "NOT-A-UNIT-123", optionIndex: 0, system: "Living" },
    ];
    const cards = cardsFor(lines, all());
    expect(cards.o?.role).toBe("outdoor");
    expect(value(cards.o!.rows, "Pipe run")).toBe("Up to 30 m, 30 m height difference");
    expect(value(cards.i!.rows, "Pipe run")).toBe("Up to 30 m, 30 m height difference");
    /* no outdoor on its system: no run said */
    expect(value(cards.x!.rows, "Pipe run")).toBeUndefined();
    expect(cards.n).toBeNull();
  });
});
