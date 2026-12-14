/* TIFF'S READING OF THE PLANS (v2, 20 October). What she read off each
   floor's plan, kept on the design once so the Studio, quoting and her box
   on any screen use it rather than read the set again (one engine: the
   reader is reading-server.ts, the registry's `design_reading` hands it out).

   Everything she read is a SUGGESTION. Rooms come in for you to tick,
   adjust and name; nothing here becomes a room, a load or a unit on its own
   (Isaac, 19 October). What the plan says that she didn't account for is
   said, not hidden: the checks below flag it.

   Points are in the sheet's own pixels (a sheet's world units are its
   raster's pixels), so a reading stays true when the sheet is moved or the
   floor is calibrated. Pure: no I/O. The bench that scores these reads is
   in the session scratchpad of 19 October (bench/), Opus 5.5 throughout. */

export type ReadPoint = { x: number; y: number };

export type SpaceKind = "room" | "wet" | "cupboard" | "circulation" | "stair" | "void" | "notch" | "outdoor" | "garage" | "other";

/** A space she found: a room, a cupboard, a stair, a void. */
export type ReadSpace = {
  name: string;
  /** false when the plan writes no name and she gave her best label */
  named: boolean;
  kind: SpaceKind;
  outline: ReadPoint[];
  /** its size as written on the plan, exactly ("4.1m x 2.7m"), or "" */
  written: string;
  existing: boolean;
  /** a void or notch: what it opens to ("below", "sky", "lower roof", "roof space") */
  openTo: string;
  /** a stair's numbering, "risers 19, treads 18, bottom Hall, top Landing" */
  stair: string;
  /** what somebody set on the zone drawn from it in a design, kept on the job's plan (building-kept.ts) */
  set?: SpaceSet;
};

/* WHAT A DESIGN SET ON A ROOM, THE BUILDING'S NOW (join 2, "the building":
   Isaac, 27 November 2026, "Go head" to https://claude.ai/artifact/6xDKm8xV6f2PGZJKVo6M46,
   board 5). A zone's name, height, what's above it, glazing and insulation,
   set by hand in a design, kept on the job's plan on the room it was read
   off: every other design of the job, a design made from the plans and the
   quote start with it. Only what was set is here. */
export type SpaceValues = {
  name?: string;
  /** its ceiling, floor to ceiling, mm */
  ceilingMm?: number;
  /** a floor over it, not a roof */
  roomAbove?: boolean;
  glazing?: "low" | "moderate" | "high";
  condition?: "well_insulated" | "standard" | "poor";
};
export type SpaceSet = SpaceValues & {
  /** who set it, their first name */
  by: string | null;
  /** the design it was set in, by id */
  design: string;
  at: string;
};

/** A gap in a wall the drawing file draws: a door's or a window's place. */
export type WallGap = { a: ReadPoint; b: ReadPoint; t: number };

/** A room the drawing file names and the closed spaces with no name it opens
    onto wider than a doorway, which may be one room with it (vector/enclose.ts
    `joins`): their places among the file's spaces, their outline taken
    together, and the places among its gaps of the gaps between them. */
export type SpaceJoin = { into: number; from: number[]; outline: ReadPoint[]; gaps: number[] };

export type ReadOpening = {
  kind: "door" | "window" | "skylight";
  tag: string;
  a: ReadPoint;
  b: ReadPoint;
  widthMm: number;
  room: string;
  external: boolean;
  /** N, NE, E... for an external opening, else "" */
  facing: string;
  /** from the set's door and window schedule, by its mark (schedule.ts): its height, and its sill above the floor */
  heightMm?: number;
  sillMm?: number;
  /** its ends are the jambs of the gap its wall leaves for it in the drawing file (merge.ts onGaps) */
  inGap?: boolean;
};

/** Built-ins, bulkheads, fans and what's written about the air conditioning. */
export type ReadMark = {
  item: "joinery" | "bulkhead" | "fan" | "ac_note" | "roof_space";
  text: string;
  room: string;
  outline: ReadPoint[];
};

/** Loose furniture: drawn faintly, never a room, never in a load. */
export type ReadFurniture = { kind: string; room: string; outline: ReadPoint[] };

