/* THE HICCUPS OF A BIG VRF DRAWN IN THE STUDIO (10 December 2026: three
   City Multi systems, 17 ducted heads, three floors, every hiccup listed and
   fixed). The screens' half, each reproduced on a made-up house first:

   1. a zone on another system, switched on here, is asked first
   2. Add on a zone that has its unit swaps it; a second is asked for
   3. after Add, the next zone does not open on the last zone's model
   4. the system's name is selected as it opens for typing
   6. more than the load covered is not red; a zone short is said apart
   8. every red thing on a system is said, not the first
   9. a multi's gutter leaves its zones their names

   Over the real Mitsubishi pack. */

import { fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { SystemBuilder, gutterSpacing } from "../system-builder";
import { MoveZoneAsk, SystemScreen } from "../systems-stack";
import { PACK_SECTIONS, type DataPack, type PackMeta } from "@/lib/studio/packs/schema";
import { assemblePack, type PackSource } from "@/lib/studio/packs/loader";
import { createDesign, type DesignDocument, type DesignObject } from "@/lib/studio/document";
import { addHead, allocationsOf } from "@/lib/studio/builder";
import { claimZone, newSystem, retypeSystem } from "@/lib/studio/zones";

const SEED_DIR = join(__dirname, "../../../../data/packs/mitsubishi-electric@2026.1");
function loadPack(): DataPack {
  const meta = JSON.parse(readFileSync(join(SEED_DIR, "meta.json"), "utf8")) as PackMeta;
  const sections: PackSource["sections"] = {};
  for (const s of PACK_SECTIONS) {
    const f = join(SEED_DIR, `${s}.json`);
    if (existsSync(f)) sections[s] = JSON.parse(readFileSync(f, "utf8"));
  }
  return assemblePack({ meta, sections });
}
const pack = loadPack();
const basis = "worst-of-both" as const;

/** a made-up house in a row: each room `w` wide and 450 deep, 10 mm a unit */
function house(rooms: readonly (readonly [string, string, number])[]): DesignDocument {
  const doc = createDesign({ name: "house", mode: "blank" });
  const floorId = doc.floors[0].id;
  let x = 0;
  for (const [id, name, w] of rooms) {
    doc.objects.push({
      id,
      type: "room",
      systemId: null,
      floorId,
      plane: "room",
      geometry: { kind: "polygon", points: [{ x, y: 0 }, { x: x + w, y: 0 }, { x: x + w, y: 450 }, { x, y: 450 }] },
      props: { name },
    } as DesignObject);
    x += w;
  }
  return doc;
}
/** a VRF system on these zones, with these heads */
function vrfOn(doc: DesignDocument, zones: string[], heads: [string, string][], name?: string) {
  const made = newSystem(doc, pack.meta.version, "mitsubishi-electric");
  let d: DesignDocument = {
    ...made.doc,
    systems: made.doc.systems.map((s) =>
      s.id === made.systemId ? { ...s, name: name ?? s.name, settings: { ...s.settings, family: "vrf" as const } } : s
    ),
  };
  for (const z of zones) d = claimZone(d, made.systemId, z);
  d = retypeSystem(d, pack, made.systemId);
  for (const [zoneId, iduModel] of heads) d = addHead(d, pack, { systemId: made.systemId, zoneId, iduModel });
  return { doc: d, id: made.systemId };
}
const ROOMS = [
  ["kf", "Kitchen/Family", 1100],
  ["bed1", "Bed 1", 450],
  ["bed2", "Bed 2", 450],
  ["study", "Study", 400],
] as const;

const list = () => screen.getByRole("region", { name: "Choose a unit" });
const search = (words: string) =>
  fireEvent.change(within(list()).getByRole("textbox", { name: "Search units" }), { target: { value: words } });
const row = (model: string) =>
  within(list())
    .getAllByRole("listitem")
    .find((li) => li.querySelector(".pt-row-name")?.textContent === model) as HTMLElement;
const pressRow = (model: string) => fireEvent.click(within(row(model)).getByRole("button", { name: model }));
const sheet = () => screen.getByRole("complementary", { name: "Unit detail" });
const idus = (d: DesignDocument, id: string) =>
  allocationsOf(d.systems.find((s) => s.id === id)!).filter((a) => a.role === "idu");

beforeEach(() => window.localStorage.clear());

describe("1. a zone on another system is asked first", () => {
  it("says where it is and that its units go with it; Move moves it, Keep leaves it", () => {
    const c = vrfOn(house(ROOMS), ["kf"], [["kf", "PEFY-P100VMA-E4"], ["kf", "PEFY-P100VMA-E4"]], "C");
    const two = newSystem(c.doc, pack.meta.version);
    const onMove = jest.fn();
    const onClose = jest.fn();
    render(<MoveZoneAsk doc={two.doc} zoneId="kf" from={c.id} to={two.systemId} onMove={onMove} onClose={onClose} />);
    const ask = screen.getByRole("dialog", { name: "Move Kitchen/Family to System 2?" });
    expect(ask).toHaveTextContent("It is on C, and its 2 units go with it.");
    fireEvent.click(within(ask).getByRole("button", { name: "Keep it on C" }));
    expect(onClose).toHaveBeenCalled();
    expect(onMove).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole("button", { name: "Move zone" }));
    expect(onMove).toHaveBeenCalled();
  });
});

