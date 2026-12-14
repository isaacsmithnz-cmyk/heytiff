/* HOW A SYSTEM IS BUILT, AFTER THE 3570 WALK (items 10 to 16 of the walk of
   10 December 2026, mocked at https://claude.ai/artifact/9bmh83GS2Ht12K89TCWwtH,
   "build 10 to 16", 14 December 2026). The screens' half, on a made-up
   house over the real Mitsubishi pack: the zone list under its floors,
   Place all, Save system on a combination that fails, Split zone, and
   Update plans from the Menu. */

import { fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { SystemScreen } from "../systems-stack";
import { RoomPanel } from "../rooms-panel";
import { SystemBuilder } from "../system-builder";
import { NewPlansDialog } from "../update-plans-dialog";
import { createDesign, type DesignDocument, type DesignObject, type Point } from "@/lib/studio/document";
import { PACK_SECTIONS, type DataPack, type PackMeta } from "@/lib/studio/packs/schema";
import { assemblePack, type PackSource } from "@/lib/studio/packs/loader";
import { addHead, chooseOutdoor, placeAll } from "@/lib/studio/builder";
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
const ME = "mitsubishi-electric";

const box = (x: number, y: number, w: number, h: number): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];
/** a made-up house on two floors, 10 mm to a unit */
function house(): DesignDocument {
  const doc = createDesign({ name: "Fake VRF house", mode: "blank" });
  const ground = { ...doc.floors[0], name: "Ground floor", level: 0, scaleMmPerUnit: 10 };
  doc.floors = [ground, { ...ground, id: "first", name: "First floor", level: 1, plans: [] }];
  const put = (id: string, name: string, floorId: string, points: Point[]) =>
    doc.objects.push({ id, type: "room", systemId: null, floorId, plane: "room", geometry: { kind: "polygon", points }, props: { name } } as DesignObject);
  put("kf", "Kitchen/Family", ground.id, box(0, 0, 800, 400));
  put("bed2", "Bed 2", ground.id, box(0, 500, 400, 400));
  put("retreat", "Retreat", "first", box(0, 0, 600, 500));
  put("theatre", "Theatre", "first", box(600, 0, 500, 500));
  put("wir", "Bed 2 WIR", "first", box(0, 600, 100, 100));
  return doc;
}
const systemProps = (doc: DesignDocument, id: string) => ({
  doc,
  pack,
  basis,
  systemId: id,
  claiming: false,
  onBack: jest.fn(),
  onOpenRoom: jest.fn(),
  onAddZones: jest.fn(),
  onClaimDone: jest.fn(),
  onBuild: jest.fn(),
  onInstall: jest.fn(),
  onAir: jest.fn(),
  onArmPlace: jest.fn(),
  onPlaceAll: jest.fn(),
  onToggleZone: jest.fn(),
});
function vrf(heads: [string, string][]): { doc: DesignDocument; id: string } {
  const made = newSystem(house(), pack.meta.version, { brand: ME, family: "vrf" });
  let d = made.doc;
  for (const z of [...new Set(heads.map(([z]) => z))]) d = claimZone(d, made.systemId, z);
  d = retypeSystem(d, pack, made.systemId);
  for (const [zoneId, iduModel] of heads) d = addHead(d, pack, { systemId: made.systemId, zoneId, iduModel });
  return { doc: d, id: made.systemId };
}

describe("12: a new system's zones, under their floors", () => {
  it("lists each floor under its name, by load, its small zones folded on their own floor", () => {
    const made = newSystem(house(), pack.meta.version);
    render(<SystemScreen {...systemProps(made.doc, made.systemId)} />);
    const heads = [...document.querySelectorAll("h3.ds-stack-section")].map((h) => h.textContent);
    expect(heads).toEqual(["Ground floor", "First floor"]);
    const names = [...document.querySelectorAll(".ds-stack-row [role='switch']")].map((s) => s.textContent);
    expect(names).toEqual(["Kitchen/Family", "Bed 2", "Retreat", "Theatre"]);
    expect(screen.getByText(/^1 more/)).toBeInTheDocument();
    expect(screen.getByText("Bed 2 WIR")).toBeInTheDocument();
  });
});

