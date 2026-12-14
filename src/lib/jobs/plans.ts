/* PLANS ON THE JOB (Isaac, 9 November 2026, on the mock
   https://claude.ai/artifact/3gzx9mP747FgTX7qxsH9fe: "Go that" to a plan
   read once, the moment it is pressed into Plans; "Yes, a plans group at the
   top of documents that can be easily read"; then "Build it").

   A PLAN IS A POINTER to one of the job's own files, a PDF of the set or a
   picture of a page, with Tiff's reading of it kept beside the pointer. The
   reading is the Studio's own (lib/studio/reading.ts), keyed by PAGE rather
   than by a design's floors, so every design started from the plan, the heat
   load, Revise the 3D and the quote use the one read and nobody pays for it
   twice. A design made from a plan takes the floors and the reading from
   here (designFromPlan) and reads nothing again.

   Pure: no I/O. The server side is plans-server.ts. */

import type { Building, Floor, PlanImport, PlanImportSource } from "@/lib/studio/document";
import { newId } from "@/lib/studio/document";
import { defaultFloorName, placeSheets, type UploadedSheet } from "@/lib/studio/plans";
import type { TrimRect } from "@/lib/studio/plan-trim";
import { lineUpShift } from "@/lib/studio/line-up";
import type { MeasuredScale, PlanReading, PlanWord, ReadLook, ReadPoint, ReadSpace, SheetReading, SpaceJoin, WallGap } from "@/lib/studio/reading";
import { area, SCALE_AGREES, scaleFromWritten, suggestedRooms } from "@/lib/studio/reading";
export { scaleFromWritten };
import { andList } from "@/lib/swms/library";
import { fmtAuWeekdayDayMonth } from "@/lib/au-dates";
import { pagesWords } from "./take-in";

/** What a page of the set is: a floor's plan is what gets read for rooms;
    the rest is kept by kind so the roof and the site reads know where to look
    and the row can say what it left out. */
export type PlanPageKind = "floor" | "site" | "roof" | "elevation" | "section" | "other";

export type JobPlanPage = {
  /** 1-based, in the set's order */
  n: number;
  kind: PlanPageKind;
  /** a floor's name as the set names it: "Ground floor", "Level 1"; "" otherwise */
  name: string;
  /** a floor's level in the stack, the ground 0; null for a page that isn't a floor */
  level: number | null;
  /** the building of the job's other than the house this floor page draws
      ("Garage", "Pool & cabana"), its level that building's own; absent = the house */
  building?: string;
  /** the full raster, in the studio-plans bucket: floor pages only */
  ref: string | null;
  /** the small raster for its thumbnail: floor pages only */
  preview: string | null;
  /** the full raster's size, in pixels */
  width: number;
  height: number;
  /** the drawing inside its margins (plan-trim.ts): a floor's starting crop */
  trim?: TrimRect;
  /** the page's own words, where they sit on the raster: floor pages only */
  words?: PlanWord[];
  /** building millimetres per raster pixel, off the printed scale; null when the title block doesn't say */
  mmPerPx: number | null;
  /** a floor read by measure (measured-server.ts): its rooms on its own walls,
      or why it couldn't be (no wall fill to measure). Absent: not tried.
      (`measured`, further down, is another thing: a scale off printed dimensions.) */
  walled?: PageWalled;
  /** the scale as printed, "1:100 @ A3", for saying where a scale came from */
  scale: string | null;
  /** the scale off the lengths printed along its dimension lines, for a page
      whose title block prints none (a photographed sketch): read once with
      the plan. Null: looked, and it prints none. Absent: not looked yet.
      Kept apart from mmPerPx: the design carries it, Scale and north says
      it is hers and what it rests on (Isaac, 13 November 2026, on 3517's
      plan, which had to be measured though she'd read its 5 m scale bar),
      and a design made from the plan opens with it on its floor (the mock
      of 14 November 2026: "the scale is already set from the plan's
      printed dimensions"). */
  measured?: MeasuredScale | null;
  /** the scale somebody set on the page (Set scale): from then on it is the
      page's scale, over what's printed and what Tiff measured */
  set?: SetScale | null;
  /** somebody chose this page's floor, or that it isn't a floor plan, in
      the Plans dialog: from then on what it is is theirs, not a guess to
      check (Isaac, 14 November 2026, on the mock's "Changing a floor") */
  picked?: { by: string | null; at: string } | null;
  /** neither its words nor Tiff's look said what it is: filed "other", and
      said on the row, since it may be a floor plan that wasn't read */
  unlooked?: true;
  /** ONE PAGE THAT DRAWS SEVERAL FLOORS (3615, 30 November 2026: an agent's
      picture with the ground floor, the first floor and the site side by
      side, read as one ground floor; Isaac: "cant split floor plan, why
      didnt tiff do it?"). Each floor she finds on it is a page of its own,
      cut out of the page's drawing as a picture of its own, so a design and
      the read take it as they take any floor. `cut` is where it sits on the
      file's page, as parts of the page's width and height; `of` is that
      page's number, for a floor past the first one cut from it, whose own
      `n` is then past the set's pages. */
  cut?: CutBox;
  of?: number;
};

/** Where on a page a floor is drawn, as parts (0 to 1) of the page's width and height. */
export type CutBox = { x: number; y: number; w: number; h: number };

/** The number of the file's page a page is drawn from: its own, or for a floor cut from another's, that one's. */
export const fileNo = (p: Pick<JobPlanPage, "n" | "of">): number => p.of ?? p.n;

/** A design sheet's page of its PDF: none for a picture, or for a floor cut
    from a page, which is a picture of its own and in no set's page size. */
export const sheetPageNo = (plan: { sourceKind: "pdf" | "image" }, p: Pick<JobPlanPage, "n" | "cut">): number | null =>
  plan.sourceKind === "pdf" && !p.cut ? p.n : null;

/** A scale set by hand: the length between two points pressed on the page
    (`a`, `b`, in the page's pixels), or the scale a design measured on its
    floor, which has no points to keep. `by` is the name of who set it. */
export type SetScale = { mmPerPx: number; mm: number | null; a?: ReadPoint; b?: ReadPoint; by: string | null; at: string };

export type JobPlanState = "reading" | "read" | "check" | "failed";

/** A set of drawings, read for its floors, or a specification, read by its
    words for the air (take-in.ts). */
export type JobPlanKind = "drawings" | "spec";

/** A specification's read: its pages on the air, and their words. */
export type SpecWords = { pages: number[]; words: string };

export type JobPlan = {
  id: string;
  jobUuid: string;
  /** the job's file it points to: one of ours (documents.id) or ServiceM8's (sm8_attachments.uuid) */
  documentId: string | null;
  attachmentId: string | null;
  name: string;
  /** the original file's copy in the studio-plans bucket, which the roof and site reads take whole */
  sourceRef: string | null;
  sourceKind: "pdf" | "image";
  /** drawings when absent: every plan before specifications were read */
  kind?: JobPlanKind;
  /** a specification's pages on the air, once read */
  spec?: SpecWords | null;
  pageCount: number;
  pages: JobPlanPage[];
  /** keyed by page: `floors[pageKey(n)]` is what she read off page n, its points in that page's pixels */
  reading: PlanReading | null;
  state: JobPlanState;
  /** why it needs a look, or why it couldn't be read */
  said: string | null;
  addedBy: string | null;
  addedAt: string;
  readAt: string | null;
  /** how far a read has got, written as it goes; null before one starts */
  progress?: PlanProgress | null;
};

/** A floor's rooms measured off its drawing's walls, in the raster's pixels; or `none`, with why. */
export type PageWalled = { spaces: ReadSpace[]; look: ReadLook[]; grid: { x: number[]; y: number[] }; rounds: number; /** the part of the sheet that was measured, in the raster's pixels */ frame?: { left: number; top: number; width: number; height: number }; /** "file": its walls read from the drawing file itself (lib/studio/vector); else measured off its picture */ from?: "file"; /** the file's own walls and the gaps in them, in the raster's pixels */ walls?: ReadPoint[][][]; gaps?: WallGap[]; /** a named room and the unnamed spaces it may be one room with, for the read by picture to settle */ joins?: SpaceJoin[] } | { none: string };