export const CHECKLIST = ["rooms", "stairs", "voids_notches", "doors", "windows", "skylights", "joinery", "bulkheads", "fans", "ac_notes", "roof_space"] as const;
export type ChecklistItem = (typeof CHECKLIST)[number];

/** Every item she was asked for: found, or looked for and not there, and where she looked. */
export type ReadCheck = { item: ChecklistItem; found: boolean; count: number; note: string };

/** Something on the plan the reading doesn't account for. */
export type ReadFlag = { kind: "label_no_room" | "label_inside"; text: string; at: ReadPoint; room?: string };

/** A word written on the plan, where it sits (from the PDF's own text). */
export type PlanWord = { text: string; at: ReadPoint };

export type SheetReading = {
  sheetId: string;
  spaces: ReadSpace[];
  openings: ReadOpening[];
  marks: ReadMark[];
  furniture: ReadFurniture[];
  checklist: ReadCheck[];
  flags: ReadFlag[];
  /** which way plan-up faces, if the plan says, else "" */
  planUp: string;
  /** set when the spaces were measured off the drawing's own walls and named
      between them (measured-server.ts), not traced off its picture: the wall
      lines they stand on, and what a person should still look at */
  walled?: {
    grid: { x: number[]; y: number[] };
    rounds: number;
    look: ReadLook[];
    /** the walls as the drawing file draws them (lib/studio/vector): each a filled shape, its outlines even-odd, in the sheet's pixels. The 3D stands these up. */
    walls?: ReadPoint[][][];
    /** the gaps in those walls a door or a window leaves: each jamb's middle and the wall's thickness there */
    gaps?: WallGap[];
  };
};

/** Something about a reading a person should look at: a room that sits on no
    wall, two that overlap, a name written somewhere else, a room only one of
    two readers found. Said in words, never silently guessed past. */
export type ReadLook = { kind: "corner" | "overlap" | "label" | "small" | "off_wall" | "shape" | "readers"; room: string; said: string };

/* THE ROOF AND THE HEIGHTS (Isaac, 20 October 2026: "Roof and framing
   should always be done"). Read off the whole drawing set, the elevations,
   sections and roof plan with each floor's plan beside them: how high each
   floor's ceiling is, the roof as rectangular parts set out on the plan of
   the floor whose walls carry them, and the rooms whose ceilings rake. A
   roof part's outline is its footprint at the wall line, in that floor's
   sheet pixels; the eaves overhang it. */
export type RoofForm = "gable" | "hip" | "skillion" | "flat";

export type ReadRoofPart = {
  floorId: string;
  sheetId: string;
  form: RoofForm;
  outline: ReadPoint[];
  /** which way the ridge runs on the plan: along x ("across") or along y ("down"); a skillion's slope runs across it */
  ridge: "across" | "down";
  /** a skillion's low side on the plan */
  fallsTo: "left" | "right" | "up" | "down" | "";
  pitchDeg: number;
  /** the top of the walls it sits on, above that floor's floor level, mm */
  eaveMm: number;
  overhangMm: number;
  existing: boolean;
  source: string;
};

/** A face of the roof as the roof plan draws it (lib/studio/vector/roof.ts):
    its outline, pitch and fall off the drawing's own lines, on the sheet of
    the floor whose walls carry it. */
export type ReadRoofFace = {
  floorId: string;
  sheetId: string;
  /** its outline at the eave line, in that sheet's pixels */
  outline: ReadPoint[];
  pitchDeg: number;
  /** which way it falls on the sheet, a unit vector downhill */
  fall: ReadPoint;
  /** the top of the walls under its eave, above that floor's level, mm: the read's of the roof part it sits in, else that floor's ceiling */
  eaveMm: number;
  /** how far its eave line stands out past the wall under it, mm, measured off the file's walls; 0 where none was met */
  overhangMm: number;
  existing: boolean;
  /** the roof plan's page in the set */
  page: number;
};

export type ReadLevel = { floorId: string; ceilingMm: number; floorZoneMm: number; source: string };

export type ReadRake = { floorId: string; room: string; lowMm: number; highMm: number };