describe("14: Place all", () => {
  it("is over Add zones while a head is to place, places them, and holds the outdoor on the pointer", () => {
    const made0 = vrf([["kf", "PEFY-P50VMA-E4"], ["kf", "PEFY-P50VMA-E4"], ["bed2", "PEFY-P25VMA-E4"]]);
    const id = made0.id;
    let doc = made0.doc;
    doc = chooseOutdoor(doc, pack, basis, id, "PUHY-P200YNW-A1");
    const p = systemProps(doc, id);
    const { unmount } = render(<SystemScreen {...p} />);
    const rows = [...document.querySelectorAll(".ds-stack-row")].map((r) => r.textContent);
    expect(rows.indexOf("Place all")).toBe(rows.indexOf("Add zones") - 1);
    fireEvent.click(screen.getByText("Place all"));
    expect(p.onPlaceAll).toHaveBeenCalled();
    expect(p.onArmPlace).toHaveBeenCalledWith(expect.objectContaining({ role: "odu", model: "PUHY-P200YNW-A1" }));
    unmount();
    render(<SystemScreen {...systemProps(placeAll(doc, pack, id), id)} />);
    expect(screen.queryByText("Place all")).toBeNull();
  });
});

describe("15: Save system saves whatever the combination", () => {
  it("saves an outdoor picked before every head is in, its red line still said", () => {
    const made0 = vrf([["kf", "PEFY-P50VMA-E4"]]);
    const id = made0.id;
    let doc = made0.doc;
    doc = chooseOutdoor(doc, pack, basis, id, "PUHY-P500YNW-A1");
    const onClose = jest.fn();
    render(<SystemBuilder next doc={doc} pack={pack} systemId={id} onCommit={() => {}} onClose={onClose} />);
    /* the red line beside it, and Save system not held back by it */
    expect(screen.getByRole("alert")).toBeInTheDocument();
    const save = screen.getByRole("button", { name: "Save system" });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    expect(onClose).toHaveBeenCalled();
  });
});

describe("16: Split zone and Update plans", () => {
  it("puts Split zone over Delete zone on a zone's screen", () => {
    const onSplit = jest.fn();
    render(<RoomPanel doc={house()} roomId="kf" onMutate={() => {}} onMarkWalls={() => {}} onEditSystem={() => {}} onDelete={() => {}} onSplit={onSplit} />);
    const rows = [...document.querySelectorAll(".ds-stack-row")].map((r) => r.textContent);
    expect(rows.indexOf("Split zone")).toBe(rows.indexOf("Delete zone") - 1);
    fireEvent.click(screen.getByText("Split zone"));
    expect(onSplit).toHaveBeenCalled();
  });

  it("chooses the new plans on a design on a job, and links the job first on one that isn't", () => {
    const onChoose = jest.fn();
    const onLinkJob = jest.fn();
    const { rerender } = render(<NewPlansDialog at={{ state: "choose" }} job="job 9001" onChoose={onChoose} onLinkJob={onLinkJob} onClose={() => {}} />);
    expect(screen.getByText(/job 9001's Plans/)).toBeInTheDocument();
    const input = screen.getByLabelText("The new plans") as HTMLInputElement;
    const file = new File(["%PDF"], "Revision B.pdf", { type: "application/pdf" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(onChoose).toHaveBeenCalledWith(file);

    rerender(<NewPlansDialog at={{ state: "reading", name: "Revision B.pdf" }} job="job 9001" onChoose={onChoose} onLinkJob={onLinkJob} onClose={() => {}} />);
    expect(screen.getByText(/Reading Revision B.pdf/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Choose the new plans" })).toBeNull();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();

    rerender(<NewPlansDialog at={{ state: "failed", error: "No floor plan found on its page, so there is nothing to compare." }} job="job 9001" onChoose={onChoose} onLinkJob={onLinkJob} onClose={() => {}} />);
    expect(screen.getByRole("alert")).toHaveTextContent("No floor plan found");
    expect(screen.getByRole("button", { name: "Choose another file" })).toBeInTheDocument();

    rerender(<NewPlansDialog at={{ state: "choose" }} job={null} onChoose={onChoose} onLinkJob={onLinkJob} onClose={() => {}} />);
    fireEvent.click(within(document.body).getByRole("button", { name: "Link job" }));
    expect(onLinkJob).toHaveBeenCalled();
  });
});