/** A read's place: the pages drawn small, the floors found among them,
    the floors drawn in full, then each floor read with the roof and the site. */
export type PlanProgress = { step: "drawing" | "finding" | "floors" | "measuring" | "reading"; done: number; total: number };

/** The bar under a plan being read: how far along, and in words. Each step
    has its share of the bar, the reading the most since it takes longest.
    Null before the read has said anything. Pure. */
export function planProgressOf(p: PlanProgress | null | undefined): { percent: number; words: string } | null {
  if (!p) return null;
  const part = p.total > 0 ? Math.min(1, Math.max(0, p.done / p.total)) : 0;
  const of = p.total > 0 ? `${Math.min(p.done + 1, p.total)} of ${p.total}` : "";
  switch (p.step) {
    case "drawing":
      return { percent: Math.round(2 + 33 * part), words: p.total > 0 ? `Drawing page ${of}` : "Opening the set" };
    case "finding":
      return { percent: 38, words: "Finding the floors" };
    case "floors":
      return { percent: Math.round(40 + 10 * part), words: p.total > 0 ? `Drawing the floors in full, ${of}` : "Drawing the floors in full" };
    case "measuring":
      return { percent: Math.round(50 + 14 * part), words: p.done >= p.total ? "Rooms set on the walls" : `Measuring the walls and naming the rooms, ${p.done} of ${p.total} floors done` };
    case "reading":
      return { percent: Math.round(64 + 34 * part), words: p.done >= p.total ? "Putting the read together" : `Reading the floors, roof and site, ${p.done} of ${p.total} done` };
  }
}

/** A plan as a screen reads it: its thumbnails signed, and how many designs took it. */
export type JobPlanRead = JobPlan & {
  thumbs: Record<number, string>;
  usedBy: number;
};

/** One of the job's files picked for Plans: ours, or ServiceM8's. */
export type PlanPick = { documentId: string } | { attachmentId: string };

/** The reading's key for a page: a plan's reading is by page, a design's by floor. */
export const pageKey = (n: number) => `p${n}`;

/* ── which pages are floor plans ─────────────────────────────────────────── */

type Word = { text: string };

/* the levels as sets print them, words or the architect's shorthand: LGF,
   GF and FF are 3570's lower ground, ground and first floor plans (Luke's
   CDC set, 20 November 2026), which went unread while the garage's and the
   cabana's "ground floor plans" were taken for the house */
const LEVEL_WORDS =
  "LOWER\\s+GROUND|UPPER\\s+GROUND|GROUND|FIRST|SECOND|THIRD|FOURTH|FIFTH|UPPER|LOWER|BASEMENT|MEZZANINE|ATTIC|LOFT|LEVEL\\s*\\d{1,2}|L\\s?\\d{1,2}|1ST|2ND|3RD|LGF|UGF|LG|UG|GF|FF";
/** a general arrangement plan is the floor plan as the architect names it:
   "GROUND FLOOR GA PLAN", "FIRST FLOOR GENERAL ARRANGEMENT PLAN" (bug 182,
   9 December 2026: a set titled so read as no floor plan in its 6 pages) */
const GA = "(?:GA\\s+|G\\.A\\.\\s*|GENERAL\\s+ARRANGEMENT\\s+)?";
const FLOOR_TITLE = new RegExp(`\\b(?:(${LEVEL_WORDS})\\s+(?:FLOOR\\s+)?${GA}PLAN\\b|\\bFLOOR\\s+${GA}PLAN\\b|\\bPLAN\\s*[-–:]?\\s*(LOWER\\s+GROUND|GROUND|FIRST|SECOND|BASEMENT|LEVEL\\s*\\d{1,2}|LGF|GF|FF))`, "g");
/** a building of its own on the site: its floors aren't the house's */
/** ...named just before the title, as "GARAGE GROUND FLOOR PLAN" names it:
    a room called Pool beside a house's plan is not one */
const OUTBUILDING_BEFORE = /\b(GARAGE|GARGE|CARPORT|CABANA|POOL\s+HOUSE|SHED|GRANNY\s+FLAT|SECONDARY\s+DWELLING|WORKSHOP|BARN)\b[\s&A-Z]{0,12}$/;
/** ...and its name as the set gives it, with the word joined before it: "POOL & CABANA" */
const OUTBUILDING_NAME = /\b((?:[A-Z]+\s*(?:&|AND)\s*)?(?:GARAGE|GARGE|CARPORT|CABANA|POOL\s+HOUSE|SHED|GRANNY\s+FLAT|SECONDARY\s+DWELLING|WORKSHOP|BARN))\b[\s&A-Z]{0,12}$/;
/** a building's name in words: "GARGE" is the garage, "POOL & CABANA" is "Pool & cabana" */
const buildingWord = (raw: string): string => {
  const t = raw.replace(/\bGARGE\b/, "GARAGE").replace(/\s+/g, " ").trim().toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};
/** the building as it stands before the work, named against the title:
    "EXISTING GROUND FLOOR PLAN", "GF PLAN - EXISTING". Only a PROPOSED
    joined to the EXISTING ("PROPOSED/EXISTING", "EXISTING & PROPOSED")
    draws the new over the old: one a word or two off may be the next
    drawing's title, and a legend's "EXISTING WALLS" after the title is no
    qualifier of it */