export type RoofReading = {
  levels: ReadLevel[];
  parts: ReadRoofPart[];
  raked: ReadRake[];
  material: string;
  /** what the set says about the roof space, for the installer */
  roofSpace: string;
  /** the roof's faces off the roof plan's own lines, where it draws them so they read (none before 23 November 2026); the 3D builds the roof from these instead of `parts` */
  faces?: ReadRoofFace[];
  /** the roof plan's printed pitches that weren't built as faces: their lines didn't close, their arrow wasn't plain, or they didn't meet their neighbours at one height */
  facesLeft?: number;
  /** the subfloor, where the set draws or names one; absent when it doesn't (or was read before 15 November 2026) */
  subfloor?: ReadSubfloor;
  /** the levels the set prints, read off its words (lib/studio/printed-levels.ts), metres; absent when none are (or it was read before 24 November 2026) */
  printed?: { floors: { floorId: string; ffl?: number; fcl?: number }[]; ridges: number[] };
};

/* THE ROOF READ IN SLICES (Isaac, 24 November 2026: "Should it be done in
   slices?"): its shape off the roof plans and its heights off the sections
   and elevations, each a question of its own, and the levels the set prints
   off its words; joined by joinRoof. */
export type RoofShape = { parts: ReadRoofPart[]; material: string };
export type RoofHeights = { levels: ReadLevel[]; raked: ReadRake[]; roofSpace: string; subfloor?: ReadSubfloor; pitches: number[] };

/* THE SUBFLOOR OFF THE SET (Isaac, 15 November 2026: "Should plans build a
   subfloor area if mentioned on plan with help from user?"; the mock
   https://claude.ai/artifact/B2Cr5YiUkZG7eSrsLd8Uum). Drawn: a plan or a
   section shows it as a space, and she sets it out on the plan of the floor
   it is under. Mentioned: only a note names it, so no shape is guessed. */
export type ReadSubfloor = {
  shown: "drawn" | "mentioned";
  /** the floor it is under, and that floor's sheet its outline is in */
  floorId: string;
  sheetId: string;
  /** under the rooms it runs under, in that sheet's pixels; empty when only mentioned */
  outline: ReadPoint[];
  /** the rooms it runs under, in words ("the kitchen, laundry and sitting rooms") */
  rooms: string;
  /** the ground to the floor's underside, mm; 0 = not known */
  heightMm: number;
  /** where the height came from ("measured off section 1 on A401") */
  heightFrom: string;
  /** the drawing it is shown or named on ("A401") */
  sheet: string;
  /** what the set says of it, as written */
  words: string;
  /** a height typed in a design, kept on the job's plan */
  set?: { heightMm: number; by: string | null; design: string; at: string };
};

/* THE SITE ROUND THE HOUSE (Isaac, 8 November 2026: "Paths, walkways,
   streets and driveways too if possible. Also show neighbours property as a
   ghost if semi detached etc"): what the site plan draws, set out on the
   ground floor's plan, in that sheet's pixels like everything else read. */
export type SiteSurfaceKind = "driveway" | "path" | "paving" | "deck" | "lawn" | "garden" | "pool";
export type ReadSurface = { kind: SiteSurfaceKind; outline: ReadPoint[]; finish: string };
/** a neighbour's building, drawn as a ghost: attached when it shares a wall (semi-detached, a terrace) */
export type ReadNeighbour = { outline: ReadPoint[]; storeys: number; attached: boolean; note: string };
export type SiteReading = {
  /** which floor's plan the points sit on: the ground floor's first sheet */
  floorId: string;
  sheetId: string;
  boundary: ReadPoint[];
  surfaces: ReadSurface[];
  /** the street: its kerb nearest the house, two points, its name and width */
  street: { name: string; kerb: ReadPoint[]; widthMm: number } | null;
  neighbours: ReadNeighbour[];
  fences: { line: ReadPoint[]; heightMm: number }[];
};