describe("2. Add on a zone that has its unit", () => {
  it("swaps the zone's unit, in its place, and Add another unit adds a second", () => {
    const t = vrfOn(house(ROOMS), ["bed1", "bed2"], [["bed1", "PEFY-P25VMA-E4"]]);
    const before = idus(t.doc, t.id)[0];
    const onCommit = jest.fn();
    render(<SystemBuilder next doc={t.doc} pack={pack} systemId={t.id} onCommit={onCommit} onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Put the next unit in Bed 1" }));
    search("PEFY-P32VMA");
    pressRow("PEFY-P32VMA-E4");
    expect(within(sheet()).getByText("In place of PEFY-P25VMA-E4")).toBeInTheDocument();
    expect(within(sheet()).queryByRole("button", { name: "Add to Bed 1" })).toBeNull();
    fireEvent.click(within(sheet()).getByRole("button", { name: "Swap to PEFY-P32VMA-E4" }));

    // a second unit, asked for on the card
    fireEvent.click(screen.getByRole("button", { name: "Add another unit" }));
    pressRow("PEFY-P32VMA-E4");
    fireEvent.click(within(sheet()).getByRole("button", { name: "Add to Bed 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Save system" }));
    const built = onCommit.mock.calls[0][0] as DesignDocument;
    const heads = idus(built, t.id);
    expect(heads.map((a) => [a.roomId, a.model])).toEqual([
      ["bed1", "PEFY-P32VMA-E4"],
      ["bed1", "PEFY-P32VMA-E4"],
    ]);
    // the first is the old unit, swapped in place
    expect(heads[0].id).toBe(before.id);
  });

  it("adds to a zone with nothing in it, as it did", () => {
    const t = vrfOn(house(ROOMS), ["bed1", "bed2"], [["bed1", "PEFY-P25VMA-E4"]]);
    render(<SystemBuilder next doc={t.doc} pack={pack} systemId={t.id} onCommit={() => {}} onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Put the next unit in Bed 2" }));
    expect(screen.queryByRole("button", { name: "Add another unit" })).toBeNull();
    search("PEFY-P25VMA");
    pressRow("PEFY-P25VMA-E4");
    expect(within(sheet()).getByRole("button", { name: "Add to Bed 2" })).toBeInTheDocument();
  });
});

describe("3. after Add, the next zone opens on nothing of the last zone's", () => {
  it("puts a 16 kW head in Kitchen/Family, then offers Bed 1 the smallest that covers it", () => {
    const t = vrfOn(house(ROOMS), ["kf", "bed1"], []);
    render(<SystemBuilder next doc={t.doc} pack={pack} systemId={t.id} onCommit={() => {}} onClose={() => {}} />);
    // the first zone with nothing in it is aimed, as the walk had it
    expect(document.querySelector(".ds-sb-coltitle")!.textContent).toBe("Kitchen/Family");
    search("PEFY-P140VMHS");
    pressRow("PEFY-P140VMHS-E");
    fireEvent.click(within(sheet()).getByRole("button", { name: "Add to Kitchen/Family" }));

    // the next zone with nothing in it is aimed, and the 16 kW head is not on offer
    expect(document.querySelector(".ds-sb-coltitle")!.textContent).toBe("Bed 1");
    search("");
    const offered = within(sheet()).getByRole("heading", { level: 3 }).textContent ?? "";
    expect(offered).not.toBe("PEFY-P140VMHS-E");
    expect(within(sheet()).getByRole("button", { name: "Add to Bed 1" })).toBeInTheDocument();
  });
});

describe("4. the system's name", () => {
  it("is selected as it opens for typing, so typing replaces it", () => {
    const t = vrfOn(house(ROOMS), ["bed1"], []);
    render(<SystemBuilder next doc={t.doc} pack={pack} systemId={t.id} onCommit={() => {}} onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "System 1" }));
    const input = screen.getByRole("textbox", { name: "System name" }) as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, "System 1".length]);
  });
});