const EXISTING_BEFORE = /\bEXISTING\W{0,3}$/;
const JOINED_BEFORE = /\bPROPOSED\s*(?:\/|&|AND|\+)\s*EXISTING\W{0,3}$/;
const EXISTING_AFTER = /^\s*[-–:(]\s*EXISTING\b(?!\s*(?:\/|&|AND|\+)\s*PROPOSED)/;
const PROPOSED_BEFORE = /\bPROPOSED\W{0,3}$/;
/** a plan of something other than the rooms: never a floor to read. A
    window and door sheet is named as a phrase ("WINDOW & DOOR PLAN - GF",
    "DOOR SCHEDULE"), not by a bare DOOR, which a floor plan prints beside
    its rooms (3608 page 18, "Window & Door Plan - GF", was read as the
    ground floor and stacked on it). Nor is a sheet of plan details ("GF
    PLAN DETAILS", details drawn off the ground floor): bug 182's job had a
    second set whose "GF PLAN DETAILS" and "L1 PLAN DETAILS" were read as its
    ground and first floors, with no rooms on either */
const NOT_A_FLOOR = /\b(WINDOWS?\s*(?:&|AND|\/|\+)\s*DOORS?|DOORS?\s*(?:&|AND|\/|\+)\s*WINDOWS?|(?:WINDOW|DOOR)S?\s+(?:SCHEDULE|PLAN|LAYOUT)|PLAN\s+DETAILS?|PLUMBING|DEMOLITION|ELECTRICAL|LIGHTING|REFLECTED\s+CEILING|RCP|DRAINAGE|STORMWATER|SEWER|HYDRAULIC|LANDSCAPE|SEDIMENT|EROSION|SET[\s-]?OUT|SLAB|FOOTING|FRAMING|BRACING|TILING|FINISHES|FURNITURE|CEILING\s+PLAN|SHADOW|WASTE|BASIX|FIRE|SIGNAGE|MARKING)\b/;
const SITE_TITLE = /\b(SITE\s+(?:ANALYSIS\s+)?PLAN|LOCATION\s+PLAN|LOCALITY\s+PLAN|SITE\s+AND\s+ROOF\s+PLAN|SITE\/ROOF\s+PLAN|BLOCK\s+PLAN)\b/;
/** a roof plan by its title: not a level marked on an elevation ("ROOF PLAN
    RL 196410"), nor a note pointing at the roof plan ("REFER ROOF PLAN") */
const ROOF_TITLE = /(?<!\b(?:REFER|SEE)(?:\s+TO)?\s+)\bROOF\s+PLAN\b(?!\s*(?:RL|R\.L\.)(?![A-Z]))/;
const ELEVATION_TITLE = /\bELEVATIONS?\b/;
const SECTION_TITLE = /\bSECTIONS?\b/;

/** A plan of something other than the rooms, named as one: the word in the
    plan's title ("DEMOLITION PLAN", "STORMWATER MANAGEMENT PLAN", "PLAN -
    ELECTRICAL", "WINDOW PLAN"), not anywhere on the sheet. A set's legend,
    printed on every sheet, names a sewer's maintenance hole and a setout
    marker: taken from anywhere, they made a floor plan, the roof plan and
    every other sheet of a set "other", and no look was had at them (bug 182, Luke, 9 December 2026:
    "Won't read the plans."). */
function namesAPlanNotAFloor(text: string): boolean {
  for (const m of text.matchAll(new RegExp(NOT_A_FLOOR.source, "g"))) {
    if (/\bPLAN$/.test(m[0])) return true;
    const at = m.index!;
    if (/^(?:\s+[A-Z&/]+){0,2}?\s+PLANS?\b/.test(text.slice(at + m[0].length, at + m[0].length + 40))) return true;
    if (/\bPLANS?\s*[-–:]\s*$/.test(text.slice(Math.max(0, at - 12), at))) return true;
  }
  return false;
}

/** The level a floor's title names: Ground 0, Level 1 and First 1, Basement -1. */
export function levelOfTitle(title: string): { level: number; name: string } | null {
  const t = title.toUpperCase().replace(/\s+/g, " ");
  const num = t.match(/\b(?:LEVEL|L)\s?(\d{1,2})\b/);
  if (num) {
    const n = Number(num[1]);
    return { level: n, name: n === 0 ? "Ground floor" : `Level ${n}` };
  }
  if (/\b(LOWER\s+GROUND|LGF|LG)\b/.test(t)) return { level: -1, name: "Lower ground" };
  if (/\b(UPPER\s+GROUND|UGF|UG)\b/.test(t)) return { level: 1, name: "Upper ground" };
  if (/\bGF\b/.test(t)) return { level: 0, name: "Ground floor" };
  if (/\b(FF|1ST)\b/.test(t)) return { level: 1, name: "Level 1" };
  if (/\b2ND\b/.test(t)) return { level: 2, name: "Level 2" };
  if (/\b3RD\b/.test(t)) return { level: 3, name: "Level 3" };
  if (/\bBASEMENT\b/.test(t)) return { level: -1, name: "Basement" };
  if (/\bGROUND\b/.test(t)) return { level: 0, name: "Ground floor" };
  if (/\bMEZZANINE\b/.test(t)) return { level: 1, name: "Mezzanine" };
  if (/\b(ATTIC|LOFT)\b/.test(t)) return { level: 2, name: "Attic" };
  if (/\bFIRST\b/.test(t)) return { level: 1, name: "Level 1" };
  if (/\bSECOND\b/.test(t)) return { level: 2, name: "Level 2" };
  if (/\bTHIRD\b/.test(t)) return { level: 3, name: "Level 3" };
  if (/\bFOURTH\b/.test(t)) return { level: 4, name: "Level 4" };
  if (/\bFIFTH\b/.test(t)) return { level: 5, name: "Level 5" };
  if (/\bUPPER\b/.test(t)) return { level: 1, name: "Level 1" };
  if (/\bLOWER\b/.test(t)) return { level: -1, name: "Lower floor" };
  return null;
}

export type PageGuess = {
  kind: PlanPageKind;
  name: string;
  level: number | null;
  building?: string;
  /** a page Tiff saw draw two floors or more: each, and where (cutsOf) */
  cuts?: { name: string; level: number; building?: string; box: CutBox }[];
};

/** Room round a floor her box is given, so a wall on its edge isn't lost, as a part of the page. */
const CUT_PAD = 0.02;
/** Smaller than this either way, as a part of the page, a box is no floor plan. */
const CUT_LEAST = 0.08;
/** Two of her boxes overlapping by no more than this, as a part of the page,
    touch: she drew them a hair wide, and they're parted in the middle of it
    (3615: the ground floor and its garage to 50% of the page, the first
    floor from 49%, one look in three; read whole, it stayed one floor). */
const CUT_TOUCH = 0.04;

/** The boxes Tiff gave the floors one page draws, each as a part of the page
    ({left, top, right, bottom}, 0 to 1), made into where each floor is cut:
    padded, kept to the page, and where two padded boxes meet, parted halfway
    between the drawings. Null unless two or more are good boxes, and when
    two of her boxes overlap, which says she didn't see them apart: the page
    is then read whole, as before. Pure. */
export function cutsOf(boxes: readonly { left: number; top: number; right: number; bottom: number }[]): CutBox[] | null {
  const good = boxes.every((b) => [b.left, b.top, b.right, b.bottom].every(Number.isFinite) && b.right - b.left >= CUT_LEAST && b.bottom - b.top >= CUT_LEAST);
  if (!good || boxes.length < 2) return null;
  const at = boxes.map((b) => ({ l: Math.max(0, b.left), t: Math.max(0, b.top), r: Math.min(1, b.right), b: Math.min(1, b.bottom) }));
  const out = at.map((b) => ({ l: Math.max(0, b.l - CUT_PAD), t: Math.max(0, b.t - CUT_PAD), r: Math.min(1, b.r + CUT_PAD), b: Math.min(1, b.b + CUT_PAD) }));
  for (let i = 0; i < at.length; i++) {
    for (let j = i + 1; j < at.length; j++) {
      const [a, c] = [at[i]!, at[j]!];
      /* apart, or touching, along an axis: the first box's far edge no more than a touch past the second's near one */
      const leftFirst = a.l <= c.l;
      const upFirst = a.t <= c.t;
      const overX = leftFirst ? a.r - c.l : c.r - a.l;
      const overY = upFirst ? a.b - c.t : c.b - a.t;
      const apartX = overX <= CUT_TOUCH && (leftFirst ? a.r <= c.r : c.r <= a.r);
      const apartY = overY <= CUT_TOUCH && (upFirst ? a.b <= c.b : c.b <= a.b);
      if (!apartX && !apartY) return null;
      const [p, q] = [out[i]!, out[j]!];
      if (p.l >= q.r || q.l >= p.r || p.t >= q.b || q.t >= p.b) continue;
      if (apartX) {
        const mid = leftFirst ? (a.r + c.l) / 2 : (c.r + a.l) / 2;
        if (leftFirst) [p.r, q.l] = [Math.min(p.r, mid), Math.max(q.l, mid)];
        else [q.r, p.l] = [Math.min(q.r, mid), Math.max(p.l, mid)];
      } else {
        const mid = upFirst ? (a.b + c.t) / 2 : (c.b + a.t) / 2;
        if (upFirst) [p.b, q.t] = [Math.min(p.b, mid), Math.max(q.t, mid)];
        else [q.b, p.t] = [Math.min(q.b, mid), Math.max(p.t, mid)];
      }
    }
  }
  return out.map((b) => ({ x: b.l, y: b.t, w: b.r - b.l, h: b.b - b.t }));
}

/** What a page is, by the words printed on it. The title block names the
    sheet ("GROUND FLOOR PLAN" beside "A-103"), and the words are read in
    print order, so the joined text carries the title whole. Null when the
    words say nothing a classifier could trust: a scan with no text, or a
    page whose words name no kind of drawing. */
export function guessPageByWords(words: readonly Word[] | null | undefined): PageGuess | null {
  if (!words?.length) return null;
  const text = words
    .map((w) => w.text.trim())
    .filter(Boolean)
    .join(" ")
    .toUpperCase()
    .replace(/\s+/g, " ");
  if (!text) return null;
  /* a title that says what kind of plan it is, from the title block first */
  const titles = [...text.matchAll(FLOOR_TITLE)];
  const floor = titles[0];
  const before = (m: RegExpMatchArray) => text.slice(Math.max(0, m.index! - 24), m.index!);
  const after = (m: RegExpMatchArray) => text.slice(m.index! + m[0].length, m.index! + m[0].length + 28);
  const existing = (m: RegExpMatchArray) =>
    (EXISTING_BEFORE.test(before(m)) && !JOINED_BEFORE.test(before(m))) || (EXISTING_AFTER.test(after(m)) && !PROPOSED_BEFORE.test(before(m)));
  const notAFloor = (m: RegExpMatchArray) => NOT_A_FLOOR.test(text.slice(Math.max(0, m.index! - 24), m.index! + m[0].length + 24));
  if (floor && !notAFloor(floor)) {
    /* a garage's or a cabana's floor is that building's, not the house's:
       stacked with the house it stood on its top floor in the 3D (3570: the
       garage as level 2 over the first floor), so it was filed as other and
       never drawn. Now a design holds buildings (studio/buildings.ts): it's
       a floor of its own building, its level that building's. A sheet that
       draws two of its floors (3570's A105, the garage's ground and first
       floors side by side) is one floor of it, named for both. */
    if (OUTBUILDING_BEFORE.test(before(floor))) {
      const building = buildingWord(before(floor).match(OUTBUILDING_NAME)?.[1] ?? "Outbuilding");
      const mine = titles.filter((m) => !notAFloor(m) && OUTBUILDING_BEFORE.test(before(m)));
      const lvs = [...new Map(mine.flatMap((m) => { const l = levelOfTitle(m[0]); return l ? [[l.level, l.name] as const] : []; })).entries()].sort((a, b) => a[0] - b[0]);
      const level = lvs[0]?.[0] ?? 0;
      const name = lvs.length > 1 ? `${building}, ${lvs.map(([, n]) => n.toLowerCase()).join(" and ")}` : level === 0 ? building : `${building}, ${(lvs[0]?.[1] ?? defaultFloorName(level)).toLowerCase()}`;
      return { kind: "floor", name, level, building };
    }
    const house = titles.filter((m) => !notAFloor(m) && !OUTBUILDING_BEFORE.test(before(m)));
    /* the house as it stands before the work isn't the floor that's built
       (the look's own rule, plans-server.ts): an alterations set draws both,
       and the two read as one ground floor put the real one a floor up. One
       that draws the new over the old, "EXISTING/PROPOSED", is the floor; a
       sheet drawing the old beside the new isn't one floor to read. */
    if (house.some(existing)) return { kind: "other", name: "", level: null };
    /* a page naming floors at two levels may be a cover's drawing list, a
       sheet drawing two floors, or one floor whose stair says "REFER FIRST
       FLOOR PLAN": the words don't say which, so it's left to the look,
       which takes a cover for one (a cover read as the ground floor put the
       house's own a floor up; one taken as other lost a floor unsaid) */
    if (new Set(house.flatMap((m) => levelOfTitle(m[0])?.level ?? [])).size > 1) return null;
    const lv = levelOfTitle(floor[0]);
    return { kind: "floor", name: lv?.name ?? "Floor plan", level: lv?.level ?? 0 };
  }
  /* a plan of something other than the rooms, named as one: not a floor to read, and not for a look either */
  if (!floor && namesAPlanNotAFloor(text)) return { kind: "other", name: "", level: null };
  if (SITE_TITLE.test(text)) return { kind: "site", name: "", level: null };
  if (ROOF_TITLE.test(text)) return { kind: "roof", name: "", level: null };
  if (ELEVATION_TITLE.test(text) && !/\bPLAN\b/.test(text)) return { kind: "elevation", name: "", level: null };
  if (SECTION_TITLE.test(text) && !/\bPLAN\b/.test(text)) return { kind: "section", name: "", level: null };
  if (floor) return { kind: "other", name: "", level: null };
  return null;
}

/** The floor pages, the lowest first. */
export const floorPagesOf = (plan: { pages: readonly JobPlanPage[] }): JobPlanPage[] =>
  plan.pages.filter((p) => p.kind === "floor" && p.ref).sort((a, b) => (a.level ?? 0) - (b.level ?? 0) || a.n - b.n);

/* ── a page's scale ───────────────────────────────────────────────────────── */

/* ONE SET, ONE SCALE: a set's floors stand over each other from their
   pages' corners, so a floor measured 2% off the one under it is 0.8 m out
   at 40 m (plan-set.ts gives a design's floors the same rule). A set's
   floor pages are its file's, drawn at one size. */

/** How far apart two floors' scales may be and still line up: 1% is 0.2 m
    across a 20 m house, about a wall. */
const LINES_UP = 0.01;

/** A page's own sure scale: the one somebody set on it, else the one it prints. */
const ownSure = (p: JobPlanPage): number | null => (p.set && p.set.mmPerPx > 0 ? p.set.mmPerPx : p.mmPerPx) || null;

/** Two floor pages of one set. */
const sameSet = (a: JobPlanPage, b: JobPlanPage) => a.n !== b.n && a.kind === "floor" && b.kind === "floor" && a.width === b.width && a.height === b.height;

/** The floor page of `set` whose sure scale a page's measure, `mm`, is but
    for noise, the measuring's own leeway (SCALE_AGREES), well inside the
    nearest two scales a plan is drawn at, 1:125 and 1:150; the first, in
    the set's order. Null when none is. */
function sureOfSet(page: JobPlanPage, set: readonly JobPlanPage[], mm: number): JobPlanPage | null {
  for (const q of set) {
    const sure = sameSet(page, q) ? ownSure(q) : null;
    if (sure && Math.abs(mm / sure - 1) <= SCALE_AGREES) return q;
  }
  return null;
}

/** A page's scale and what it rests on: the one somebody set, else the one
    the title block prints, else the lengths printed along its dimension
    lines, else the sizes written in its rooms. Given the plan's pages, one
    only measured takes the sure scale a floor of its set has where the two
    are one but for the measuring's noise, and `of` is that floor's page.
    Null: none to be had. */
export function pageScale(page: JobPlanPage, spaces: readonly ReadSpace[], set: readonly JobPlanPage[] = []): { mmPerPx: number; from: string; sure: boolean; of?: number } | null {
  if (page.set && page.set.mmPerPx > 0) {
    const who = page.set.by ?? "someone";
    return { mmPerPx: page.set.mmPerPx, from: page.set.mm ? `the ${Math.round(page.set.mm)} mm ${who} measured on it` : `the scale ${who} measured in a design`, sure: true };
  }
  if (page.mmPerPx) return { mmPerPx: page.mmPerPx, from: page.scale ? `the plan's printed scale, ${page.scale}` : "the plan's scale", sure: true };
  const w = page.measured ? null : scaleFromWritten(spaces);
  const own = page.measured
    ? { mmPerPx: page.measured.mmPerPx, from: page.measured.sure ? page.measured.from : `${page.measured.from}, one figure alone`, sure: page.measured.sure }
    : w
      ? { mmPerPx: w.mmPerPx, from: `the sizes written in ${w.rooms} of its rooms`, sure: true }
      : null;
  const of = own && sureOfSet(page, set, own.mmPerPx);
  if (!of) return own;
  return { mmPerPx: ownSure(of)!, from: of.set && of.set.mmPerPx > 0 ? `the scale ${of.set.by ?? "someone"} set on page ${of.n}` : `page ${of.n}'s printed scale${of.scale ? `, ${of.scale}` : ""}`, sure: true, of: of.n };
}

/** The spaces she read on a page. */
const spacesOn = (reading: PlanReading | null, n: number): ReadSpace[] => (reading?.floors[pageKey(n)] ?? []).flatMap((s) => s.spaces);

type ScaledPlan = Pick<JobPlan, "pages" | "reading" | "state"> & { kind?: JobPlanKind };

/** The floor pages she read, each with its scale. */
const scalesOf = (plan: ScaledPlan) =>
  plan.kind === "spec" || (plan.state !== "read" && plan.state !== "check")
    ? []
    : floorPagesOf(plan)
        .filter((p) => plan.reading?.floors[pageKey(p.n)]?.length)
        .map((p) => ({ page: p, scale: pageScale(p, spacesOn(plan.reading, p.n), plan.pages) }));

/** The pages of a set left on scales that don't line up, the ones not on a
    sure scale of the set: two measures neither surer than the other, or one
    too far from the set's to be taken for it (it may be drawn at another
    scale). Two scales a person set or the drawing prints are theirs to say. */
function offScale(each: ReturnType<typeof scalesOf>): number[] {
  return each
    .filter(({ page, scale }) => scale && !ownSure(page) && scale.of == null)
    .filter((a) => each.some((b) => b.scale && sameSet(a.page, b.page) && Math.abs(a.scale!.mmPerPx / b.scale.mmPerPx - 1) > LINES_UP))
    .map((a) => a.page.n);
}

/** What a read plan asks of a person about its scale, page by page
    (Isaac, 14 November 2026: "Like plans uploaded, tiff read but scale is
    incomplete?", "Yep"): `set` where the page has no scale to be had, so
    its rooms have no sizes; `check` where the scale rests on one printed
    figure alone, which is usable and worth a look, or where a floor isn't
    on its set's scale, so it won't line up over the others. */
export function scaleAsks(plan: ScaledPlan): { n: number; ask: "set" | "check" }[] {
  const each = scalesOf(plan);
  const off = offScale(each);
  return each.flatMap(({ page, scale }): { n: number; ask: "set" | "check" }[] => (!scale ? [{ n: page.n, ask: "set" }] : !scale.sure || off.includes(page.n) ? [{ n: page.n, ask: "check" }] : []));
}

/** The line's sentence on the scale: what's missing, or what the sizes rest on. */
export function scaleSaid(plan: ScaledPlan): string | null {
  const each = scalesOf(plan);
  if (!each.length) return null;
  const many = each.length > 1;
  const none = each.filter((e) => !e.scale).map((e) => e.page.n);
  if (none.length) {
    if (!many || none.length === each.length) return "No scale on the plan, so the rooms have no sizes";
    return `No scale on ${pagesWordOf(none).toLowerCase()}, so ${none.length === 1 ? "its" : "their"} rooms have no sizes`;
  }
  const off = offScale(each);
  if (off.length) return `Its floors aren't on one scale, so they may not line up: check ${pagesWordOf(off).toLowerCase()}`;
  const one = each.find((e) => !e.scale!.sure);
  if (one) {
    const figure = one.page.measured?.from.match(/\d+/)?.[0];
    return `${many ? `Page ${one.page.n} scaled` : "Scaled"} off one printed figure${figure ? `, the ${figure} mm` : ""}`;
  }
  /* in the plan's own row, "the plan's printed scale" is its printed scale */
  return `Scaled off ${each[0].scale!.from.replace(/^the plan's /, "its ")}`;
}

/** The floor area she read, in m², once every page she read has a scale. */
export function areaM2Of(plan: ScaledPlan): number | null {
  const each = scalesOf(plan);
  if (!each.length || each.some((e) => !e.scale)) return null;
  let m2 = 0;
  for (const { page, scale } of each) {
    for (const sheet of plan.reading?.floors[pageKey(page.n)] ?? []) {
      for (const s of suggestedRooms(sheet)) if (s.outline.length >= 3) m2 += area(s.outline) * scale!.mmPerPx * scale!.mmPerPx * 1e-6;
    }
  }
  return m2 > 0 ? Math.round(m2) : null;
}

/* ── what the read came to ───────────────────────────────────────────────── */

/** How many rooms she found on a page. */
export const roomsOnPage = (reading: PlanReading | null, n: number): number =>
  (reading?.floors[pageKey(n)] ?? []).reduce((sum, s) => sum + suggestedRooms(s).length, 0);

/** "Pages 3 and 4", "Page 7": 1-based page numbers. */
export function pagesWordOf(ns: readonly number[]): string {
  const n = [...ns].sort((a, b) => a - b).map(String);
  if (n.length === 0) return "No pages";
  if (n.length === 1) return `Page ${n[0]}`;
  return `Pages ${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
}

/** The state a read plan is in, and what to say about it. Read, when every
    floor page read as a floor; Check the read when a page she read has no
    rooms on it, a page couldn't be read, two floor pages read at one level,
    a page wasn't looked at, the read left something out (its `missed`: the
    roof, the site, the schedule), or the set had no floor plan in it. What's
    said goes in the row's grey line after the facts, and is worked out again
    here each time, so it stands after Choose floors. */
/** Where a floor page stands: its building's, and its level in it. */
export const levelKey = (p: Pick<JobPlanPage, "building" | "level">): string => `${p.building ?? ""}\u0000${p.level}`;

export function stateOfRead(pages: readonly JobPlanPage[], reading: PlanReading | null): { state: JobPlanState; said: string | null } {
  if (!reading) return { state: "failed", said: "The plans couldn't be read" };
  const floors = pages.filter((p) => p.kind === "floor" && p.ref);
  if (floors.length === 0) {
    const n = pages.length;
    return { state: "check", said: n === 1 ? "No floor plan found on its page" : `No floor plan found in its ${n} pages` };
  }
  const said: string[] = [];
  for (const f of reading.failed) {
    const n = Number(f.floorId.replace(/^p/, ""));
    /* a page somebody said isn't a floor plan was never one to read */
    if (Number.isFinite(n) && pages.some((p) => p.n === n && p.kind !== "floor")) continue;
    said.push(`Page ${Number.isFinite(n) ? n : f.floorId} couldn't be read: ${f.reason}`);
  }
  for (const p of floors) {
    const sheets = reading.floors[pageKey(p.n)];
    if (!sheets?.length || p.picked) continue;
    if (roomsOnPage(reading, p.n) < 2) said.push(`Page ${p.n} has no rooms on it, so it may not be a floor plan`);
  }
  /* two pages read at one level (an existing and a proposed, a cover, a
     west half) stay there, neither put a floor up to make room, which
     stood a ground floor on top of the house: which is which is for a
     person to say, and once they have it is theirs. A garage's or a
     cabana's ground floor is its own building's, never the house's (3570's
     read again, 29 November 2026: its A105 and A106 were asked about as
     a third and fourth Ground floor) */
  const atLevel = new Map<string, JobPlanPage[]>();
  for (const p of floors) if (p.level !== null && !p.picked) atLevel.set(levelKey(p), [...(atLevel.get(levelKey(p)) ?? []), p]);
  for (const on of atLevel.values()) {
    if (on.length < 2) continue;
    said.push(`${pagesWordOf(on.map((p) => p.n))} ${on.length === 2 ? "both" : "all"} read as ${on[0].name || defaultFloorName(on[0].level as number)}: choose which floor each is`);
  }
  const unlooked = pages.filter((p) => p.unlooked).map((p) => p.n);
  if (unlooked.length) said.push(`Tiff didn't get to look at ${pagesWords(unlooked)}, which ${unlooked.length === 1 ? "may be a floor plan" : "may be floor plans"}`);
  said.push(...(reading.missed ?? []));
  return said.length ? { state: "check", said: said.join(". ") } : { state: "read", said: null };
}