export type PlanReading = {
  /** when it was read */
  at: string;
  model: string;
  /** floor id → what she read off each of its sheets */
  floors: Record<string, SheetReading[]>;
  /** the roof and heights off the whole set; absent until read (a design read before 20 October has none) */
  roof?: RoofReading | null;
  /** the site round the house off the set's site plan; absent until read (none before 8 November 2026) */
  site?: SiteReading | null;
  /** a roof read part-way: the slices back by a run's time, kept for the run handed on, which reads only the rest; null for one that failed. Gone once the roof is joined. */
  roofSlices?: { shape?: RoofShape | null; heights?: RoofHeights | null };
  /** a sheet she couldn't read, and why, said rather than dropped */
  failed: { floorId: string; sheetId: string; reason: string }[];
  /** read part-way and saved, the rest left to a run of its own (plans-server.ts): floors that weren't back in time, or a roof and a site that ran long; gone once the plan is read */
  partial?: boolean;
  /** how many of a part-way read's runs ran out of time before its floors were all read: two, and the plan is failed */
  late?: number;
  /** what the read left out and why ("The site couldn't be read: …"): said on the plan's row, which asks to be checked while there is any */
  missed?: string[];
  /** the door and window schedule read off the set: its pages, how many marks it sized, how many openings on the plans it gave a size */
  schedule?: { pages: number[]; marks: number; matched: number };
};

/* ── the checks ─────────────────────────────────────────────────────────── */