describe("6. covered, red only when it's short", () => {
  it("leaves more than the load quiet, and says the zone short in red beside it", () => {
    // Kitchen/Family well over on two big heads; Bed 1 short on a P20
    const t = vrfOn(house(ROOMS), ["kf", "bed1"], [["kf", "PEFY-P140VMHS-E"], ["kf", "PEFY-P140VMHS-E"], ["bed1", "PEFY-P20VMA-E4"]]);
    render(<SystemBuilder next doc={t.doc} pack={pack} systemId={t.id} onCommit={() => {}} onClose={() => {}} />);
    const facts = document.querySelector(".ds-sb-facts")!;
    const covered = [...facts.querySelectorAll("span")].find((s) => / covered$/.test(s.textContent ?? "") && !s.querySelector("span"))!;
    expect(covered).not.toHaveClass("bad");
    const bad = [...facts.querySelectorAll("span.bad")].map((s) => s.textContent);
    expect(bad).toEqual(["Bed 1 short"]);
  });

  it("is red when the whole system is under its load", () => {
    const t = vrfOn(house(ROOMS), ["kf", "bed1"], [["kf", "PEFY-P20VMA-E4"], ["bed1", "PEFY-P20VMA-E4"]]);
    render(<SystemBuilder next doc={t.doc} pack={pack} systemId={t.id} onCommit={() => {}} onClose={() => {}} />);
    const facts = document.querySelector(".ds-sb-facts")!;
    const covered = [...facts.querySelectorAll("span")].find((s) => / covered$/.test(s.textContent ?? "") && !s.querySelector("span"))!;
    expect(covered).toHaveClass("bad");
  });
});

describe("8. every red thing on a system is said", () => {
  it("lists each short zone on the system's screen, a row each", () => {
    const t = vrfOn(house(ROOMS), ["kf", "bed1", "bed2"], [["kf", "PEFY-P140VMHS-E"], ["bed1", "PEFY-P20VMA-E4"], ["bed2", "PEFY-P20VMA-E4"]]);
    render(
      <SystemScreen
        doc={t.doc}
        pack={pack}
        basis={basis}
        systemId={t.id}
        claiming={false}
        onBack={jest.fn()}
        onOpenRoom={jest.fn()}
        onAddZones={jest.fn()}
        onClaimDone={jest.fn()}
        onBuild={jest.fn()}
        onInstall={jest.fn()}
        onAir={jest.fn()}
        onArmPlace={jest.fn()}
        onToggleZone={jest.fn()}
      />
    );
    const red = [...document.querySelectorAll(".ds-stack-row.danger")]
      .map((r) => r.textContent ?? "")
      .filter((t) => / short, \d+%/.test(t))
      .map((t) => t.replace(/, \d+%.*$/, ""));
    expect(red).toEqual(["Bed 1 short", "Bed 2 short"]);
  });
});

describe("9. a multi's gutter", () => {
  it("closes up past four zones, never under 4 apart, so the gutter holds near 72", () => {
    expect(gutterSpacing(1)).toBe(12);
    expect(gutterSpacing(4)).toBe(12);
    expect(gutterSpacing(5)).toBe(10);
    expect(gutterSpacing(14)).toBe(4);
    for (const n of [5, 8, 12]) expect(14 + n * gutterSpacing(n) + 8).toBeLessThanOrEqual(72);
  });

  it("leaves fourteen zones on a multi room for their names", () => {
    const names = Array.from({ length: 14 }, (_, i) => [`z${i}`, `Bedroom ${i + 1}`, 400] as const);
    const doc = house(names);
    const made = newSystem(doc, pack.meta.version, "mitsubishi-electric");
    let d = made.doc;
    for (const [id] of names) d = claimZone(d, made.systemId, id);
    render(<SystemBuilder next doc={d} pack={pack} systemId={made.systemId} onCommit={() => {}} onClose={() => {}} />);
    const rows = [...document.querySelectorAll<HTMLElement>(".ds-sb-row")].filter((r) => r.querySelector(".ds-sb-zone"));
    expect(rows.length).toBe(14);
    for (const r of rows) expect(parseFloat(r.style.paddingLeft)).toBeLessThanOrEqual(14 + 14 * 4 + 8);
  });
});