/* ── choosing a page's floor ──────────────────────────────────────────────── */

/** The pages of a set that can be given a floor: the ones she drew, which
    are the ones she read as floor plans, whatever they've been called since. */
export const choosablePages = (plan: { pages: readonly JobPlanPage[] }): JobPlanPage[] => plan.pages.filter((p) => !!p.ref);

/** "Not a floor plan" in a page's floor menu. */
export const NOT_A_FLOOR_PLAN = "none";

/** A page's floor menu: from a basement up to one above the set's top
    floor, each by the name the set gives it where it has one, then Not a
    floor plan (the mock of 14 November 2026: Basement 1, Ground floor,
    Level 1, Level 2, Not a floor plan). */
export function floorOptions(plan: { pages: readonly JobPlanPage[] }): { value: string; label: string }[] {
  const floors = plan.pages.filter((p) => p.kind === "floor" && p.level !== null && !p.building);
  const levels = floors.map((p) => p.level as number);
  const low = Math.min(-1, ...levels);
  const high = Math.max(1, ...levels.map((l) => l + 1));
  const out: { value: string; label: string }[] = [];
  for (let level = low; level <= high; level++) out.push({ value: String(level), label: floorNameAt(plan, level) });
  out.push({ value: NOT_A_FLOOR_PLAN, label: "Not a floor plan" });
  return out;
}