export function inside(p: ReadPoint, poly: ReadPoint[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

export function area(poly: ReadPoint[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

/* The words a plan names a space with. A label is one of these, alone or
   with a number ("Bed 4", "WC", "W.I.R."), not a note that mentions one. */
const ROOM_WORD =
  /^(bed(room)?|master|robe|wir|w\.?i\.?r\.?|ensuite|en-?suite|ens|bath(room)?|wc|w\.?c\.?|powder|pdr|toilet|linen|lin|broom|pantry|butlers?|laundry|ldry|store|storage|study|office|lounge|living|dining|kitchen|family|rumpus|media|theatre|games|gym|garage|hall|entry|foyer|landing|stair|mud|fridge|cellar|retreat|nursery|guest|sitting|meals)(\s*\d+)?$/i;

export const isRoomWord = (text: string) => ROOM_WORD.test(text.trim().replace(/\s+/g, " "));

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The plan's own room labels that her spaces don't account for: a label in
 * no space ("WC is written here but no room was drawn round it"), or inside
 * a space of another name ("WC is inside Bathroom"). That is how a powder
 * room drawn inside a bathroom's outline is caught, whether or not she saw it.
 */
export function labelFlags(spaces: ReadSpace[], words: PlanWord[]): ReadFlag[] {
  const flags: ReadFlag[] = [];
  const seen = new Set<string>();
  for (const w of words) {
    if (!isRoomWord(w.text)) continue;
    const key = `${norm(w.text)}@${Math.round(w.at.x / 50)},${Math.round(w.at.y / 50)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const holders = spaces.filter((s) => s.outline.length >= 3 && inside(w.at, s.outline));
    if (holders.length === 0) {
      flags.push({ kind: "label_no_room", text: w.text.trim(), at: w.at });
      continue;
    }
    /* the smallest space round it is the one it names */
    const holder = holders.reduce((a, b) => (area(b.outline) < area(a.outline) ? b : a));
    const word = norm(w.text).replace(/\d+$/, "");
    if (word && !norm(holder.name).includes(word) && !SAME[word]?.some((alt) => norm(holder.name).includes(alt))) {
      flags.push({ kind: "label_inside", text: w.text.trim(), at: w.at, room: holder.name });
    }
  }
  return flags;
}

/* the same space under another word */
const SAME: Record<string, string[]> = {
  wir: ["robe", "walkin"],
  robe: ["wir"],
  ens: ["ensuite"],
  ensuite: ["ens", "bath"],
  pdr: ["powder", "wc"],
  powder: ["pdr", "wc"],
  wc: ["powder", "toilet"],
  lin: ["linen"],
  ldry: ["laundry"],
  master: ["bed"],
  bed: ["master", "bedroom"],
  bedroom: ["bed"],
  living: ["lounge", "family"],
  lounge: ["living"],
  kitchen: ["living", "dining", "meals"],
  dining: ["living", "kitchen", "meals"],
  hall: ["entry", "landing"],
  entry: ["hall", "foyer"],
  foyer: ["entry", "hall"],
  landing: ["hall", "stair"],
};

/** A size as written on a plan, in metres, longer side first: "4.1m x 2.7m", "4100 x 4500", "4.1 x 2.7". */
export function parseWritten(text: string): [number, number] | null {
  const m = text.replace(/,/g, ".").match(/(\d+(?:\.\d+)?)\s*(mm|m)?\s*[x×]\s*(\d+(?:\.\d+)?)\s*(mm|m)?/i);
  if (!m) return null;
  const toM = (v: number, unit?: string) => (unit?.toLowerCase() === "mm" || (!unit && v > 100) ? v / 1000 : v);
  const a = toM(Number(m[1]), m[2] ?? m[4]);
  const b = toM(Number(m[3]), m[4] ?? m[2]);
  if (!(a > 0.3 && b > 0.3 && a < 60 && b < 60)) return null;
  return a >= b ? [a, b] : [b, a];
}

const boxOf = (outline: readonly ReadPoint[]) => {
  const xs = outline.map((p) => p.x);
  const ys = outline.map((p) => p.y);
  return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
};

/** The scale the rooms' own written sizes give: each room's written sides
    over its outline's box, the middle of them. Two rooms at least, so one
    table's size written in a room can't set the scale. */
export function scaleFromWritten(spaces: readonly ReadSpace[]): { mmPerPx: number; rooms: number } | null {
  const each: number[] = [];
  for (const s of spaces) {
    const w = parseWritten(s.written);
    if (!w || s.outline.length < 3) continue;
    const b = boxOf(s.outline);
    const [long, short] = b.w >= b.h ? [b.w, b.h] : [b.h, b.w];
    if (short <= 0) continue;
    const byLong = (w[0] * 1000) / long;
    const byShort = (w[1] * 1000) / short;
    /* the written size is the room's only when both sides give the same scale */
    if (Math.abs(byLong - byShort) > Math.min(byLong, byShort) * 0.2) continue;
    each.push((byLong + byShort) / 2);
  }
  if (each.length < 2) return null;
  each.sort((a, b) => a - b);
  return { mmPerPx: each[Math.floor((each.length - 1) / 2)], rooms: each.length };
}

/**
 * Does a size written in a room agree with the room as drawn? A written
 * size counts only when it does: "2.4 x 0.9m" in a 43 m² living room is the
 * dining table, not the room. True when both sides are within 20% of the
 * outline's box, false when they aren't, null when there's nothing to judge
 * (no size written, or no scale yet).
 */
export function writtenAgrees(written: string, outline: ReadPoint[], mmPerPx: number | null): boolean | null {
  const w = parseWritten(written);
  if (!w || !mmPerPx || outline.length < 3) return null;
  const xs = outline.map((p) => p.x);
  const ys = outline.map((p) => p.y);
  const sides = [(Math.max(...xs) - Math.min(...xs)) * mmPerPx, (Math.max(...ys) - Math.min(...ys)) * mmPerPx]
    .map((v) => v / 1000)
    .sort((a, b) => b - a);
  return Math.abs(sides[0] - w[0]) <= w[0] * 0.2 && Math.abs(sides[1] - w[1]) <= w[1] * 0.2;
}

/* THE SCALE OFF A PRINTED DIMENSION (Isaac, 11 November 2026: "surely
   there's a better way", on Tiff marking each room's corners by eye in a
   quote's chat). A photographed plan or a sketch prints no "1:100 @ A3",
   but it prints lengths along its dimension lines. Those are read once with
   the plan (reading-server readDimensions): each figure and its line's two
   ends, in the sheet's pixels. The millimetres a pixel is each one's
   length over its span, and the scale is the middle of them. Two that
   agree make it sure; one alone is said to be one alone. */
export type ReadDimension = { mm: number; a: ReadPoint; b: ReadPoint; what: string };
/** `at`: the longest printed length it rests on and where its line runs,
    so a person checking the scale sees the figure she used. */
export type MeasuredScale = { mmPerPx: number; from: string; sure: boolean; at?: { a: ReadPoint; b: ReadPoint; mm: number } };

/** how far two dimensions' scales may sit apart and still agree; a page's
    own measure is taken for its set's scale within it too (plans.ts, plan-set.ts) */
export const SCALE_AGREES = 0.08;

export function scaleFromDimensions(dims: readonly ReadDimension[], sheet: { width: number; height: number }): MeasuredScale | null {
  /* a short span makes every room's error large: a twentieth of the sheet at least */
  const least = Math.max(sheet.width, sheet.height) * 0.05;
  const each = dims
    .map((d) => ({ d, span: Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) }))
    .filter((e) => e.d.mm >= 300 && e.d.mm <= 200_000 && e.span >= least)
    .map((e) => ({ ...e, mmPerPx: e.d.mm / e.span }))
    .sort((p, q) => p.mmPerPx - q.mmPerPx);
  if (each.length === 0) return null;
  /* the middle one, and those that agree with it; of two that don't agree, the longer span */
  const mid = each.length === 2 && Math.abs(each[0].mmPerPx - each[1].mmPerPx) > each[0].mmPerPx * SCALE_AGREES ? [...each].sort((p, q) => q.span - p.span)[0] : each[Math.floor((each.length - 1) / 2)];
  const agree = each.filter((e) => Math.abs(e.mmPerPx - mid.mmPerPx) <= mid.mmPerPx * SCALE_AGREES);
  const mmPerPx = agree.reduce((sum, e) => sum + e.mmPerPx * e.span, 0) / agree.reduce((sum, e) => sum + e.span, 0);
  const figures = [...agree].sort((p, q) => q.span - p.span).slice(0, 3).map((e) => String(Math.round(e.d.mm)));
  const list = figures.length === 1 ? figures[0] : `${figures.slice(0, -1).join(", ")} and ${figures[figures.length - 1]}`;
  const longest = [...agree].sort((p, q) => q.span - p.span)[0].d;
  return { mmPerPx, from: `the ${list} mm printed on it`, sure: agree.length >= 2, at: { a: { ...longest.a }, b: { ...longest.b }, mm: longest.mm } };
}

/** The rooms she suggests: what an air conditioner might serve, not cupboards, stairs, voids or outside. */
export const suggestedRooms = (r: SheetReading) => r.spaces.filter((s) => s.kind === "room" || s.kind === "wet" || s.kind === "garage");

/** "No stairs found: looked along the hall and both ends" — what she didn't find, said. */
export const notFound = (r: SheetReading) => r.checklist.filter((c) => !c.found);

/** The reading with its checks done against the plan's own words: each
    sheet's words (kept from the PDF at upload, planImport.words) inside its
    crop, against the spaces she drew on it. */
export function withChecks(reading: PlanReading, doc: { floors: { id: string; plans: { id: string; imageRef: string; crop?: { x: number; y: number; w: number; h: number } }[] }[]; planImport: { placed: Record<number, string>; words?: Record<number, PlanWord[]> } | null }): PlanReading {
  const pageOf = new Map<string, number>();
  for (const [i, ref] of Object.entries(doc.planImport?.placed ?? {})) pageOf.set(ref, Number(i));
  const floors: PlanReading["floors"] = {};
  for (const [floorId, sheets] of Object.entries(reading.floors)) {
    const floor = doc.floors.find((f) => f.id === floorId);
    floors[floorId] = sheets.map((r) => {
      const sheet = floor?.plans.find((p) => p.id === r.sheetId);
      const page = sheet ? pageOf.get(sheet.imageRef) : undefined;
      const words = page === undefined ? [] : (doc.planImport?.words?.[page] ?? []);
      const c = sheet?.crop;
      const mine = c ? words.filter((w) => w.at.x >= c.x && w.at.x <= c.x + c.w && w.at.y >= c.y && w.at.y <= c.y + c.h) : words;
      return { ...r, flags: labelFlags(r.spaces, mine) };
    });
  }
  return { ...reading, floors };
}

/* ── what Tiff is handed (the registry's studio_design) ── */

type FloorLike = { id: string; name: string; level: number; heightM?: number; scaleMmPerUnit: number | null };

/**
 * The reading as Tiff reads it back: per floor, the spaces with their areas
 * once the floor has a scale, the openings, the stairs and voids, the A/C
 * notes, what she looked for and didn't find, and what the plan says that
 * the reading doesn't account for. A size written in a room is given only
 * when it agrees with the room as drawn.
 */
export function readingSummary(floors: FloorLike[], reading: PlanReading | null | undefined) {
  if (!reading) return { read: false as const, said: "Tiff hasn't read this design's plans." };
  return {
    read: true as const,
    read_at: reading.at.slice(0, 10),
    floors: [...floors]
      .sort((a, b) => a.level - b.level)
      .map((f) => {
        const sheets = reading.floors[f.id] ?? [];
        const mm = f.scaleMmPerUnit;
        const m2 = (o: ReadPoint[]) => (mm ? Math.round((area(o) * mm * mm) / 1e5) / 10 : null);
        const spaces = sheets.flatMap((r) => r.spaces);
        const openings = sheets.flatMap((r) => r.openings);
        const marks = sheets.flatMap((r) => r.marks);
        return {
          floor: f.name,
          level: f.level,
          scale_set: mm != null,
          storey_height_m: f.heightM ?? null,
          rooms: spaces
            .filter((s) => !["stair", "void", "notch"].includes(s.kind))
            .map((s) => ({
              name: s.name,
              kind: s.kind,
              area_m2: m2(s.outline),
              ...(s.written && writtenAgrees(s.written, s.outline, mm) === true ? { size_written: s.written } : {}),
              ...(s.existing ? { existing_to_remain: true } : {}),
            })),
          stairs: spaces.filter((s) => s.kind === "stair").map((s) => s.stair || s.name),
          voids: spaces.filter((s) => s.kind === "void" || s.kind === "notch").map((s) => `${s.name}${s.openTo ? `, open to ${s.openTo}` : ""}`),
          windows: openings.filter((o) => o.kind === "window").map((o) => ({ tag: o.tag, room: o.room, facing: o.facing, width_mm: o.widthMm })),
          doors: openings.filter((o) => o.kind === "door").length,
          skylights: openings.filter((o) => o.kind === "skylight").map((o) => o.room),
          ac_notes: marks.filter((m) => m.item === "ac_note" || m.item === "bulkhead" || m.item === "roof_space").map((m) => `${m.text}${m.room ? ` (${m.room})` : ""}`),
          joinery: marks.filter((m) => m.item === "joinery").length,
          fans: marks.filter((m) => m.item === "fan").map((m) => m.room),
          furniture: sheets.flatMap((r) => r.furniture).map((x) => `${x.kind}${x.room ? ` (${x.room})` : ""}`),
          looked_for_not_found: sheets.flatMap(notFound).map((c) => `${c.item}: ${c.note}`),
          the_plan_also_says: sheets.flatMap((r) => r.flags).map((fl) => (fl.kind === "label_inside" ? `"${fl.text}" is written inside ${fl.room}` : `"${fl.text}" is written where no room was read`)),
        };
      }),
    could_not_read: reading.failed.map((x) => x.reason),
  };
}

/* A SET TOO BIG TO SEND WHOLE (Isaac, 21 October 2026, 7 Ipsum Rd: a 25
   page tender set at 16 MB). Past the reader's ceiling it is sent from the
   first floor plan on, which is where the plans, sections and elevations
   sit in an architect's set; the cover, notes and demolition plan come
   before it, the joinery and wet areas after. */

/** The set's page to read from: the first floor plan chosen, when the set
    is the first file uploaded (page indices count across the files in
    upload order); else its first page. */
export function firstPlanPage(planImport: { sources: readonly { kind: string }[]; chosen: readonly number[] } | null | undefined): number {
  if (!planImport || planImport.sources[0]?.kind !== "pdf" || planImport.chosen.length === 0) return 0;
  return Math.max(0, Math.min(...planImport.chosen));
}

/** The pages to send: from `from`, at most `most` of them. */
export function pagesToSend(total: number, from: number, most: number): number[] {
  const start = Math.min(Math.max(0, from), Math.max(0, total - 1));
  return Array.from({ length: Math.max(0, Math.min(most, total - start)) }, (_, i) => start + i);
}

/* ── a robe named for its room ──────────────────────────────────────────── */

/* EACH ROBE NAMED FOR THE ROOM IT OPENS OFF (the 3570 walk, 10 December
   2026: four robes all read WIR, so the zone list and Combine couldn't tell
   them apart). A space the plan names only as a robe (WIR, W.I.R., Robe,
   Walk-in robe) takes the name of the bedroom its door opens into, else of
   the one bedroom it shares a wall with: "Bed 2 WIR". Where no door and no
   one bedroom says whose it is, it keeps its name. What she put in it (its
   doors, marks, furniture) goes with the new name. */

const BARE_ROBE = /^(w\.?\s?i\.?\s?r\.?|w\.?\s?i\.?\s?c\.?|robe|walk[- ]?in robe|walk[- ]?in wardrobe)$/i;
const SLEEPS = /\b(bed|beds|bedroom|master|guest|nursery|retreat|suite)\b/i;
const NOT_A_BEDROOM = /\b(ensuite|en suite|bath|bathroom|shower|wc|toilet|powder|wir|wic|robe|robes|wardrobe|hall|hallway|landing)\b/i;

const segDist = (p: ReadPoint, a: ReadPoint, b: ReadPoint): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = dx || dy ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};
const nearOutline = (p: ReadPoint, poly: ReadPoint[], tol: number): boolean =>
  inside(p, poly) || poly.some((q, i) => segDist(p, q, poly[(i + 1) % poly.length]) <= tol);
const meets = (a: ReadPoint[], b: ReadPoint[], tol: number): boolean =>
  a.some((p) => nearOutline(p, b, tol)) || b.some((p) => nearOutline(p, a, tol));

export function ownRobes(sheet: SheetReading): SheetReading {
  const beds = sheet.spaces.filter((sp) => SLEEPS.test(sp.name) && !NOT_A_BEDROOM.test(sp.name) && sp.outline.length >= 3);
  if (!beds.length) return sheet;
  const renamed = new Map<number, string>();
  sheet.spaces.forEach((sp, i) => {
    const bare = sp.name.trim();
    if (!BARE_ROBE.test(bare) || sp.outline.length < 3) return;
    const xs = sp.outline.map((p) => p.x);
    const ys = sp.outline.map((p) => p.y);
    /* a quarter of its narrow side: a wall's width on any robe, at any scale */
    const tol = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 4;
    const doors = sheet.openings.filter(
      (o) => o.kind === "door" && nearOutline({ x: (o.a.x + o.b.x) / 2, y: (o.a.y + o.b.y) / 2 }, sp.outline, tol)
    );
    const byDoor = beds.filter((b) =>
      doors.some((o) => nearOutline({ x: (o.a.x + o.b.x) / 2, y: (o.a.y + o.b.y) / 2 }, b.outline, tol))
    );
    const byWall = beds.filter((b) => meets(sp.outline, b.outline, tol));
    const owner = byDoor.length === 1 ? byDoor[0] : byDoor.length === 0 && byWall.length === 1 ? byWall[0] : null;
    if (owner) renamed.set(i, `${owner.name.trim()} ${bare}`);
  });
  if (!renamed.size) return sheet;
  /* its doors, marks and furniture: those in it or on its walls, by place,
     as every robe had the same name */
  const ownerAt = (bare: string, at: ReadPoint[]): string | null => {
    for (const [i, name] of renamed) {
      const sp = sheet.spaces[i];
      if (norm(sp.name) !== norm(bare)) continue;
      const xs = sp.outline.map((p) => p.x);
      const ys = sp.outline.map((p) => p.y);
      const tol = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 4;
      const mid = at.length ? { x: at.reduce((t, p) => t + p.x, 0) / at.length, y: at.reduce((t, p) => t + p.y, 0) / at.length } : null;
      if (mid && nearOutline(mid, sp.outline, tol)) return name;
    }
    return null;
  };
  return {
    ...sheet,
    spaces: sheet.spaces.map((sp, i) => (renamed.has(i) ? { ...sp, name: renamed.get(i)! } : sp)),
    openings: sheet.openings.map((o) => {
      const to = BARE_ROBE.test(o.room.trim()) ? ownerAt(o.room, [o.a, o.b]) : null;
      return to ? { ...o, room: to } : o;
    }),
    marks: sheet.marks.map((m) => {
      const to = BARE_ROBE.test(m.room.trim()) ? ownerAt(m.room, m.outline) : null;
      return to ? { ...m, room: to } : m;
    }),
    furniture: sheet.furniture.map((f) => {
      const to = BARE_ROBE.test(f.room.trim()) ? ownerAt(f.room, f.outline) : null;
      return to ? { ...f, room: to } : f;
    }),
  };
}