/** A level's name in a set: what its floor page there is called, else the
    plain name for the level. */
function floorNameAt(plan: { pages: readonly JobPlanPage[] }, level: number): string {
  return plan.pages.find((p) => p.kind === "floor" && p.level === level && p.name && !p.building)?.name || defaultFloorName(level);
}

/** A page's place in its floor menu. */
export const floorValueOf = (p: JobPlanPage): string => (p.kind === "floor" && p.level !== null ? String(p.level) : NOT_A_FLOOR_PLAN);

/** The set's pages with the floors somebody chose: a page given a level is
    a floor plan at it, named as the set names that level; Not a floor plan
    takes it out of the floors, its picture kept so it can be put back.
    Every page that can be chosen is marked picked, since whoever saved
    them looked at each. Check the read's answers ("these") change and mark
    only the pages they name, so a question skipped is still asked; their
    Undo ("undo") puts those pages back as Tiff read them, unmarked. */
export type ChooseHow = "all" | "these" | "undo";
export function chooseFloors(pages: readonly JobPlanPage[], chosen: Readonly<Record<number, string>>, by: string | null, at: string, how: ChooseHow = "all"): JobPlanPage[] {
  const picked = how === "undo" ? null : { by, at };
  const next = pages.map((p): JobPlanPage => {
    if (!p.ref) return p;
    if (how !== "all" && chosen[p.n] === undefined) return p;
    const value = chosen[p.n] ?? floorValueOf(p);
    if (value === NOT_A_FLOOR_PLAN) return { ...p, kind: "other", level: null, picked };
    const level = Number(value);
    if (!Number.isInteger(level)) return { ...p, picked };
    if (p.kind === "floor" && p.level === level) return { ...p, picked };
    return { ...p, kind: "floor", level, picked };
  });
  /* a page moved to a level is called what the set calls that level */
  return next.map((p) => {
    const was = pages.find((q) => q.n === p.n)!;
    /* a building's floor keeps the building's name for it */
    if (p.kind !== "floor" || p.level === null || p.building || (was.kind === "floor" && was.level === p.level)) return p;
    const named = next.find((q) => q.n !== p.n && q.kind === "floor" && q.level === p.level && q.name && !q.building)?.name;
    return { ...p, name: named || defaultFloorName(p.level) };
  });
}

/* ── the words a row says ─────────────────────────────────────────────────── */

/** The floors by name, "Ground floor and Level 1", in stack order. */
export const floorNamesOf = (plan: { pages: readonly JobPlanPage[] }): string => andList(floorPagesOf(plan).map((p) => p.name || defaultFloorName(p.level ?? 0)));

const dayOf = (iso: string | null): string | null => (iso ? fmtAuWeekdayDayMonth(iso.slice(0, 10)) : null);

/* ── a set replaced by a later one ──────────────────────────────────────── */

const isReadSet = (p: JobPlan) => p.kind !== "spec" && (p.state === "read" || p.state === "check") && floorPagesOf(p).length > 0;

/** The later set on the job that replaces a set of drawings: the newest
    read since it that draws one of its floors. A replaced set is kept, its
    row grey (the builder's package mock, https://claude.ai/artifact/6FP52g4ropVpfAqqzNLk2c,
    board 4: "Issue G stays, marked Replaced"; Isaac, 15 November 2026:
    "Build the Replaced word on the job's Plans"). Null when nothing has. */
export function replacedBy(plan: JobPlan, plans: readonly JobPlan[]): JobPlan | null {
  if (!isReadSet(plan)) return null;
  const at = Date.parse(plan.addedAt) || 0;
  const levels = new Set(floorPagesOf(plan).map((p) => p.level ?? 0));
  return (
    plans
      .filter((p) => p.id !== plan.id && isReadSet(p) && (Date.parse(p.addedAt) || 0) > at && floorPagesOf(p).some((pg) => levels.has(pg.level ?? 0)))
      .sort((a, b) => (Date.parse(b.addedAt) || 0) - (Date.parse(a.addedAt) || 0))[0] ?? null
  );
}

/** A replaced set's line: by which set and when, and kept while a design uses it. */
export function replacedLine(plan: Pick<JobPlanRead, "usedBy">, by: Pick<JobPlan, "name" | "addedAt">): string {
  const day = dayOf(by.addedAt);
  const kept = plan.usedBy > 0 ? `, and kept: ${plan.usedBy === 1 ? "a design still uses it" : `${plan.usedBy} designs still use it`}` : "";
  return `Replaced by ${by.name}${day ? ` on ${day}` : ""}${kept}`;
}

/** The plan's part of its row's grey line, after the file's own facts:
    what was read and when, what needs a look, or who is adding it; for a
    set a later one replaced, that. */
export function planLine(plan: JobPlanRead, today?: string, replaced?: JobPlan | null): string {
  if (replaced) return replacedLine(plan, replaced);
  if (plan.state === "reading") {
    const day = plan.addedAt.slice(0, 10);
    const when = today && day === today ? "today" : (dayOf(plan.addedAt) ?? "");
    return [`Added to Plans${plan.addedBy ? ` by ${plan.addedBy}` : ""}`, when].filter(Boolean).join(" ");
  }
  if (plan.state === "failed") return plan.said ? `Couldn't be read: ${plan.said.replace(/^The plans couldn't be read:?\s*/i, "") || "try again"}` : "Couldn't be read";
  if (plan.kind === "spec") {
    const day = dayOf(plan.readAt);
    if (plan.state === "check") return plan.said ?? "Check the read";
    const air = plan.spec?.pages.length ? `The specification's ${pagesWords(plan.spec.pages)} read for air, ventilation and exhaust` : "The specification";
    return `${air}${day ? `, on ${day}` : ""}`;
  }
  const floors = floorPagesOf(plan);
  const parts: string[] = [];
  if (floors.length) {
    const what = [floorNamesOf(plan), plan.reading?.roof ? "the roof" : null, plan.reading?.site ? "the site" : null].filter((s): s is string => !!s);
    const list = andList(what);
    const day = dayOf(plan.readAt);
    parts.push(plan.state === "check" ? `${pagesWordOf(floors.map((p) => p.n))} read: ${list}` : `${list}${day ? `, read on ${day}` : ""}`);
  }
  if (plan.state === "check" && plan.said) parts.push(plan.said);
  const scale = scaleSaid(plan);
  if (scale) parts.push(scale);
  if (plan.usedBy > 0) parts.push(plan.usedBy === 1 ? "Used by 1 design" : `Used by ${plan.usedBy} designs`);
  return parts.join(". ");
}

/** The plan's line on its subfloor, under its read (the mock
    https://claude.ai/artifact/B2Cr5YiUkZG7eSrsLd8Uum): where it runs and
    how high, the height typed in a design once there is one; or where the
    set only names one. Nothing when the set has none. */
export function subfloorLine(plan: Pick<JobPlan, "reading">): string | null {
  const sub = plan.reading?.roof?.subfloor;
  if (!sub) return null;
  if (sub.shown === "mentioned") {
    /* its own note, the first that names it */
    const words = sub.words.split(/;|\s\(/)[0].trim().replace(/[.\s]+$/, "");
    return `${sub.sheet || "The plans"} ${words ? `says “${words}”` : "names a subfloor"}, but no plan draws a subfloor`;
  }
  /* a short list of rooms, however she put it */
  const rooms = sub.rooms.replace(/^under\s+/i, "").split(/[.(;:]/)[0].trim();
  const where = rooms ? `Subfloor under ${rooms.replace(/^the\s+/i, "the ")}` : `Subfloor drawn${sub.sheet ? ` on ${sub.sheet}` : ""}`;
  if (sub.set) {
    const day = dayOf(sub.set.at);
    return `${where}, ${sub.set.heightMm} mm, set${sub.set.by ? ` by ${sub.set.by}` : ""}${sub.set.design ? ` in ${sub.set.design}` : ""}${day ? ` on ${day}` : ""}`;
  }
  if (sub.heightMm > 0) return `${where}, ${/^measured/i.test(sub.heightFrom) ? "about " : ""}${sub.heightMm} mm${sub.heightFrom ? `, ${sub.heightFrom}` : ""}`;
  return `${where}. Its height isn't on the plans`;
}

/** The state word on the row's right. A read plan with a page that has no
    scale says so in orange, Scale needed: what's missing, beside Read and
    Check the read. */
export function planStateWord(plan: ScaledPlan, replaced?: JobPlan | null): { word: string; tone: "info" | "good" | "look" | "wrong" } {
  /* a set a later one replaced is for your information: nothing to do to it */
  if (replaced) return { word: "Replaced", tone: "info" };
  switch (plan.state) {
    case "reading":
      return { word: "Reading the plans", tone: "info" };
    case "read":
      return scaleAsks(plan).some((a) => a.ask === "set") ? { word: "Scale needed", tone: "look" } : { word: "Read", tone: "good" };
    case "check":
      return { word: "Check the read", tone: "look" };
    default:
      return { word: "Not read", tone: "wrong" };
  }
}

/** A floor page's caption under its thumbnail: "Ground floor, page 3". */
export const pageCaption = (p: JobPlanPage) => `${p.name || defaultFloorName(p.level ?? 0)}, page ${fileNo(p)}`;

/** The line under a plan in the Studio's New design: what she read and when. */
export function planReadLine(plan: JobPlanRead, replaced?: JobPlan | null): string {
  if (replaced) return replacedLine(plan, replaced);
  if (plan.state === "reading") return "Tiff is reading the plans";
  if (plan.state === "failed") return planLine(plan);
  const floors = floorPagesOf(plan);
  if (!floors.length) return plan.said ?? "No floor plan found";
  const rooms = floors.map((p) => roomsOnPage(plan.reading, p.n));
  const same = rooms.every((r) => r === rooms[0]);
  const roomsWord = same ? `${rooms[0]} rooms${floors.length > 1 ? " each" : ""}` : `${rooms.reduce((a, b) => a + b, 0)} rooms`;
  const m2 = areaM2Of(plan);
  const what = [`${floorNamesOf(plan)}, ${roomsWord}${m2 ? `, ${m2} m²` : ""}`, plan.reading?.roof ? "the roof" : null, plan.reading?.site ? "the site" : null].filter((s): s is string => !!s);
  const day = dayOf(plan.readAt);
  const scale = scaleSaid(plan);
  return `${day ? `Read on ${day}: ` : ""}${andList(what)}${plan.state === "check" && plan.said ? `. ${plan.said}` : ""}${scale ? `. ${scale}` : ""}`;
}

/* ── a design from a plan ────────────────────────────────────────────────── */

export type DesignFromPlan = {
  floors: Floor[];
  planImport: PlanImport;
  reading: PlanReading | null;
  /** the buildings other than the house its floor pages draw (studio/buildings.ts) */
  buildings?: Building[];
};

/** The floors a design opens with from a job's plan, one per floor page at
    its level, the sheet the page's own raster, the scale the title block's
    where it printed one; the import record the Studio's Edit plans reads;
    and her reading of the plan, moved onto the design's floors and sheets
    (its points stay where they are: a sheet's pixels are its page's). */
/** A floor plan's own floor level, in metres, from the levels it prints
    ("FFL 194.000", "FFL: RL 197.700"): the one printed most, and of two
    printed as often the higher, since a step down is to outside (3570's
    ground floor prints 194.000 in its hall and 193.850 on its colonnade).
    A set that prints its levels from its ground floor up reads ±0.000
    there and -2.800 a basement down. Null when it prints none. Pure. */
export function floorLevelOf(words: readonly { text: string }[] | null | undefined): number | null {
  if (!words?.length) return null;
  const count = new Map<number, number>();
  /* "194.000", "+60,240", "63, 315", "-2.800": metres, the comma Ipsum's way
     of writing the point; a minus only where it touches the figure, since
     "FFL - 194.000" is a dash between the words */
  const NUM = /(?:([-−])|[+±]\s*)?(\d{1,3})[.,]\s?(\d{2,3})\b/;
  for (let i = 0; i < words.length; i++) {
    const t = words[i].text.trim();
    if (!/\bF\.?F\.?L\b/i.test(t)) continue;
    const m = NUM.exec(t.replace(/^.*?F\.?F\.?L\.?/i, "")) ?? NUM.exec(words[i + 1]?.text ?? "") ?? NUM.exec(words[i + 2]?.text ?? "");
    if (!m) continue;
    /* + 0 so a level of -0.000 is the datum's own */
    const v = (m[1] ? -1 : 1) * Number(`${m[2]}.${m[3]}`) + 0;
    count.set(v, (count.get(v) ?? 0) + 1);
  }
  if (!count.size) return null;
  return [...count].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
}

export function designFromPlan(plan: JobPlan): DesignFromPlan {
  const floors = floorPagesOf(plan);
  const byLevel = new Map<number, JobPlanPage[]>();
  /* the house's floors stack and line up here; a building's are its own, after */
  for (const p of floors.filter((pg) => !pg.building)) {
    const level = p.level ?? 0;
    byLevel.set(level, [...(byLevel.get(level) ?? []), p]);
  }
  const levels = [...byLevel.keys()].sort((a, b) => a - b);
  const sheetOf = new Map<number, { floorId: string; sheetId: string }>();
  const made: Floor[] = levels.map((level) => {
    const on = byLevel.get(level)!;
    const sheets: UploadedSheet[] = on.map((p) => ({
      label: p.name || defaultFloorName(level),
      ref: p.ref!,
      pageNumber: sheetPageNo(plan, p),
      width: p.width,
      height: p.height,
      ...(p.trim ? { crop: { ...p.trim } } : {}),
    }));
    const plans = placeSheets([], sheets);
    const id = newId("flr");
    on.forEach((p, i) => sheetOf.set(p.n, { floorId: id, sheetId: plans[i].id }));
    /* the scale somebody set first, then the printed one, then the one of
       those a floor of the set has where this page's own measure is it but
       for noise; one only measured is the design's to offer (proposedScale) */
    const scaled = on
      .map((p) => {
        const scale = pageScale(p, spacesOn(plan.reading, p.n), plan.pages);
        return ownSure(p) ?? (scale?.of != null ? scale.mmPerPx : null);
      })
      .find((mm) => !!mm);
    return {
      id,
      name: on[0].name || defaultFloorName(level),
      level,
      scaleMmPerUnit: scaled ?? null,
      northDeg: null,
      northPos: null,
      plans,
    };
  });

  /* each floor as tall as the plans print it: the next floor's FFL less its own */
  const ffl = new Map(levels.map((level) => [level, byLevel.get(level)!.map((p) => floorLevelOf(p.words)).find((v) => v != null) ?? null]));
  for (const f of made) {
    const here = ffl.get(f.level);
    const above = ffl.get(f.level + 1);
    if (here == null || above == null) continue;
    const h = Math.round((above - here) * 1000) / 1000;
    if (h >= 2.2 && h <= 8) f.heightM = h;
  }

  /* each floor onto the one it stands on or under, by the footprint she
     read off each, from the ground floor out (line-up.ts): an architect
     draws each floor wherever it fits on its sheet. A floor of more than
     one page keeps where it is. */
  const ground = levels.includes(0) ? 0 : levels[0];
  const shifted = new Map<number, { dx: number; dy: number }>();
  if (ground !== undefined) shifted.set(ground, { dx: 0, dy: 0 });
  for (const level of levels.filter((l) => l !== ground).sort((a, b) => Math.abs(a - ground!) - Math.abs(b - ground!))) {
    const toward = [...shifted.keys()].sort((a, b) => Math.abs(a - level) - Math.abs(b - level))[0]!;
    const base = shifted.get(toward)!;
    const mine = byLevel.get(level)!;
    const theirs = byLevel.get(toward)!;
    const s = mine.length === 1 ? lineUpShift(spacesOn(plan.reading, theirs[0]!.n), spacesOn(plan.reading, mine[0]!.n)) : null;
    shifted.set(level, mine.length === 1 ? { dx: base.dx + (s?.dx ?? 0), dy: base.dy + (s?.dy ?? 0) } : { dx: 0, dy: 0 });
  }
  for (const f of made) {
    const by = shifted.get(f.level);
    if (by && (by.dx || by.dy)) f.plans = f.plans.map((sh) => ({ ...sh, x: sh.x + by.dx, y: sh.y + by.dy }));
  }

  const sources: PlanImportSource[] = plan.sourceRef ? [{ ref: plan.sourceRef, kind: plan.sourceKind }] : [];
  const placed: Record<number, string> = {};
  const words: NonNullable<PlanImport["words"]> = {};
  const measured: NonNullable<PlanImport["measured"]> = {};
  for (const p of floors) {
    placed[p.n - 1] = p.ref!;
    if (p.words?.length) words[p.n - 1] = p.words;
    if (p.measured) measured[p.n - 1] = { mmPerPx: p.measured.mmPerPx, from: p.measured.from, sure: p.measured.sure };
  }
  const planImport: PlanImport = {
    sources,
    placed,
    chosen: floors.map((p) => p.n - 1),
    names: {},
    ...(Object.keys(words).length ? { words } : {}),
    ...(Object.keys(measured).length ? { measured } : {}),
    jobPlanId: plan.id,
  };

  /* EACH BUILDING'S FLOORS (studio/buildings.ts): its pages at its own
     levels, its ground floor set against the house's by the floor levels
     each prints, where both print one */
  const buildings: Building[] = [];
  const houseGround = ffl.get(0) ?? null;
  for (const name of [...new Set(floors.flatMap((p) => (p.building ? [p.building] : [])))]) {
    const id = newId("bld");
    const pages = floors.filter((p) => p.building === name);
    for (const p of pages) {
      const level = p.level ?? 0;
      const [sheet] = placeSheets([], [{ label: p.name || name, ref: p.ref!, pageNumber: sheetPageNo(plan, p), width: p.width, height: p.height, ...(p.trim ? { crop: { ...p.trim } } : {}) }]);
      const scale = pageScale(p, spacesOn(plan.reading, p.n), plan.pages);
      const fid = newId("flr");
      sheetOf.set(p.n, { floorId: fid, sheetId: sheet.id });
      made.push({ id: fid, name: p.name || name, level, buildingId: id, scaleMmPerUnit: ownSure(p) ?? (scale?.of != null ? scale.mmPerPx : null), northDeg: null, northPos: null, plans: [sheet] });
    }
    const ground = pages.find((p) => (p.level ?? 0) === 0) ?? pages[0];
    const own = floorLevelOf(ground.words);
    const up = own != null && houseGround != null ? Math.round((own - houseGround) * 1000) : null;
    buildings.push({ id, name, floorMm: up && Math.abs(up) < 30000 ? up : null });
  }

  const reading = plan.reading ? readingOnto(plan.reading, (key) => sheetOf.get(Number(key.replace(/^p/, ""))) ?? null) : null;
  return { floors: made, planImport, reading, ...(buildings.length ? { buildings } : {}) };
}

/** Her read of a plan onto a design's floors and sheets: `at` is the floor and
    sheet of each page key ("p3"); what's on a page the design hasn't is left
    behind. A roof or site she couldn't read stays unread (undefined), so it's
    read again. Pure. */
export function readingOnto(r: PlanReading, at: (key: string) => { floorId: string; sheetId: string } | null): PlanReading {
  const moved: Record<string, SheetReading[]> = {};
  for (const [key, sheets] of Object.entries(r.floors)) {
    const to = at(key);
    if (!to) continue;
    moved[to.floorId] = [...(moved[to.floorId] ?? []), ...sheets.map((s) => ({ ...s, sheetId: to.sheetId }))];
  }
  const roof = r.roof
    ? {
        ...r.roof,
        levels: r.roof.levels.flatMap((l) => (at(l.floorId) ? [{ ...l, floorId: at(l.floorId)!.floorId }] : [])),
        parts: r.roof.parts.flatMap((p) => (at(p.floorId) ? [{ ...p, floorId: at(p.floorId)!.floorId, sheetId: at(p.floorId)!.sheetId }] : [])),
        ...(r.roof.faces ? { faces: r.roof.faces.flatMap((f) => (at(f.floorId) ? [{ ...f, floorId: at(f.floorId)!.floorId, sheetId: at(f.floorId)!.sheetId }] : [])) } : {}),
        raked: r.roof.raked.flatMap((k) => (at(k.floorId) ? [{ ...k, floorId: at(k.floorId)!.floorId }] : [])),
        ...(r.roof.printed ? { printed: { ...r.roof.printed, floors: r.roof.printed.floors.flatMap((f) => (at(f.floorId) ? [{ ...f, floorId: at(f.floorId)!.floorId }] : [])) } } : {}),
        /* the subfloor onto the floor it is under; one only named stays, said in the floor menu */
        subfloor: r.roof.subfloor && at(r.roof.subfloor.floorId) ? { ...r.roof.subfloor, floorId: at(r.roof.subfloor.floorId)!.floorId, sheetId: at(r.roof.subfloor.floorId)!.sheetId } : r.roof.subfloor?.shown === "mentioned" ? r.roof.subfloor : undefined,
      }
    : r.roof;
  const site = r.site && at(r.site.floorId) ? { ...r.site, floorId: at(r.site.floorId)!.floorId, sheetId: at(r.site.floorId)!.sheetId } : r.site === null ? null : undefined;
  return {
    at: r.at,
    model: r.model,
    floors: moved,
    failed: r.failed.flatMap((f) => (at(f.floorId) ? [{ ...f, floorId: at(f.floorId)!.floorId, sheetId: at(f.floorId)!.sheetId }] : [])),
    ...(roof !== undefined ? { roof } : {}),
    ...(site !== undefined ? { site } : {}),
  };
}

/** Several of the job's plans into one design: the first plan's floors at
    their levels, the next plan's above them where a level is taken, and the
    readings as one. The import record is the first plan's, since Edit plans
    reopens one set; the roof and the site are the first plan's too. */
export function designFromPlans(plans: readonly JobPlan[]): DesignFromPlan {
  const [first, ...rest] = plans;
  if (!first) return { floors: [], planImport: { sources: [], placed: {}, chosen: [], names: {} }, reading: null };
  const made = designFromPlan(first);
  const floors = [...made.floors];
  const buildings = [...(made.buildings ?? [])];
  const used = new Set(floors.filter((f) => !f.buildingId).map((f) => f.level));
  let reading = made.reading;
  for (const plan of rest) {
    const more = designFromPlan(plan);
    buildings.push(...(more.buildings ?? []));
    for (const f of more.floors) {
      /* a building's floors are its own, at its levels */
      if (f.buildingId) {
        floors.push(f);
        continue;
      }
      let level = f.level;
      while (used.has(level)) level += 1;
      used.add(level);
      floors.push(level === f.level ? f : { ...f, level });
    }
    if (more.reading) {
      reading = reading
        ? { ...reading, floors: { ...reading.floors, ...more.reading.floors }, failed: [...reading.failed, ...more.reading.failed] }
        : more.reading;
    }
  }
  floors.sort((a, b) => a.level - b.level);
  return { floors, planImport: made.planImport, reading, ...(buildings.length ? { buildings } : {}) };
}

/** The plans a design can start from: read, or read with something to check. */
export const startablePlans = (plans: readonly JobPlanRead[]): JobPlanRead[] => plans.filter((p) => (p.state === "read" || p.state === "check") && floorPagesOf(p).length > 0);

/** The job's file a plan points to, among the job's media: ours by its
    documents row, ServiceM8's by its attachment. */
export const planPointsAt = (plan: { documentId: string | null; attachmentId: string | null }, item: { remoteId: string; documentId?: string }): boolean =>
  (!!plan.documentId && item.documentId === plan.documentId) || (!!plan.attachmentId && item.remoteId === plan.attachmentId);
