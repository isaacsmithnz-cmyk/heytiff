"use client";

import { Fade } from "@/components/parts/fade";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { VrfSchematic } from "./vrf-schematic";
import { usePipeUnits } from "./pipe-units";
import { Icon } from "@/components/shell/icon";
import type { DesignDocument, DesignSystem } from "@/lib/studio/document";
import type { DataPack, FormFactor, IndoorUnit, OutdoorUnit } from "@/lib/studio/packs/schema";
import { indexNotation, indexPairText } from "@/lib/studio/packs/schema";
import { sizingCapacityKw, type SizingBasis } from "@/lib/studio/loads";
import { coverPct, coversLoad, shortKw } from "@/lib/studio/fit";
import { zonesShortWord } from "@/lib/studio/status";
import { roomLoadKw, type RoomObj } from "@/lib/studio/loads-room";
import { bandDiversity, bandZoningKey, needOf, systemCover, systemPairKw, unitDiversity } from "@/lib/studio/coverage";
import { multiCapableIdus, multiFormFactorSummary, poolOf } from "@/lib/studio/multi";
import { vrfOutdoorsListing, vrfRatio } from "@/lib/studio/vrf";
import { headSection, systemVrfTree, type SizedTree } from "@/lib/studio/vrf-tree";
import { headPipeMm } from "@/lib/studio/pipe-sizes";
import { formFactorSummary } from "@/lib/studio/select";
import { roomsServed } from "@/lib/studio/allocations";
import { outletsText, systemAir, unitAir, type RoomAir } from "@/lib/studio/airflow";
import { diversityFor, joinZone, setZoning, sizedWord, zoneCountOver, zoneKit, zoningOf, zonesOf, type UnitZoning, type ZoneControl } from "@/lib/studio/zoning";
import { DUCT_AIRWAY_FORMS } from "@/lib/studio/form-factors";
import { UnitBrowser, type UnitChoice } from "./unit-browser";
import { Tray } from "@/components/parts/tabs";
import { Row, RowList } from "@/components/parts/row";
import { StateWord, type Tone as StateTone } from "@/components/parts/state";
import { Field } from "@/components/parts/field";
import { Chooser } from "@/components/parts/chooser";
import { NO_PACK } from "@/lib/studio/packs/merge";
import { Tick } from "@/components/parts/tick";
import { canJoin, joinOnSystem, joinRefusal } from "@/lib/studio/room-edit";
import {
  addBandUnit,
  addHead,
  addSplitBeside,
  adoptLegacySystem,
  allocationsOf,
  chooseOutdoor,
  handBackToProposal,
  hasAllocations,
  moveAllocation,
  outdoorsListing,
  releaseSystem,
  removeAllocation,
  removeZone,
  roomsLabel,
  roomVerdict,
  setRoomsServed,
  swapAllocation,
  zonesToAdd,
  type Allocation,
  type RoomVerdict,
  proposedOutdoorModel,
} from "@/lib/studio/builder";
import {
  chooseBrand,
  claimZone,
  familyOf,
  KIND_WORD,
  renameSystem,
  retypeSystem,
  systemKind,
  systemZones,
  zoneIdsOf,
  type SystemFamily,
  type SystemKind,
} from "@/lib/studio/zones";
import {
  doneBlockers,
  brandName,
  combinationWord,
  connectionRatio,
  doneReason,
  systemFindings,
  type SystemFinding,
} from "@/lib/studio/verdict";

/* The system builder (docs/studio-zones-and-systems.md, "The builder"). One
   system at a time, its zones given: the rail says what the system is, the
   picker lists heads and outdoors, the summary reads the pack, and the
   schematic is the thing you build on — heads dragged onto zone cards, a
   whole-system unit onto the band, an outdoor onto its box.

   It edits a DRAFT of the design. Done applies it as one change (one undo
   step); Discard changes drops it; Delete system takes effect at once. Every
   rule it shows comes from builder.ts, zones.ts and verdict.ts — this file
   lays out and wires, it does not decide. */

type Side = "indoor" | "outdoor";
type Tone = "ok" | "bad" | "warn" | "quiet";
interface Word {
  text: string;
  tone: Tone;
}

/** what a dragged row carries: a head for a zone card or the band, an
    outdoor for the outdoor box */
type DragPayload = { iduModel: string } | { oduModel: string };
const DRAG_TYPE = "application/x-heytiff-builder-unit";

const FAMILY_WORD: Record<SystemFamily, string> = { split: "Split", multi: "Multi", ducted: "Ducted", vrf: "VRF" };
const FAMILIES: SystemFamily[] = ["split", "multi", "ducted", "vrf"];

const kwText = (kw: number | null | undefined): string => (kw == null ? "—" : `${kw.toFixed(1)} kW`);
const zoneName = (z: RoomObj): string => String(z.props.name ?? "Zone");
/* of the figures as shown, like every other cover percent (fit.ts) */
const pct = (cover: number, load: number): number => coverPct(cover, load) ?? 0;
const iduRowOf = (pack: DataPack, model: string): IndoorUnit | null =>
  pack.indoor_units.find((u) => u.model === model) ?? null;
const oduRowOf = (pack: DataPack, model: string): OutdoorUnit | null =>
  pack.outdoor_units.find((u) => u.model === model) ?? null;
const kwOf = (pack: DataPack, model: string, basis: SizingBasis): number | null => {
  const row = iduRowOf(pack, model);
  return row ? sizingCapacityKw(row, basis) : null;
};

/* ─────────────────────────── reading the system ─────────────────────────── */

interface HeadLine {
  alloc: Allocation;
  sys: DesignSystem;
  /** this system's head, so it can be selected and dropped beside */
  mine: boolean;
  kw: number | null;
}

interface ZoneView {
  zone: RoomObj;
  name: string;
  loadKw: number | null;
  /** another system has a head here too: its heads are drawn read-only */
  shared: boolean;
  lines: HeadLine[];
  word: Word;
  short: boolean;
  /** a head of this system here cannot join its outdoor */
  cant: boolean;
  /** the short zone's slot: another split beside, or another unit on the multi */
  slot: "split" | "multi" | null;
  /** the pipe size of the last head, for the right of the last line */
  pipe: string | null;
  verdict: RoomVerdict;
}

interface OutRow {
  odu: OutdoorUnit;
  /** null where the builder has no rule to check (a VRF outdoor) */
  valid: boolean | null;
  ratio: number | null;
  current: boolean;
  proposal: boolean;
}

interface SystemView {
  sys: DesignSystem;
  family: SystemFamily;
  kind: SystemKind;
  empty: boolean;
  heads: Allocation[];
  bandUnits: Allocation[];
  /** heads whose zone is not one of the system's zones */
  strays: Allocation[];
  odu: Allocation | null;
  oduRow: OutdoorUnit | null;
  oduByHand: boolean;
  findings: SystemFinding[];
  blocking: SystemFinding[];
  reason: string | null;
  combination: "Valid" | "Fails" | null;
  zones: ZoneView[];
  /** the rooms' own loads, added up */
  zonesLoadKw: number | null;
  /** what the system is sized against: the rooms' loads, at less where a
      zoned ducted unit carries them (zoning.ts diversityFor) */
  needKw: number | null;
  /** some of it is zoned, so needKw is under zonesLoadKw */
  zoned: boolean;
  loadText: string;
  coverKw: number | null;
  coveredText: string;
  anyShort: boolean;
  /** the system's cover is under its load, as shown: the one time "covered" is red */
  totalShort: boolean;
  proposalModel: string | null;
  outRows: OutRow[];
  outFacts: string;
  ratio: ReturnType<typeof connectionRatio>;
  connectedText: string | null;
  takesText: string | null;
  supplyText: string | null;
  pipeText: string | null;
  limitsText: string | null;
  /** a VRF's joints, headers and branch boxes, by part: "CMY-Y102LS-G2 ×2" */
  jointsText: string | null;
  /** a VRF's tree, sized (provisional until the plan draws one) */
  vrfTree: SizedTree | null;
  drawnText: string;
  refrigerantText: string | null;
  bandPipe: string | null;
}

/** the pipe a head is drawn with (pipe-sizes.ts headPipeMm): a VRF head's
    section of its tree, a split's pairing, a multi head's own connection */
function pipeSize(pack: DataPack, sys: DesignSystem, head: Allocation, oduModel: string | null, tree: SizedTree | null = null): string | null {
  const p = headPipeMm(pack, sys, head, oduModel, tree);
  return p ? `${p.liquidMm} / ${p.gasMm}` : null;
}

function zoneWord(args: {
  cant: boolean;
  oduModel: string;
  bandKw: number | null;
  bandNeedKw: number | null;
  loadKw: number | null;
  lines: number;
  verdict: RoomVerdict;
}): { word: Word; short: boolean } {
  const { cant, oduModel, bandKw, bandNeedKw, loadKw, lines, verdict } = args;
  /* short, judged and measured on the figures as shown (fit.ts) — so a zone
     can never read "0.0 kW short" */
  const shortBy = (need: number, cover: number): string => `${shortKw(need, cover).toFixed(1)} kW short`;
  if (cant) return { word: { text: `Can't join ${oduModel}`, tone: "bad" }, short: false };
  /* a unit on the band serves every zone: each zone reads the unit against
     what all of them together need (less than their load, zoned) */
  if (bandKw != null) {
    if (bandNeedKw == null || bandNeedKw <= 0) return { word: { text: kwText(bandKw), tone: "quiet" }, short: false };
    return coversLoad(bandKw, bandNeedKw)
      ? { word: { text: "Covered", tone: "ok" }, short: false }
      : { word: { text: shortBy(bandNeedKw, bandKw), tone: "bad" }, short: true };
  }
  /* nothing in it yet: what it is short by is what it needs, and it is not
     wrong yet, only not done — amber, where a short unit is red */
  if (lines === 0) {
    return loadKw != null
      ? { word: { text: shortBy(loadKw, 0), tone: "warn" }, short: false }
      : { word: { text: "", tone: "quiet" }, short: false };
  }
  switch (verdict.word) {
    case "Fits":
      return { word: { text: "Covered", tone: "ok" }, short: false };
    case "Undersized":
      return {
        word: { text: verdict.loadKw != null ? shortBy(verdict.loadKw, verdict.coverKw) : "Short", tone: "bad" },
        short: true,
      };
    case "Oversized":
      return {
        word: { text: verdict.loadKw ? `Oversized, ${pct(verdict.coverKw, verdict.loadKw)}%` : "Oversized", tone: "warn" },
        short: false,
      };
    case "Calibrate":
      return { word: { text: kwText(verdict.coverKw), tone: "quiet" }, short: false };
    default:
      return { word: { text: "", tone: "quiet" }, short: false };
  }
}

/** everything the rail, the picker, the summary and the schematic show
    about one system, read once per draft */
export function readSystem(draft: DesignDocument, pack: DataPack, basis: SizingBasis, sys: DesignSystem): SystemView {
  const allocs = hasAllocations(sys) ? allocationsOf(sys) : [];
  const heads = allocs.filter((a) => a.role === "idu" && a.model);
  const bandUnits = heads.filter((a) => a.serves === "system");
  const zoneHeads = heads.filter((a) => a.serves !== "system");
  const zoneList = systemZones(draft, sys.id);
  const zoneIds = new Set(zoneList.map((z) => z.id));
  const strays = zoneHeads.filter((a) => !a.roomId || !zoneIds.has(a.roomId));
  const odu = allocs.find((a) => a.role === "odu" && a.model) ?? null;
  const oduRow = odu ? oduRowOf(pack, odu.model) : null;
  const oduByHand = sys.settings.oduChosen === true && odu != null;
  const family = familyOf(sys);
  const kind = systemKind(draft, sys);
  const empty = kind === "empty";
  const findings = systemFindings(draft, pack, sys);
  const blocking = doneBlockers(findings);
  const combination = combinationWord(draft, pack, sys);

  /* the heads a red finding names, when it can: an outdoor that takes one
     head holds every head after the first, a pair the book does not list is
     the head's own, a unit of another brand is that unit */
  const cant = new Set<string>();
  for (const f of blocking) {
    if (f.code === "outdoor-takes-one") for (const a of heads.slice(1)) cant.add(a.id);
    if (f.code === "pair-not-listed" && heads[0]) cant.add(heads[0].id);
    if (f.code === "brand-mismatch") {
      for (const a of heads) {
        const row = iduRowOf(pack, a.model);
        if (row && row.brand !== sys.brand) cant.add(a.id);
      }
    }
  }

  const cover = systemCover(draft, pack, sys, basis);
  /* coverage.ts reads a head by its zone, and a unit on the band has none:
     the whole-system unit is read here from its pairing instead, against the
     load of every zone together */
  const bandKw = bandUnits.length
    ? (systemPairKw(draft, pack, sys.id, basis) ??
      bandUnits.reduce((n, a) => n + (kwOf(pack, a.model, basis) ?? 0), 0))
    : null;

  const zoneLoads = zoneList.map((z) => roomLoadKw(draft, z));
  const zonesLoadKw = zoneLoads.some((l) => l != null)
    ? zoneLoads.reduce<number>((n, l) => n + (l ?? 0), 0)
    : null;
  /* ZONED, SIZED SMALLER (zoning.ts): a ducted system's zoning counts from
     the moment it is set, before its unit is chosen, so the list is sized
     zoned; a head on a multi or VRF counts once it is a zoned ducted head */
  const verdicts = zoneList.map((zone) => roomVerdict(draft, pack, basis, zone));
  const onBand = bandUnits.length > 0 || family === "ducted";
  const bandAt = onBand ? bandDiversity(sys) : 1;
  const zonedHere = zoneList.map((_, i) => (onBand ? bandAt : verdicts[i].diversity));
  const zonedAny = zonesLoadKw != null && zonedHere.some((d) => d < 1);
  const needKw =
    zonesLoadKw == null ? null : zoneLoads.reduce<number>((n, l, i) => n + (l == null ? 0 : needOf(l, zonedHere[i])), 0);

  /* the header's Load is this system's share of a shared zone: 7.0 of 14.0 */
  let myLoadKw = 0;
  let shareDiffers = false;
  /* a VRF's sizes come from its tree: each head's own section */
  const vrfTree = systemVrfTree(pack, sys, draft);
  const sizeOf = (a: Allocation): string | null => pipeSize(pack, sys, a, odu?.model ?? null, vrfTree);
  const zones: ZoneView[] = zoneList.map((zone, i) => {
    const loadKw = zoneLoads[i];
    const mine = zoneHeads.filter((a) => a.roomId === zone.id);
    const others = draft.systems
      .filter((s) => s.id !== sys.id && hasAllocations(s))
      .flatMap((s) =>
        allocationsOf(s)
          .filter((a) => a.role === "idu" && a.model && a.roomId === zone.id)
          .map((alloc) => ({ sys: s, alloc }))
      );
    const shared = others.length > 0;
    const verdict = verdicts[i];
    const share = cover.rooms.find((r) => r.room.id === zone.id);
    const zoneShare = shared && share && share.loadKw != null ? share.loadKw : loadKw;
    if (zoneShare != null) myLoadKw += needOf(zoneShare, zonedHere[i]);
    if (shared && loadKw != null && zoneShare != null && Math.abs(zoneShare - loadKw) > 0.05) shareDiffers = true;
    const cantHere = mine.some((a) => cant.has(a.id));
    const lines: HeadLine[] = [
      ...mine.map((alloc) => ({ alloc, sys, mine: true, kw: kwOf(pack, alloc.model, basis) })),
      ...others.map(({ sys: s, alloc }) => ({ alloc, sys: s, mine: false, kw: kwOf(pack, alloc.model, basis) })),
    ];
    const { word, short } = zoneWord({
      cant: cantHere,
      oduModel: odu?.model ?? "",
      bandKw,
      bandNeedKw: needKw,
      loadKw: zoneShare == null ? null : needOf(zoneShare, zonedHere[i]),
      lines: lines.length,
      verdict,
    });
    const slot = short && mine.length > 0 && !bandUnits.length ? (kind === "split" ? "split" : "multi") : null;
    const last = mine[mine.length - 1];
    const pipe = last ? sizeOf(last) : null;
    return { zone, name: zoneName(zone), loadKw, shared, lines, word, short, cant: cantHere, slot, pipe, verdict };
  });
  const loadText =
    needKw == null
      ? "—"
      : shareDiffers
        ? `${myLoadKw.toFixed(1)} of ${needKw.toFixed(1)} kW`
        : `${needKw.toFixed(1)} kW`;
  const coverKw = empty ? null : (bandKw ?? cover.coverKw);
  const anyShort = zones.some((z) => z.short);
  const totalShort = coverKw != null && needKw != null && !coversLoad(coverKw, needKw);
  /* the header's Covered: the ONE figure (systemCover) over the load, the
     words the system card on the panel uses */
  const coveredText =
    coverKw == null ? "—" : needKw == null ? kwText(coverKw) : `${coverKw.toFixed(1)} of ${needKw.toFixed(1)} kW`;

  /* the outdoors of the family, each saying Valid or Fails against the
     heads; the one on the system is always listed, valid or not */
  const headRows = heads.map((a) => iduRowOf(pack, a.model)).filter((u): u is IndoorUnit => u != null);
  const listing = new Set(outdoorsListing(pack, headRows).map((o) => o.model));
  const listFamily: "pair" | "multi" | "vrf" =
    kind === "vrf"
      ? "vrf"
      : kind === "multi"
      ? "multi"
      : kind === "split" || kind === "ducted"
        ? "pair"
        : family === "vrf"
          ? "vrf"
          : family === "multi"
            ? "multi"
            : "pair";
  let candidates: OutdoorUnit[];
  let validOf: (o: OutdoorUnit) => boolean | null;
  if (listFamily === "multi") {
    candidates = pack.outdoor_units.filter(
      (o) => o.system_type === "multi" && pack.multi_rules.some((r) => r.odu_model_ref === o.model)
    );
    validOf = (o) => listing.has(o.model);
  } else if (listFamily === "vrf") {
    /* an outdoor whose ceiling is under the zones' load is not offered as
       fitting, whatever its heads' ratio (vrf.ts vrfTakesLoad) */
    const vrfListing = new Set(
      vrfOutdoorsListing(pack, headRows, { load: { kw: cover.needKw, basis } }).map((o) => o.model)
    );
    candidates = pack.outdoor_units.filter((o) => o.system_type === "vrf");
    validOf = (o) => vrfListing.has(o.model);
  } else {
    const head = heads[0]?.model ?? null;
    const pairs = head ? pack.pair_tables.filter((p) => p.idu_model === head) : pack.pair_tables;
    const models = [...new Set(pairs.map((p) => p.odu_model))];
    candidates = models.map((m) => oduRowOf(pack, m)).filter((o): o is OutdoorUnit => o != null);
    validOf = (o) => (head ? pairs.some((p) => p.odu_model === o.model) : true);
  }
  candidates.sort((a, b) => a.capacity_cool_kw - b.capacity_cool_kw || a.model.localeCompare(b.model));
  if (oduRow && !candidates.some((o) => o.model === oduRow.model)) candidates = [oduRow, ...candidates];
  /* the proposal: what the heads would be given */
  const proposalModel = empty ? null : oduByHand ? proposedOutdoorModel(draft, pack, sys.id) || null : (odu?.model ?? null);
  const headsKw = headRows.reduce((n, u) => n + u.capacity_cool_kw, 0);
  const outRows: OutRow[] = candidates.map((o) => ({
    odu: o,
    valid: o.model === odu?.model ? combination === "Valid" : validOf(o),
    /* a VRF's ratio is the book's: P-numbers, not kW */
    ratio:
      o.system_type === "vrf"
        ? headRows.length
          ? (vrfRatio(o, headRows)?.pct ?? null)
          : null
        : headRows.length && o.capacity_cool_kw
          ? Math.round((headsKw / o.capacity_cool_kw) * 100)
          : null,
    current: o.model === odu?.model,
    proposal: o.model === proposalModel,
  }));

  const ratio = connectionRatio(pack, sys);
  const vrfShare = oduRow?.system_type === "vrf" ? vrfRatio(oduRow, headRows) : null;
  const oduKw = oduRow ? kwText(sizingCapacityKw(oduRow, basis)) : "";
  const outFacts = !oduRow
    ? ""
    : oduRow.system_type === "vrf"
      ? `${oduKw}, ${heads.length} of ${oduRow.max_idus ?? "?"} heads${vrfShare ? `, ${vrfShare.pct}%` : ""}`
      : oduRow.system_type === "multi"
      ? `${oduKw}, ${heads.length} of ${oduRow.ports ?? "?"} ports${ratio ? `, ${ratio.pct}%` : ""}`
      : kind === "split"
        ? `${oduKw}, split outdoor`
        : oduKw;
  const headWord = (n: number) => `${n} ${n === 1 ? "head" : "heads"}`;
  /* a VRF says it the way its book counts: its capacity indexes, in the
     brand's own notation (ME's P-numbers on a PUHY), or kW (PUMY) */
  const connectedText = vrfShare
    ? vrfShare.basis === "kw"
      ? `${vrfShare.connected.toFixed(1)} of ${vrfShare.outdoor.toFixed(1)} kW, ${headWord(headRows.length)}`
      : `${indexPairText(indexNotation(pack, oduRow?.brand), vrfShare.connected, vrfShare.outdoor, " of ")}, ${headWord(headRows.length)}`
    : ratio
    ? `${ratio.connectedKw.toFixed(1)} kW, ${headWord(ratio.heads)}`
    : oduRow && headRows.length
      ? `${headsKw.toFixed(1)} kW, ${headWord(headRows.length)}`
      : null;
  const takesText =
    oduRow && oduRow.system_type !== "multi" && oduRow.system_type !== "vrf" && heads.length > 1 ? "1 head" : null;
  const supplyText = oduRow
    ? `${oduRow.phase === "3" ? "Three phase" : "Single phase"}${oduRow.max_amps_a != null ? `, ${oduRow.max_amps_a} A` : ""}`
    : null;

  /* the pipework, from the pack: a multi's port sizes, a pair's own */
  let pipeText: string | null = null;
  let limitsText: string | null = null;
  let jointsText: string | null = null;
  if (oduRow && oduRow.system_type === "vrf") {
    /* the main from the outdoor; each head's own size sits on its card */
    const main = vrfTree?.sections.find((x) => x.role === "main");
    pipeText = main ? `${main.liquidMm} / ${main.gasMm} mm` : `${oduRow.conn_liquid_mm} / ${oduRow.conn_gas_mm} mm`;
    const parts = new Map<string, number>();
    for (const f of vrfTree?.fittings ?? []) if (f.part) parts.set(f.part, (parts.get(f.part) ?? 0) + 1);
    jointsText = parts.size ? [...parts].map(([part, k]) => (k > 1 ? `${part} ×${k}` : part)).join(", ") : null;
    const table = pack.vrf_pipe_tables.find((t) => t.series === oduRow.pipe_table_ref);
    const m = (v: number) => Math.round(v);
    if (table)
      limitsText =
        vrfTree?.drawn && vrfTree.totalM != null && vrfTree.farthestM != null
          ? `${m(vrfTree.totalM)} of ${table.limits.max_total_m} m in all, ${m(vrfTree.farthestM)} of ${table.limits.max_farthest_actual_m} m to the farthest head`
          : `${table.limits.max_total_m} m total, ${table.limits.max_farthest_actual_m} m to the farthest head`;
  } else if (oduRow && oduRow.system_type === "multi") {
    pipeText = `${oduRow.conn_liquid_mm} / ${oduRow.conn_gas_mm} mm`;
    const rule = pack.multi_rules.find((r) => r.odu_model_ref === oduRow.model);
    if (rule) limitsText = `${rule.max_total_pipe_m} m total, ${rule.max_per_branch_m} m a branch`;
  } else if (oduRow) {
    const sizes = [...new Set(heads.map((h) => pipeSize(pack, sys, h, oduRow.model)).filter((s): s is string => s != null))];
    pipeText = sizes.length ? sizes.map((s) => `${s} mm`).join(", ") : null;
    const pair = heads[0] ? pack.pair_tables.find((p) => p.idu_model === heads[0].model && p.odu_model === oduRow.model) : null;
    if (pair)
      limitsText = `${pair.max_length_m} m${pair.max_length_basis === "equivalent" ? " equivalent" : ""}, ${pair.max_lift_m} m lift`;
  }
  const runs = draft.objects.filter((o) => o.systemId === sys.id && (o.type as string) === "pipe-run").length;
  const runsText = `${runs} ${runs === 1 ? "run" : "runs"}`;
  /* a VRF's sizes come from the drawing once it reaches every head, so the
     fact says how far the drawing has got */
  const drawnText = !runs
    ? "Not yet"
    : vrfTree && vrfTree.heads > 0
      ? vrfTree.joined === vrfTree.heads
        ? `${runsText}, every head joined`
        : `${runsText}, ${vrfTree.joined} of ${vrfTree.heads} heads joined`
      : runsText;
  /* a drawn VRF says what goes in on site (p.143) */
  const addText = vrfTree?.chargeG != null ? `, add ${(vrfTree.chargeG / 1000).toFixed(1)} kg` : "";
  const refrigerantText = oduRow
    ? `${oduRow.refrigerant}${oduRow.precharged_kg != null ? `, ${oduRow.precharged_kg.toFixed(2)} kg pre-charged` : ""}${addText}`
    : null;
  const bandPipe = bandUnits[0] ? pipeSize(pack, sys, bandUnits[0], odu?.model ?? null) : null;

  return {
    sys,
    family,
    kind,
    empty,
    heads,
    bandUnits,
    strays,
    odu,
    oduRow,
    oduByHand,
    findings,
    blocking,
    reason: doneReason(findings.filter((f) => !f.drawing)),
    combination,
    zones,
    zonesLoadKw,
    needKw,
    zoned: zonedAny,
    loadText,
    coverKw,
    coveredText,
    anyShort,
    totalShort,
    proposalModel,
    outRows,
    outFacts,
    ratio,
    connectedText,
    takesText,
    supplyText,
    pipeText,
    limitsText,
    jointsText,
    vrfTree,
    drawnText,
    refrigerantText,
    bandPipe,
  };
}

/* ─────────────────────────── the window ─────────────────────────── */

export function SystemBuilder({
  doc,
  pack: given,
  packFor,
  brands,
  onWantBrand,
  focus,
  systemId = null,
  start: startFrom,
  aimZoneId = null,
  onCommit,
  onClose,
  next = false,
}: {
  doc: DesignDocument;
  /** the design's packs as one: what the draft's other systems are read with
      where no `packFor` is given (a test's one pack) */
  pack: DataPack;
  /** THE SYSTEM'S OWN BRAND (Isaac, 20 November 2026: "by default always
      selects Mitsubishi Electric. That shouldn't be on there"): the pack of
      the brand it is built in, null while it loads. Given, the system is
      offered only its brand's units, and none until a brand is chosen. */
  packFor?: (brand: string) => DataPack | null;
  /** the brands a system can be built in, for the Brand field before its
      first unit */
  brands?: readonly { id: string; name: string }[];
  /** a brand chosen here, so the Studio loads its pack */
  onWantBrand?: (brand: string) => void;
  /** open on this unit — Swap from the plan (an outdoor opens the Outdoor tab) */
  focus?: { systemId: string; allocationId: string } | null;
  /** the one system being built (its zones are given); without one, the
      unit's system, else the first */
  systemId?: string | null;
  /** a draft to start from instead of the design — a zone moved onto this
      system whose units it cannot take, so Done is off until it can and
      Discard changes undoes the move */
  start?: DesignDocument;
  /** open with this zone chosen, so Add puts the next unit in it — the
      zone's own popup opens its system's editor this way */
  aimZoneId?: string | null;
  /** Done: the built design, as one change */
  onCommit: (next: DesignDocument) => void;
  onClose: () => void;
  /** THE NEXT FLOW'S POP-UP (Isaac, 7 November 2026: "Build" on the mock
      "Pop-up on the web, the iPad's way"): one tray, Units | Schematic; the
      list as the app's rows, each with its fit word; the sheet, Compare and
      Swap in the right-hand column; nothing dragged; Save system. The
      current flow keeps the pop-up as it was. */
  next?: boolean;
}) {
  const basis: SizingBasis = doc.settings.sizingBasis;

  /* the draft starts with any split or multi made before the builder turned
     into allocations — placed units keep their ids (adoptLegacySystem) */
  const [start] = useState<DesignDocument>(() =>
    (startFrom ?? doc).systems.reduce((d, s) => adoptLegacySystem(d, given, s.id), startFrom ?? doc)
  );
  const [draft, setDraftNow] = useState<DesignDocument>(start);
  /* ⌘Z / ⇧⌘Z IN THE EDITOR (Isaac, 2026-09-29): its own history of the
     draft, so undo takes back the last change here — not the plan behind it,
     which the Studio's own ⌘Z leaves alone while this is open */
  const [past, setPast] = useState<DesignDocument[]>([]);
  const [future, setFuture] = useState<DesignDocument[]>([]);
  const setDraft = (next: DesignDocument) => {
    if (next === draft) return;
    setPast((p) => [...p, draft].slice(-50));
    setFuture([]);
    setDraftNow(next);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable) return;
      e.preventDefault();
      if (e.shiftKey) {
        const next = future[future.length - 1];
        if (!next) return;
        setFuture(future.slice(0, -1));
        setPast([...past, draft]);
        setDraftNow(next);
      } else {
        const prev = past[past.length - 1];
        if (!prev) return;
        setPast(past.slice(0, -1));
        setFuture([...future, draft]);
        setDraftNow(prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [past, future, draft]);
  const dirty = draft !== start;

  const sysId = systemId ?? focus?.systemId ?? draft.systems[0]?.id ?? null;
  const sys = draft.systems.find((s) => s.id === sysId) ?? null;
  /* what this system is offered: its own brand's pack, nothing before one is
     chosen; a test's one pack where the Studio hands no packFor */
  const pack: DataPack = packFor ? ((sys?.brand ? packFor(sys.brand) : null) ?? NO_PACK) : given;
  /** no brand chosen yet: the Brand field leads, alone */
  const noBrand = !!packFor && !!sys && !sys.brand;
  const brandOptions = useMemo(() => (brands ?? []).map((b) => ({ value: b.id, label: b.name })), [brands]);
  const view = useMemo(() => (sys ? readSystem(draft, pack, basis, sys) : null), [draft, pack, basis, sys]);

  const [error, setError] = useState<string | null>(null);
  /** the head whose swap and remove are open, by allocation id */
  const [selected, setSelected] = useState<string | null>(() =>
    focus && focus.systemId === sysId ? focus.allocationId : null
  );
  /* a move that could not be installed opens on the Outdoor tab, where the
     fix is: so does a Swap from an outdoor on the plan */
  /* a VRF's builder can show its real schematic, drawn from the plan, in
     place of the unit list (Isaac, 2026-09-29): the rail beside it stays,
     it is how zones and heads are edited */
  const [schemOn, setSchemOn] = useState(false);
  const pipeUnits = usePipeUnits();
  const [side, setSide] = useState<Side>(() => {
    const s = start.systems.find((x) => x.id === sysId);
    if (!s) return "indoor";
    if (startFrom && doneBlockers(systemFindings(start, pack, s)).length) return "outdoor";
    const opened = focus && hasAllocations(s) ? allocationsOf(s).find((a) => a.id === focus.allocationId) : null;
    return opened?.role === "odu" ? "outdoor" : "indoor";
  });
  const [formFactor, setFormFactor] = useState<FormFactor | null>(null);
  const [addZoneOpen, setAddZoneOpen] = useState(false);
  /* COMBINE IN THE WINDOW (Isaac, 30 November 2026: "can you also put that
     button in the system builder", then "both as long as they dont clash"):
     the zone cards ticked, in order, null while it is off. The join is the
     draft's, so Discard changes takes it back and Save system keeps it; the
     column's own Combine ends as the window opens */
  const [ticks, setTicks] = useState<string[] | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  /** what is in flight from the picker, so the targets that take it show */
  const [dragging, setDragging] = useState<"head" | "outdoor" | null>(null);
  /** the right-hand column, where the list's spec sheet is mounted */
  const [sideHost, setSideHost] = useState<HTMLDivElement | null>(null);

  /* Esc closes what is open first — the browser's comparison, the Add zone
     list, a selected head — and the window only when there is nothing to
     lose */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector(".ds-cmp-overlay")) return;
      if (ticks) {
        setTicks(null);
        return;
      }
      if (addZoneOpen) {
        setAddZoneOpen(false);
        return;
      }
      if (selected) {
        setSelected(null);
        return;
      }
      if (!dirty) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dirty, onClose, addZoneOpen, selected, ticks]);

  /* a drag that ends anywhere — dropped or let go — puts the targets to rest */
  useEffect(() => {
    if (!dragging) return;
    const done = () => setDragging(null);
    window.addEventListener("dragend", done);
    window.addEventListener("drop", done);
    return () => {
      window.removeEventListener("dragend", done);
      window.removeEventListener("drop", done);
    };
  }, [dragging]);

  /* the head types the picker offers: the pack's styles, for the flow the
     family drives (a multi's heads are the ones its rules accept) */
  const perRoom = view ? view.family !== "split" && view.family !== "ducted" : false;
  /* Ducted: one unit on the system, so the list is ducted and bulkhead
     units, and Add puts it on the band */
  const ductedFamily = view?.family === "ducted";
  /* a VRF's heads are City Multi heads, a multi's are its rules' */
  const headPool = view && (view.kind === "vrf" || view.family === "vrf") ? "vrf" : "multi";
  const headTypes = useMemo(
    () =>
      (perRoom ? multiFormFactorSummary(pack, null, basis, headPool) : formFactorSummary(pack, null, basis)).map(
        (t) => ({
          value: t.formFactor,
          label: t.label,
        })
      ).filter((t) => !ductedFamily || DUCT_AIRWAY_FORMS.includes(t.value)),
    [perRoom, pack, basis, headPool, ductedFamily]
  );
  const firstHeadType = view?.heads[0] ? (iduRowOf(pack, view.heads[0].model)?.form_factor ?? null) : null;
  /* the head type a new system was started with, from the one built before it */
  const startHeadType = typeof sys?.settings.headType === "string" ? (sys.settings.headType as FormFactor) : null;
  const headType: FormFactor | null =
    (formFactor && headTypes.some((t) => t.value === formFactor) ? formFactor : null) ??
    (firstHeadType && headTypes.some((t) => t.value === firstHeadType) ? firstHeadType : null) ??
    (startHeadType && headTypes.some((t) => t.value === startHeadType) ? startHeadType : null) ??
    (headTypes.some((t) => t.value === (ductedFamily ? "ducted" : "wall"))
      ? ductedFamily
        ? "ducted"
        : "wall"
      : (headTypes[0]?.value ?? null));

  /* the ranking lens: one zone on a split is the one load a pair is sized
     against; more zones, or a multi, rank nothing (each zone takes its own) */
  const lensKw = !view
    ? null
    : ductedFamily
      ? view.needKw
      : view.family === "split" && view.zones.length === 1
        ? view.zones[0].loadKw
        : null;

  /* ── writes: every one is the engine's, on the draft ── */
  const write = (next: DesignDocument) => {
    setError(null);
    setDraft(next);
  };
  /* THE BRAND, CHOSEN (Isaac, 20 November 2026): a system starts with none,
     and is offered nothing until one is chosen; it can change until the
     first unit, after which the units are of it */
  const pickBrand = (brand: string) => {
    if (!sys) return;
    onWantBrand?.(brand);
    write(chooseBrand(draft, sys.id, brand, given.meta.version || "2026.1"));
  };
  const brandField = (
    <Field label="Brand">
      <Chooser options={brandOptions} value={sys?.brand || null} placeholder="Choose a brand" onChange={pickBrand} />
    </Field>
  );
  const dropHead = (zoneId: string, iduModel: string) => {
    if (!sys) return;
    write(addHead(draft, pack, { systemId: sys.id, zoneId, iduModel }));
  };
  const dropBand = (iduModel: string) => {
    if (!sys) return;
    write(addBandUnit(draft, pack, { systemId: sys.id, iduModel }));
  };
  const dropOutdoor = (oduModel: string) => {
    if (!sys) return;
    write(chooseOutdoor(draft, pack, basis, sys.id, oduModel));
  };
  const dropSlot = (zone: ZoneView, iduModel: string) => {
    if (!sys) return;
    if (zone.slot === "split") write(addSplitBeside(draft, pack, { zoneId: zone.zone.id, iduModel }).doc);
    else write(addHead(draft, pack, { systemId: sys.id, zoneId: zone.zone.id, iduModel }));
  };
  /** the family on the trail is a starting point: it is written to the
      system, its type re-read, and a proposal (never a pick) made again */
  const pickFamily = (family: SystemFamily) => {
    if (!sys) return;
    let d: DesignDocument = {
      ...draft,
      systems: draft.systems.map((s) => (s.id === sys.id ? { ...s, settings: { ...s.settings, family } } : s)),
    };
    d = retypeSystem(d, pack, sys.id);
    if (sys.settings.oduChosen !== true) d = handBackToProposal(d, pack, sys.id);
    write(d);
  };
  /* ADD GOES WHERE IT SAYS. The button reads Add to <the aimed zone>, so
     that is where the unit lands; it used to take the first empty zone
     whatever was aimed (the 11-05 walk put Bedroom 01's unit in the
     Kitchen). A split takes one head, so a second unit in a zone that has
     its split comes as a split of its own beside it, the way the drop slot
     did. Ducted: the band's unit is swapped, and the outdoor picked on the
     sheet comes with it. */
  const chooseFromBrowser = (choice: UnitChoice) => {
    if (!view || !sys) return;
    const iduModel = choice.kind === "pair" ? choice.pair.idu.model : choice.idu.model;
    if (ductedFamily) {
      let d = addBandUnit(draft, pack, { systemId: sys.id, iduModel });
      const want = choice.kind === "pair" ? choice.pair.odu.model : null;
      const after = d.systems.find((s) => s.id === sys.id);
      const has = after && hasAllocations(after) ? allocationsOf(after).find((a) => a.role === "odu")?.model : null;
      if (want && want !== has) d = chooseOutdoor(d, pack, basis, sys.id, want);
      return write(d);
    }
    const target = addTarget;
    if (!target) return dropBand(iduModel);
    if (view.kind === "split" && target.lines.some((l) => l.mine)) {
      return write(addSplitBeside(draft, pack, { zoneId: target.zone.id, iduModel }).doc);
    }
    dropHead(target.zone.id, iduModel);
  };
  /* WHICH ZONE ADD PUTS IT IN. It was always the first zone with nothing in
     it, derived and unchangeable, so the button said Add to Master Bedroom
     and there was no way to say Study. Clicking a zone card aims it; until
     one is clicked the first empty zone is the default, which is where you
     would have wanted it anyway. */
  const [aimedZone, setAimedZone] = useState<string | null>(aimZoneId);
  const addTarget = view && !ductedFamily
    ? ((aimedZone ? view.zones.find((z) => z.zone.id === aimedZone) : null) ??
       view.zones.find((z) => !z.lines.some((l) => l.mine)) ??
       view.zones[0])
    : null;

  const commitRename = () => {
    if (sys) write(renameSystem(draft, sys.id, nameDraft));
    setRenaming(false);
  };

  const selectedAlloc = view && selected ? (view.heads.find((a) => a.id === selected) ?? null) : null;
  /* ADD ON A ZONE THAT HAS ITS UNIT SWAPS IT (the 3570 walk, 10 December
     2026: "Add to <zone> on a zone that already has a unit adds a second
     head... There needs to be a Replace"). The list's button says Swap to
     the row, in place of the zone's unit, the words a unit opened by hand
     already has; a second unit in the zone is asked for on its card, Add
     another unit, and then Add adds one. */
  const [another, setAnother] = useState<string | null>(null);
  const zoneUnit =
    next && view && !ductedFamily && !selectedAlloc && addTarget && another !== addTarget.zone.id
      ? (addTarget.lines.filter((l) => l.mine).map((l) => l.alloc).pop() ?? null)
      : null;

  /* ── the next flow's columns ── */
  /** the list's row picked: its sheet takes the right-hand column, over a
      unit open there, and Add on it is a Swap for that unit */
  const [picked, setPicked] = useState<string | null>(null);
  const bandUnit = view?.bandUnits[0] ?? null;
  const selectedZone =
    selectedAlloc && view ? (view.zones.find((z) => z.zone.id === selectedAlloc.roomId) ?? null) : null;
  /* a placed unit's sizes say how each would do in its place: the words its
     Sizes list said, now on the list's own rows */
  const sizeWords = useMemo(() => {
    if (!next || !view || !selectedAlloc || selectedAlloc.serves === "system") return null;
    const m = new Map<string, { word: string; tone: StateTone; note?: string }>();
    for (const r of sizeRows(draft, pack, basis, view, selectedAlloc)) {
      if (r.isCurrent) m.set(r.u.model, { word: "Current", tone: "info" });
      else if (!r.ok) m.set(r.u.model, { word: "Fails", tone: "wrong", note: r.reason });
      else if (r.fails) m.set(r.u.model, { word: "Combination fails", tone: "wrong" });
      else if (r.fit) {
        m.set(r.u.model, {
          word: r.fit,
          tone: r.fit === "Fits" ? "good" : r.fit === "Short" ? "wrong" : "look",
          note: r.oduBecomes ? `Outdoor becomes ${r.oduBecomes}` : undefined,
        });
      }
    }
    return m;
  }, [next, view, selectedAlloc, draft, pack, basis]);
  /** what Add swaps out: the open unit, once a row is picked for it; on a
      ducted system, the unit on its band */
  const swapFrom = next
    ? selectedAlloc && picked
      ? selectedAlloc
      : ductedFamily && bandUnit && !selectedAlloc
        ? bandUnit
        : null
    : null;
  const swapUnit = (from: Allocation, choice: UnitChoice) => {
    if (!sys) return;
    const model = choice.kind === "pair" ? choice.pair.idu.model : choice.idu.model;
    const r = swapAllocation(draft, pack, basis, sys.id, from.id, model);
    if (!r.ok) {
      setError(r.reason ?? null);
      return;
    }
    write(r.doc);
    setPicked(null);
  };
  /* the list's Add: a swap of the open unit, a swap of the aimed zone's
     unit, or a unit added. The row picked goes with it, so the next zone
     never opens on the last zone's model (the 3570 walk: one click put a
     16 kW head in a 2 kW bedroom) */
  const chooseNext = (choice: UnitChoice) => {
    if (selectedAlloc && picked) return swapUnit(selectedAlloc, choice);
    if (zoneUnit) return swapUnit(zoneUnit, choice);
    chooseFromBrowser(choice);
    setAnother(null);
    setPicked(null);
  };
  /* the list's title: the zone the next unit goes in (or the open unit's),
     and its load; a ducted system's list is for the whole system */
  const wholeList = ductedFamily || selectedAlloc?.serves === "system";
  const colZone = selectedZone ?? addTarget;
  const colTitle = wholeList ? "Whole system" : (colZone?.name ?? "");
  /* a head given a group of rooms is chosen for all of them */
  const colServed = !wholeList && selectedAlloc ? roomsServed(selectedAlloc) : [];
  const colRooms = colServed.length > 1 ? (view?.zones.filter((z) => colServed.includes(z.zone.id)) ?? []) : [];
  const colLoad = wholeList
    ? (view?.zonesLoadKw ?? null)
    : colRooms.length
      ? colRooms.some((z) => z.loadKw != null)
        ? colRooms.reduce<number>((n, z) => n + (z.loadKw ?? 0), 0)
        : null
      : (colZone?.loadKw ?? null);
  /* ZONING, UNDER HEAD TYPE (Isaac, 13 November 2026: "when you're in the
     ducted system, the zoning switch should be there straight away. And
     then that will help you select the correct unit"; "The zoning should
     probably sit underneath where you select the type of unit"; "Vrfs have
     ducted indoors"). On a ducted system it is there before the unit is
     chosen; on a multi or VRF, once a ducted or bulkhead head given two
     rooms or more is open. Zoned, the list is sized on less of the load:
     85% on two zones, 80% on three, 70% on four or more (zoning.ts). */
  const zoningKey = !next || !view || !sys
    ? null
    : wholeList
      ? view.zones.length > 1
        ? bandZoningKey(sys)
        : null
      : selectedAlloc && colRooms.length > 1 && DUCT_AIRWAY_FORMS.includes(iduRowOf(pack, selectedAlloc.model)?.form_factor ?? "wall")
        ? selectedAlloc.id
        : null;
  const zoning = sys && zoningKey ? zoningOf(sys, zoningKey) : null;
  /* SIZED ON, A SLIDER (Isaac, 13 November 2026: "make it a slider. Between
     70 and 100%, and then as you slide it, it will just say what the
     recommendation of zones is"; "put the usual for two zones underneath").
     It starts at the zones' figure; slid back to it, it follows the zones. */
  const zoneCount = zoning && sys ? zoneCountOver(zoning, wholeList ? zoneIdsOf(sys) : colServed) : 0;
  const sizedPct = zoning && zoneCount > 1 ? Math.round((zoning.sizedAt ?? diversityFor(zoneCount)) * 100) : null;
  const colAt = wholeList || selectedAlloc == null || sys == null ? 1 : unitDiversity(pack, sys, selectedAlloc);
  const colZoned = wholeList ? (view?.zoned ?? false) : colAt < 1;
  const colNeed = colLoad == null ? null : wholeList ? (view?.needKw ?? null) : needOf(colLoad, colAt);
  const colSub =
    colLoad == null || colNeed == null
      ? "No load yet"
      : colZoned
        ? `${colNeed.toFixed(1)} kW load zoned, ${Math.round((colNeed / colLoad) * 100)}% of the rooms’ ${colLoad.toFixed(1)} kW`
        : `${colLoad.toFixed(1)} kW load`;

  const body = (
    <div className="ds-sb-scrim" onMouseDown={(e) => e.target === e.currentTarget && !dirty && onClose()}>
      <div className={`ds-sb${next ? " next" : ""}`} role="dialog" aria-modal="true" aria-labelledby="ds-sb-title">
        <header className="ds-sb-head">
          {view && <span className="ds-sb-dot" style={{ background: view.sys.colour }} />}
          <div className="ds-sb-titles">
          <h2 id="ds-sb-title" className="ds-sb-title">
            {!view ? (
              "Build system"
            ) : renaming ? (
              <input
                className="ds-sb-name-input"
                aria-label="System name"
                autoFocus
                /* the old name selected, so typing replaces it */
                onFocus={(e) => e.currentTarget.select()}
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename();
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setRenaming(false);
                  }
                }}
              />
            ) : (
              <button
                type="button"
                className="ds-sb-name"
                onClick={() => {
                  setNameDraft(view.sys.name);
                  setRenaming(true);
                }}
              >
                {view.sys.name}
              </button>
            )}
          </h2>
          {next && view && <p className="ds-sb-facts">{factsLine(view)}</p>}
          </div>
          {view && !next && (
            <>
              <span className="ds-sb-rule" />
              <dl className="ds-sb-stats">
                {!view.empty && (
                  <div className="ds-sb-stat">
                    <dt>Type</dt>
                    <dd>{KIND_WORD[view.kind]}</dd>
                  </div>
                )}
                <div className="ds-sb-stat">
                  <dt>Zones</dt>
                  <dd>{view.zones.length}</dd>
                </div>
                <div className="ds-sb-stat">
                  <dt>Load</dt>
                  <dd className={view.zonesLoadKw == null ? "quiet" : ""}>{view.loadText}</dd>
                </div>
                {!view.empty && (
                  <div className="ds-sb-stat">
                    <dt>Covered</dt>
                    <dd className={view.totalShort ? "bad" : view.coverKw == null ? "quiet" : ""}>{view.coveredText}</dd>
                  </div>
                )}
              </dl>
            </>
          )}
          <span className="ds-sb-spring" />
          {next && view?.sys.type === "vrf" && (
            <Tray
              ariaLabel="Units or schematic"
              options={[
                { value: "units", label: "Units" },
                { value: "schematic", label: "Schematic" },
              ]}
              value={schemOn ? "schematic" : "units"}
              onChange={(v) => setSchemOn(v === "schematic")}
            />
          )}
          {!next && view?.sys.type === "vrf" && (
            <div className="ds-sb-switch" role="group" aria-label="Units or schematic">
              <button
                type="button"
                className="ds-sb-switch-opt"
                aria-pressed={!schemOn}
                onClick={() => setSchemOn(false)}
              >
                Units
              </button>
              <button
                type="button"
                className="ds-sb-switch-opt"
                aria-pressed={schemOn}
                onClick={() => setSchemOn(true)}
              >
                Schematic
              </button>
            </div>
          )}
          {!next && (
            <button className="ds-sb-x" onClick={onClose} aria-label="Close builder">
              <Icon name="x" size={16} />
            </button>
          )}
        </header>

        <div className="ds-sb-body">
          {view ? (
            <PipingRail
              draft={draft}
              pack={pack}
              view={view}
              selected={selected}
              headType={headType}
              aimedZoneId={
                /* the next flow fills only what the middle column is for: no
                   zone while the schematic is up or a unit is open */
                side === "indoor" && !(next && (schemOn || selectedAlloc)) ? (addTarget?.zone.id ?? null) : null
              }
              outdoorOn={side === "outdoor" && !selectedAlloc}
              dragging={dragging}
              onAimZone={(zoneId) => {
                setAimedZone(zoneId);
                if (zoneId !== aimedZone) setAnother(null);
                setSelected(null);
                /* the outdoor card turns the list to Outdoor; a zone is the
                   same gesture for the other side, and without this clicking
                   a zone aimed a list you could not see */
                setSide("indoor");
              }}
              addZoneOpen={addZoneOpen}
              onSelect={(id) => {
                setSelected(id);
                if (!next) return;
                /* the list turns to the unit: its style, its series open, no
                   row picked, so the unit itself is on the right */
                setPicked(null);
                const a = id ? view.heads.find((h) => h.id === id) : null;
                const ff = a ? iduRowOf(pack, a.model)?.form_factor : null;
                if (ff) setFormFactor(ff);
                if (a) setSide("indoor");
              }}
              onDropHead={dropHead}
              onDropBand={dropBand}
              onDropOutdoor={dropOutdoor}
              onDropSlot={dropSlot}
              onRemoveZone={(zoneId) => write(removeZone(draft, pack, view.sys.id, zoneId))}
              onOutdoor={() => {
                setSelected(null);
                setSide("outdoor");
              }}
              onAddZone={() => setAddZoneOpen((o) => !o)}
              onCloseAddZone={() => setAddZoneOpen(false)}
              onClaim={(zoneId) => {
                write(claimZone(draft, view.sys.id, zoneId));
                setAddZoneOpen(false);
              }}
              another={another}
              onAnother={next ? setAnother : undefined}
              ticks={next ? ticks : null}
              onTicks={(t) => {
                setTicks(t);
                setAddZoneOpen(false);
                setSelected(null);
              }}
              onJoin={() => {
                if (!ticks) return;
                /* Combine stays on, its ticks cleared, until Done */
                setTicks([]);
                write(joinOnSystem(draft, given, ticks, view.sys.id));
              }}
              next={next}
            />
          ) : (
            <div className="ds-sb-rail" />
          )}

          {schemOn && view?.sys.type === "vrf" ? (
            <div className="ds-sb-schem">
              <VrfSchematic
                doc={draft}
                pack={pack}
                sys={draft.systems.find((x) => x.id === view.sys.id) ?? view.sys}
                units={pipeUnits}
                onEdit={(fn) => write(fn(draft))}
                plainSource={next}
                fitWords={next}
              />
            </div>
          ) : (
            <>
          <section className="ds-sb-picker" aria-label="Units">
            {next && view ? (
              noBrand ? (
                <div className="ds-sb-col">
                  <div className="ds-sb-colhead">
                    <h3 className="ds-sb-coltitle">{colTitle}</h3>
                    <p className="ds-sb-colsub">{colSub}</p>
                  </div>
                  <div className="ds-sb-brandpick">{brandField}</div>
                </div>
              ) : side === "outdoor" ? (
                <OutdoorRows
                  view={view}
                  basis={basis}
                  onPick={dropOutdoor}
                  onProposal={() => write(handBackToProposal(draft, pack, view.sys.id))}
                />
              ) : (
                <div className="ds-sb-col">
                  <div className="ds-sb-colhead">
                    <h3 className="ds-sb-coltitle">{colTitle}</h3>
                    <p className="ds-sb-colsub">{colSub}</p>
                  </div>
                  <UnitBrowser
                    embedded
                    next
                    pack={pack}
                    loadKw={lensKw}
                    basis={basis}
                    mode={perRoom ? "per-room" : "pair"}
                    pool={headPool}
                    formFactor={headType}
                    onFormFactor={setFormFactor}
                    brandLocked={!view.empty}
                    fitKw={ductedFamily ? null : colNeed}
                    fields={
                      <>
                        {/* the brand and the type are chosen before the
                            first unit; after it, they are facts */}
                        {view.empty && packFor && brandField}
                        {view.empty && (
                          <Field label="Family">
                            <Chooser
                              options={FAMILIES.map((f) => ({ value: f, label: FAMILY_WORD[f] }))}
                              value={view.family}
                              onChange={(f) => pickFamily(f as SystemFamily)}
                            />
                          </Field>
                        )}
                        {headType && (
                          <Field label="Head type">
                            <Chooser
                              options={headTypes}
                              value={headType}
                              onChange={(ff) => setFormFactor(ff as FormFactor)}
                            />
                          </Field>
                        )}
                        {zoning && zoningKey && sys && (
                          <div className="pt-field ds-sb-zoning-field" role="group" aria-label="Zoning">
                            <span className="pt-field-label">Zoning</span>
                            <div className="ds-sb-switch" role="group" aria-label="Zone control">
                              {ZONE_CONTROLS.map(([k, word]) => (
                                <button
                                  key={k}
                                  type="button"
                                  className="ds-sb-switch-opt"
                                  aria-pressed={zoning.control === k}
                                  onClick={() => write(setZoning(draft, sys.id, zoningKey, { control: k }))}
                                >
                                  {word}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        {zoningKey && sys && sizedPct != null && (
                          <div className="pt-field ds-sb-sized-field">
                            <label className="pt-field-label" htmlFor="ds-sb-sized">
                              Sized on
                            </label>
                            <div className="ds-sb-sized">
                              <input
                                id="ds-sb-sized"
                                type="range"
                                min={70}
                                max={100}
                                step={5}
                                value={sizedPct}
                                aria-valuetext={`${sizedPct}%`}
                                onChange={(e) => {
                                  const at = Number(e.target.value) / 100;
                                  write(setZoning(draft, sys.id, zoningKey, { sizedAt: at === diversityFor(zoneCount) ? null : at }));
                                }}
                              />
                              <span className="ds-sb-sized-pct">{sizedPct}%</span>
                            </div>
                            <span className="ds-sb-sized-word">{sizedWord(sizedPct / 100)}</span>
                          </div>
                        )}
                      </>
                    }
                    rowWord={(m) =>
                      sizeWords?.get(m) ??
                      (ductedFamily && bandUnit && m === bandUnit.model
                        ? { word: "Current", tone: "info" as StateTone }
                        : null)
                    }
                    current={selectedAlloc?.model ?? (ductedFamily ? (bandUnit?.model ?? null) : null)}
                    openSeriesFor={selectedAlloc ? (iduRowOf(pack, selectedAlloc.model)?.series ?? null) : null}
                    picked={picked}
                    onPick={setPicked}
                    addLabel={
                      swapFrom || zoneUnit
                        ? (m: string) => `Swap to ${m}`
                        : addTarget
                          ? `Add to ${addTarget.name}`
                          : ductedFamily
                            ? "Add to the system"
                            : "Add to the band"
                    }
                    addNote={
                      swapFrom
                        ? () => `In place of ${swapFrom.model}`
                        : zoneUnit
                          ? () => `In place of ${zoneUnit.model}`
                          : undefined
                    }
                    isAdded={
                      ductedFamily
                        ? (model) =>
                            hasAllocations(view.sys) &&
                            allocationsOf(view.sys).some((a) => a.role === "idu" && a.model === model)
                        : undefined
                    }
                    detailHost={selectedAlloc && !picked ? null : sideHost}
                    onChoose={chooseNext}
                  />
                </div>
              )
            ) : (
            <>
            {view && (
              <div className="ds-sb-crumbs">
                <CrumbMenu
                  label="Family of outdoor"
                  value={view.family}
                  options={FAMILIES.map((f) => ({ value: f, label: FAMILY_WORD[f] }))}
                  onPick={(f) => pickFamily(f as SystemFamily)}
                />
                <span className="ds-sb-crumb-sep" aria-hidden="true">
                  <Icon name="chevR" size={12} />
                </span>
                {side === "indoor" && headType ? (
                  <CrumbMenu
                    label="Head type"
                    now
                    value={headType}
                    options={headTypes}
                    onPick={(ff) => setFormFactor(ff as FormFactor)}
                  />
                ) : (
                  <span className="ds-sb-crumb now">Outdoor</span>
                )}
                <span className="ds-sb-spring" />
                <div className="ds-sb-switch" role="group" aria-label="Indoor or outdoor">
                  <button
                    type="button"
                    className="ds-sb-switch-opt"
                    aria-pressed={side === "indoor"}
                    onClick={() => setSide("indoor")}
                  >
                    Indoor
                  </button>
                  <button
                    type="button"
                    className="ds-sb-switch-opt"
                    aria-pressed={side === "outdoor"}
                    onClick={() => {
                      setSelected(null);
                      setSide("outdoor");
                    }}
                  >
                    Outdoor
                  </button>
                </div>
              </div>
            )}
            {!view ? (
              <div className="ds-sb-none">
                <p>Add a system on the panel first.</p>
              </div>
            ) : noBrand ? (
              <div className="ds-sb-brandpick">{brandField}</div>
            ) : side === "indoor" ? (
              <UnitBrowser
                embedded
                pack={pack}
                loadKw={lensKw}
                basis={basis}
                mode={perRoom ? "per-room" : "pair"}
                pool={headPool}
                formFactor={headType}
                onFormFactor={setFormFactor}
                brandLocked={!view.empty}
                addLabel={addTarget ? `Add to ${addTarget.name}` : ductedFamily ? "Add to the system" : "Add to the band"}
                isAdded={
                  ductedFamily
                    ? (model) =>
                        hasAllocations(view.sys) &&
                        allocationsOf(view.sys).some((a) => a.role === "idu" && a.model === model)
                    : undefined
                }
                addNote={(kw) => {
                  if (ductedFamily) {
                    const all = view.needKw;
                    if (all == null) return null;
                    return coversLoad(kw, all)
                      ? `Covers every zone (needs ${all.toFixed(1)} kW)`
                      : `${shortKw(all, kw).toFixed(1)} kW short for every zone`;
                  }
                  const need = addTarget?.loadKw;
                  if (!addTarget || need == null) return null;
                  return coversLoad(kw, need)
                    ? `Covers ${addTarget.name} (needs ${need.toFixed(1)} kW)`
                    : `${shortKw(need, kw).toFixed(1)} kW short for ${addTarget.name}`;
                }}
                /* the spec sheet goes in the right-hand column, full height,
                   unless a unit on the system is open there */
                detailHost={selectedAlloc ? null : sideHost}
                onChoose={chooseFromBrowser}
                onDragRow={(choice, transfer) => {
                  const iduModel = choice.kind === "pair" ? choice.pair.idu.model : choice.idu.model;
                  transfer.setData(DRAG_TYPE, JSON.stringify({ iduModel }));
                  transfer.effectAllowed = "copy";
                  setDragging("head");
                }}
              />
            ) : (
              <OutdoorTable
                pack={pack}
                view={view}
                basis={basis}
                onPick={dropOutdoor}
                onProposal={() => write(handBackToProposal(draft, pack, view.sys.id))}
                onDrag={(oduModel, transfer) => {
                  transfer.setData(DRAG_TYPE, JSON.stringify({ oduModel }));
                  transfer.effectAllowed = "copy";
                  setDragging("outdoor");
                }}
              />
            )}
            </>
            )}
          </section>

          <aside
            className="ds-sb-side"
            aria-label={
              selectedAlloc && !(next && picked) ? "Selected unit" : side === "outdoor" ? "Outdoor unit" : "Unit detail"
            }
          >
            {view && selectedAlloc && !(next && picked) ? (
              <UnitDetail
                draft={draft}
                pack={pack}
                basis={basis}
                view={view}
                alloc={selectedAlloc}
                onChange={(d, err) => {
                  setError(err ?? null);
                  if (d) setDraft(d);
                }}
                onClose={() => setSelected(null)}
                next={next}
              />
            ) : view && side === "outdoor" ? (
              <OutdoorSide view={view} basis={basis} next={next} />
            ) : (
              <div className="ds-sb-side-host" ref={setSideHost} />
            )}
          </aside>
            </>
          )}
        </div>

        <footer className="ds-sb-foot">
          {view && (
            <button
              className={next ? "pt-btn pt-btn--36 pt-btn--delete" : "ds-sb-btn danger"}
              onClick={() => {
                onCommit(releaseSystem(doc, view.sys.id));
                onClose();
              }}
            >
              Delete system
            </button>
          )}
          <span className="ds-sb-spring" />
          {(error || view?.reason) && (
            <p className="ds-sb-error" role="alert">
              {error ?? view?.reason}
            </p>
          )}
          {(!next || dirty) && (
            <button className={next ? "pt-btn pt-btn--36 pt-btn--second" : "ds-sb-btn"} onClick={onClose}>
              Discard changes
            </button>
          )}
          {/* Save system saves whatever the combination: an outdoor picked
              before every head is in is kept as a placeholder while the rest
              is drawn, the red line beside it and on the system's screen
              until it's right (the 3570 walk, 10 December 2026: PUHY-P500 at
              33% connected couldn't be saved) */}
          <button
            className={next ? "pt-btn pt-btn--36 pt-btn--main" : "ds-sb-btn primary"}
            disabled={!next && !!view && view.blocking.length > 0}
            onClick={() => (dirty ? onCommit(draft) : onClose())}
          >
            {next ? "Save system" : "Done"}
          </button>
        </footer>
      </div>
    </div>
  );

  return createPortal(body, document.body);
}

/* ─────────────────────────── the trail's menus ─────────────────────────── */

function CrumbMenu({
  label,
  value,
  options,
  onPick,
  now = false,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onPick: (value: string) => void;
  /** the crumb the list is on, in ink */
  now?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);
  const current = options.find((o) => o.value === value)?.label ?? value;
  return (
    <div
      className="ds-sb-crumb"
      ref={boxRef}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        className={`ds-sb-crumb-btn${now ? " now" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${label}: ${current}`}
        onClick={() => setOpen((o) => !o)}
      >
        {current}
        <Icon name="chevD" size={12} />
      </button>
      {open && (
        <div className="ds-sb-menu" role="menu" aria-label={label}>
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              role="menuitemradio"
              aria-checked={o.value === value}
              className="ds-sb-menu-opt"
              onClick={() => {
                onPick(o.value);
                setOpen(false);
              }}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────── the outdoor list ─────────────────────────── */

function OutdoorTable({
  pack,
  view,
  basis,
  onPick,
  onProposal,
  onDrag,
}: {
  pack: DataPack;
  view: SystemView;
  basis: SizingBasis;
  onPick: (model: string) => void;
  onProposal: () => void;
  onDrag: (model: string, transfer: DataTransfer) => void;
}) {
  const n = view.outRows.length;
  const vrfList = n > 0 && view.outRows.every((r) => r.odu.system_type === "vrf");
  return (
    <div className="ds-sb-outdoors-wrap">
      <div className="ds-sb-outdoors-bar">
        {pack.meta.brand && <span className={`ds-ub-brand${view.empty ? "" : " locked"}`}>{brandName(pack, pack.meta.brand)}</span>}
        <span className="ds-sb-outdoors-count">
          {n} {n === 1 ? "outdoor" : "outdoors"}
        </span>
        {view.oduByHand && (
          <button className="ds-sb-btn small" onClick={onProposal}>
            Use the proposal
          </button>
        )}
      </div>
      <div className="ds-sb-outdoors-scroll">
        <table className="ds-sb-outdoors">
          <thead>
            <tr>
              <th>Model</th>
              <th className="num">Capacity</th>
              {/* a VRF outdoor has one main and a joint per branch: what it
                  bounds is how many heads, not ports */}
              <th className="num">{vrfList ? "Heads" : "Ports"}</th>
              <th className="num">Ratio</th>
              <th className="num">Combination</th>
            </tr>
          </thead>
          <tbody>
            {view.outRows.map((r) => {
              const note = r.current
                ? r.proposal
                  ? "On the system, proposed"
                  : "On the system"
                : r.proposal
                  ? "Proposal"
                  : null;
              return (
                <tr
                  key={r.odu.model}
                  className={`${r.current ? "sel" : ""}${r.valid === false ? " off" : ""}`}
                  tabIndex={0}
                  aria-selected={r.current}
                  draggable
                  onClick={() => onPick(r.odu.model)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onPick(r.odu.model);
                    }
                  }}
                  onDragStart={(e) => {
                    if (e.dataTransfer) onDrag(r.odu.model, e.dataTransfer);
                  }}
                >
                  <td>
                    <span className="ds-sb-outdoors-model">{r.odu.model}</span>
                    {note && <span className="ds-sb-outdoors-note">{note}</span>}
                  </td>
                  <td className="num">{kwText(sizingCapacityKw(r.odu, basis))}</td>
                  <td className="num">
                    {r.odu.system_type === "multi"
                      ? (r.odu.ports ?? "—")
                      : r.odu.system_type === "vrf"
                        ? (r.odu.max_idus ?? "—")
                        : 1}
                  </td>
                  <td className="num">{r.ratio == null ? "—" : `${r.ratio}%`}</td>
                  <td className={`num ${r.valid == null ? "quiet" : r.valid ? "ok" : "bad"}`}>
                    {r.valid == null ? "—" : r.valid ? "Valid" : "Fails"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** the head's one line under the name: what the system is, its zones, its
    load and what covers it, the covered part red when short */
function factsLine(v: SystemView): React.ReactNode {
  const parts: React.ReactNode[] = [];
  if (!v.empty) parts.push(KIND_WORD[v.kind]);
  parts.push(`${v.zones.length} ${v.zones.length === 1 ? "zone" : "zones"}`);
  if (v.needKw != null) parts.push(`${v.loadText} load${v.zoned ? " zoned" : ""}`);
  if (!v.empty && v.coverKw != null) {
    /* RED ONLY WHEN IT IS SHORT (the 3570 walk, 10 December 2026: "55.4 of
       35.4 kW covered" read red, as a shortfall reads). More than the load is
       not wrong; a zone short under it is said on its own, in red */
    parts.push(
      <span key="covered" className={v.totalShort ? "bad" : undefined}>
        {v.coveredText} covered
      </span>
    );
    if (v.anyShort && !v.totalShort) {
      parts.push(
        <span key="short" className="bad">
          {zonesShortWord(v.zones.filter((z) => z.short).map((z) => z.name))}
        </span>
      );
    }
  }
  return parts.map((p, i) => (
    <span key={i}>
      {i > 0 && ", "}
      {p}
    </span>
  ));
}

/** THE OUTDOORS AS ROWS (the next flow): the ones that work first, the one
    on the system filled, those that fail folded under them. Pressing a row
    puts it on the system, as the table's did. */
function OutdoorRows({
  view,
  basis,
  onPick,
  onProposal,
}: {
  view: SystemView;
  basis: SizingBasis;
  onPick: (model: string) => void;
  onProposal: () => void;
}) {
  const [showFails, setShowFails] = useState(false);
  const works = view.outRows.filter((r) => r.valid !== false);
  const fails = view.outRows.filter((r) => r.valid === false);
  const row = (r: OutRow) => {
    const takes =
      r.odu.system_type === "multi"
        ? r.odu.ports != null
          ? `${r.odu.ports} ports`
          : null
        : r.odu.system_type === "vrf"
          ? r.odu.max_idus != null
            ? `up to ${r.odu.max_idus} heads`
            : null
          : "1 head";
    const figures = [kwText(sizingCapacityKw(r.odu, basis)), takes, r.ratio == null ? null : `connection ratio ${r.ratio}%`]
      .filter(Boolean)
      .join(", ");
    return (
      <Row
        key={r.odu.model}
        name={r.odu.model}
        line={r.proposal && !r.current ? `${figures}. Proposal` : figures}
        on={r.current}
        onClick={() => onPick(r.odu.model)}
        end={r.valid == null ? undefined : <StateWord tone={r.valid ? "good" : "wrong"}>{r.valid ? "Valid" : "Fails"}</StateWord>}
      />
    );
  };
  return (
    <div className="ds-sb-col">
      <div className="ds-sb-colhead">
        <h3 className="ds-sb-coltitle">Outdoor</h3>
        {view.connectedText && <p className="ds-sb-colsub">Connected {view.connectedText}</p>}
      </div>
      <div className="ds-sb-collist">
        <RowList label="Outdoors">{works.map(row)}</RowList>
        {fails.length > 0 && (
          <>
            <button
              type="button"
              className="ds-sb-colgroup"
              aria-expanded={showFails}
              onClick={() => setShowFails((o) => !o)}
            >
              <Icon name={showFails ? "chevD" : "chevR"} size={16} />
              Combination fails
            </button>
            {showFails && <RowList label="Outdoors that fail">{fails.map(row)}</RowList>}
          </>
        )}
      </div>
      {view.oduByHand && (
        <div className="ds-sb-colfoot">
          <button type="button" className="pt-btn pt-btn--36 pt-btn--second" onClick={onProposal}>
            Use the proposal
          </button>
        </div>
      )}
    </div>
  );
}

/** a placed unit's sizes: its series, the units this system type can take,
    each read as swapping it would leave the design (UnitDetail's Sizes, for
    the next flow's list rows) */
function sizeRows(draft: DesignDocument, pack: DataPack, basis: SizingBasis, view: SystemView, alloc: Allocation) {
  const { sys } = view;
  const zone = view.zones.find((z) => z.zone.id === alloc.roomId) ?? null;
  const current = iduRowOf(pack, alloc.model);
  if (!current) return [];
  const pairFlow = sys.type === "split" || sys.type === "ducted";
  const pool = pairFlow
    ? pack.indoor_units.filter((u) => pack.pair_tables.some((p) => p.idu_model === u.model))
    : sys.type === "vrf"
      ? poolOf(pack, "vrf")
      : multiCapableIdus(pack);
  const beforeOdu = view.odu?.model ?? "";
  return pool
    .filter((u) => u.series === current.series)
    .map((u) => {
      const isCurrent = u.model === alloc.model;
      const r = isCurrent
        ? { doc: draft, ok: true, reason: undefined as string | undefined }
        : swapAllocation(draft, pack, basis, sys.id, alloc.id, u.model);
      const verdict = zone && r.ok ? roomVerdict(r.doc, pack, basis, zone.zone) : null;
      const afterSys = r.doc.systems.find((s) => s.id === sys.id);
      const afterOdu = afterSys ? (allocationsOf(afterSys).find((a) => a.role === "odu")?.model ?? "") : "";
      const combo = afterSys && r.ok ? combinationWord(r.doc, pack, afterSys) : null;
      const fit = !verdict
        ? null
        : verdict.word === "Fits"
          ? "Fits"
          : verdict.word === "Undersized"
            ? "Short"
            : verdict.word === "Oversized"
              ? "Oversized"
              : null;
      return {
        u,
        ok: r.ok,
        reason: r.reason,
        isCurrent,
        fit,
        fails: combo === "Fails",
        oduBecomes: combo === "Valid" && afterOdu !== beforeOdu ? afterOdu : null,
      };
    });
}

/* ─────────────────────── the outdoor, on the right ─────────────────────── */

/** the Outdoor side's right-hand column: the outdoor on the system, what is
    connected to it and its pipework, all read off the pack */
function OutdoorSide({ view, basis, next = false }: { view: SystemView; basis: SizingBasis; next?: boolean }) {
  const odu = view.oduRow;
  if (!odu) {
    return (
      <div className="ds-sb-side-empty">
        <p>No outdoor yet</p>
      </div>
    );
  }
  return (
    <div className="ds-sb-side-scroll">
      <div className="ds-sb-side-head">
        {!next && <span className="ds-sb-side-kind">Outdoor unit</span>}
        <h3 className="ds-sb-side-title">{odu.model}</h3>
        <span className="ds-sb-side-sub">
          {view.oduByHand ? "Picked" : "Proposed"}, combination{" "}
          <span className={view.combination === "Valid" ? "ok" : "bad"}>
            {view.combination === "Valid" ? "valid" : "fails"}
          </span>
        </span>
      </div>
      <dl className="ds-sb-kv">
        <dt>Capacity</dt>
        <dd>{kwText(sizingCapacityKw(odu, basis))}</dd>
        {odu.system_type === "multi" && odu.ports != null && (
          <>
            <dt>Ports</dt>
            <dd className={view.heads.length > odu.ports ? "bad" : ""}>
              {view.heads.length} of {odu.ports}
            </dd>
          </>
        )}
        {view.connectedText && (
          <>
            <dt>Connected</dt>
            <dd>{view.connectedText}</dd>
          </>
        )}
        {view.ratio && (
          <>
            <dt>Connection ratio</dt>
            <dd>{view.ratio.pct}%</dd>
          </>
        )}
        {view.takesText && (
          <>
            <dt>Takes</dt>
            <dd className="bad">{view.takesText}</dd>
          </>
        )}
        {view.supplyText && (
          <>
            <dt>Supply</dt>
            <dd>{view.supplyText}</dd>
          </>
        )}
        {view.pipeText && (
          <>
            <dt>Pipe</dt>
            <dd>{view.pipeText}</dd>
          </>
        )}
        {view.jointsText && (
          <>
            {/* joints, headers and branch boxes: the fittings the tree needs */}
            <dt>Fittings</dt>
            <dd>{view.jointsText}</dd>
          </>
        )}
        {view.limitsText && (
          <>
            <dt>Limits</dt>
            <dd>{view.limitsText}</dd>
          </>
        )}
        <dt>Drawn</dt>
        <dd className={view.drawnText === "Not yet" ? "quiet" : ""}>{view.drawnText}</dd>
        {view.refrigerantText && (
          <>
            <dt>Refrigerant</dt>
            <dd>{view.refrigerantText}</dd>
          </>
        )}
      </dl>
    </div>
  );
}

/* ─────────────────────────── a zone's standing ─────────────────────────── */

/** how a zone stands, for the zone's own popup: the units of each system that
    claims it (a system's band unit feeds every zone it has), and the zone's
    word — read off the same view the editor draws, so the popup and the
    zone's card in the editor can never say two things */
export function zoneStanding(
  doc: DesignDocument,
  pack: DataPack,
  basis: SizingBasis,
  zoneId: string
): { systems: { sys: DesignSystem; models: string[] }[]; word: Word } | null {
  const claims = doc.systems.filter((s) => zoneIdsOf(s).includes(zoneId));
  if (!claims.length) return null;
  const views = claims.map((s) => readSystem(doc, pack, basis, s));
  const systems = views.map((v) => {
    const z = v.zones.find((x) => x.zone.id === zoneId);
    const mine = z ? z.lines.filter((l) => l.mine).map((l) => l.alloc.model) : [];
    return { sys: v.sys, models: mine.length ? mine : v.bandUnits.map((a) => a.model) };
  });
  const first = views[0].zones.find((x) => x.zone.id === zoneId);
  return { systems, word: first ? first.word : { text: "", tone: "quiet" } };
}

/* A ZONE'S POPUP IS ABOUT THE ZONE (Isaac, 2026-09-23). What serves it is
   one line with the word its card in the editor says, and the way in is
   that system's editor, open on this zone. It offered "Build systems",
   which opened whichever system's card was open in the panel and forgot
   the zone it came from. */
export function ZoneStanding({
  doc,
  pack,
  zoneId,
  onEditSystem,
}: {
  doc: DesignDocument;
  pack: DataPack;
  zoneId: string;
  onEditSystem: (systemId: string, zoneId: string) => void;
}) {
  const standing = zoneStanding(doc, pack, doc.settings.sizingBasis, zoneId);
  if (!standing) {
    return (
      <div className="ds-sb-roomunits">
        <p className="ds-sb-facts">No system yet</p>
      </div>
    );
  }
  const { systems, word } = standing;
  return (
    <div className="ds-sb-roomunits">
      <p className="ds-sb-roomunits-line">
        {systems.map((g, i) => (
          <span key={g.sys.id} className="ds-sb-roomunits-sys">
            <b>{g.models.length ? g.models.join(", ") : "No unit yet"}</b> on {g.sys.name}
            {i === systems.length - 1 && word.text && (
              <>
                , <span className={`ds-sb-word ${word.tone}`}>{word.text}</span>
              </>
            )}
          </span>
        ))}
      </p>
      <div className="ds-sb-roomunits-acts">
        {systems.map((g) => (
          <button key={g.sys.id} type="button" className="ds-sb-btn" onClick={() => onEditSystem(g.sys.id, zoneId)}>
            Edit {g.sys.name}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ─────────────────────────── the piping rail ─────────────────────────── */

function readPayload(e: React.DragEvent): DragPayload | null {
  const raw = e.dataTransfer?.getData(DRAG_TYPE);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as DragPayload;
  } catch {
    return null;
  }
}

/** Enter and Space press a drawn control the way a click does */
const pressKeys = (fn: () => void) => (e: React.KeyboardEvent) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    fn();
  }
};

/* THE GUTTER. A split or a multi is a star: every head has its own line pair
   back to the outdoor, so each zone has its own line down the gutter, turning
   into its card — the first zone's innermost, so no two cross. A VRF is one
   shared line with a joint per branch, and a unit on the band feeds its
   zones by air, the same trunk dashed. Lines are drawn row by row: a line
   passes down a row it is not for, and turns into the card of the row it is. */
const GUT_OFF = 14;
const GUT_SP = 12;
/* A STAR OF MANY ZONES CLOSES UP. A line a zone at 12 apart took 222 of the
   rail's 300 on a 14-zone multi and left its zones' names no room at all
   (the 3570 walk, 10 December 2026: "cuts zone names down to 2 letters").
   Past four zones the lines draw closer, never under 4 apart (a 2 line and
   its gap), so the gutter holds near 72 and the cards keep their names. */
const GUT_MAX = 72;
const GUT_MIN_SP = 4;
/** the space between a star's lines, for this many zones */
export const gutterSpacing = (n: number): number =>
  Math.max(GUT_MIN_SP, Math.min(GUT_SP, (GUT_MAX - GUT_OFF - 8) / Math.max(1, n)));
const GUT_TRUNK = 40;

interface PipeTone {
  /** in the system's colour: a unit of this system is on the end of it */
  on: boolean;
  bad?: boolean;
  /** air off the band, not refrigerant */
  air?: boolean;
}
const pipeClass = (t: PipeTone): string => `${t.on ? " on" : ""}${t.bad ? " bad" : ""}${t.air ? " air" : ""}`;

function PipingRail({
  draft,
  pack,
  view,
  selected,
  headType,
  aimedZoneId,
  outdoorOn,
  dragging,
  onAimZone,
  addZoneOpen,
  onSelect,
  onDropHead,
  onDropBand,
  onDropOutdoor,
  onDropSlot,
  onRemoveZone,
  onOutdoor,
  onAddZone,
  onCloseAddZone,
  onClaim,
  another = null,
  onAnother,
  ticks = null,
  onTicks,
  onJoin,
  next = false,
}: {
  draft: DesignDocument;
  pack: DataPack;
  view: SystemView;
  selected: string | null;
  /** what the list beside the rail is offering — the band is only drawn
      when that could serve the whole system */
  headType: FormFactor | null;
  /** the zone the list's Add button puts a unit in */
  aimedZoneId: string | null;
  /** the list is on its Outdoor side */
  outdoorOn: boolean;
  dragging: "head" | "outdoor" | null;
  onAimZone: (zoneId: string) => void;
  addZoneOpen: boolean;
  onSelect: (allocationId: string | null) => void;
  onDropHead: (zoneId: string, iduModel: string) => void;
  onDropBand: (iduModel: string) => void;
  onDropOutdoor: (oduModel: string) => void;
  onDropSlot: (zone: ZoneView, iduModel: string) => void;
  onRemoveZone: (zoneId: string) => void;
  onOutdoor: () => void;
  onAddZone: () => void;
  onCloseAddZone: () => void;
  onClaim: (zoneId: string) => void;
  /** the zone whose Add adds a second unit, where Add would swap its unit */
  another?: string | null;
  /** Add another unit pressed on the aimed zone's card (the next flow) */
  onAnother?: (zoneId: string) => void;
  /** Combine is on: the zones ticked, in order; null while it is off */
  ticks?: readonly string[] | null;
  /** Combine zones pressed ([]), a tick changed, or Cancel (null) */
  onTicks?: (ticks: string[] | null) => void;
  onJoin?: () => void;
  /** the next flow's pop-up: nothing is dragged (a unit goes in with Add,
      the outdoor with its row), and the outdoor card leads with its model */
  next?: boolean;
}) {
  const { sys } = view;
  /* which target is lit: entered and left are counted per target, because a
     drag over a card's words leaves the card's box without leaving the card.
     The count lives on the target element for the length of the gesture —
     it is the element's own, and nothing else reads it */
  const [over, setOver] = useState<string | null>(null);
  const targetProps = (key: string, onPayload: (p: DragPayload) => void) => next ? {} : ({
    onDragEnter: (e: React.DragEvent) => {
      e.preventDefault();
      const n = Number(e.currentTarget.getAttribute("data-over") ?? "0") + 1;
      e.currentTarget.setAttribute("data-over", String(n));
      if (n === 1) setOver(key);
    },
    onDragLeave: (e: React.DragEvent) => {
      const n = Number(e.currentTarget.getAttribute("data-over") ?? "1") - 1;
      if (n <= 0) {
        e.currentTarget.removeAttribute("data-over");
        setOver((o) => (o === key ? null : o));
      } else {
        e.currentTarget.setAttribute("data-over", String(n));
      }
    },
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      e.currentTarget.removeAttribute("data-over");
      setOver(null);
      const payload = readPayload(e);
      if (payload) onPayload(payload);
    },
  });
  const headOnly = (fn: (iduModel: string) => void) => (p: DragPayload) => {
    if ("iduModel" in p) fn(p.iduModel);
  };

  const band = view.bandUnits[0] ?? null;
  /* the band is drawn when it holds a unit, or when the list is offering one
     that could go in it — an empty Whole system box beside a multi of wall
     heads is a drop target for something nobody is holding */
  const wholeSystemType = headType === "ducted" || headType === "bulkhead";
  const showBand = Boolean(band) || (!next && wholeSystemType);
  /* Add zone is there only while there is a zone to add: one without a
     system, or one another system has (Isaac, 2026-09-23). With every zone
     on this system it would open on a list of nothing. */
  const toAdd = zonesToAdd(draft, sys.id);
  const canAdd = toAdd.length > 0;
  const free = toAdd.filter((z) => z.sharedWith.length === 0);
  const taken = toAdd.filter((z) => z.sharedWith.length > 0);
  /* Combine zones is there while the system has two zones to make one; on,
     each zone has a tick in place of its cross, the card a click to tick it */
  const zoneIds = view.zones.map((z) => z.zone.id);
  const canCombine = next && !!onTicks && zoneIds.length >= 2;
  const ticked = ticks ? ticks.filter((id) => zoneIds.includes(id)) : null;
  const joinable = !!ticked && ticked.length >= 2 && canJoin(draft, ticked);
  const refused = ticked ? joinRefusal(draft, ticked) : null;
  const tickZone = (id: string) =>
    ticked && onTicks?.(ticked.includes(id) ? ticked.filter((x) => x !== id) : [...ticked, id]);
  const tickBox = (id: string, name: string) =>
    ticked ? (
      <span className="ds-sb-tick">
        <Tick checked={ticked.includes(id)} onChange={() => tickZone(id)} label={<span className="sr-only">{name}</span>} />
      </span>
    ) : null;
  const oduModel = view.odu?.model ?? "";
  const valid = view.combination === "Valid";

  const addZoneBox = useRef<HTMLDivElement>(null);
  const addZoneBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!addZoneOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (addZoneBox.current?.contains(t) || addZoneBtn.current?.contains(t)) return;
      onCloseAddZone();
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [addZoneOpen, onCloseAddZone]);

  /* the outdoor's ports, for a multi: how many of them its heads take, red
     when there are more heads than ports; before an outdoor, how many the
     zones will want */
  const multi = view.oduRow ? view.oduRow.system_type === "multi" : view.family === "multi";
  const heads = view.heads.filter((a) => a.serves !== "system").length;
  const ports = view.oduRow?.ports ?? null;
  const portsText = !multi
    ? view.oduRow
      ? kwText(sizingCapacityKw(view.oduRow, draft.settings.sizingBasis))
      : null
    : ports != null
      ? `${heads} of ${ports} ports`
      : `Needs ${Math.max(heads, view.zones.length)} ports`;
  const portsBad = multi && ports != null && heads > ports;

  const vrf = view.oduRow ? view.oduRow.system_type === "vrf" : view.family === "vrf";
  const trunk = Boolean(band) || vrf;
  const zoneTone = (z: ZoneView): PipeTone => ({ on: z.lines.some((l) => l.mine), bad: z.cant, air: Boolean(band) });
  const trunkTone: PipeTone = band ? { on: true, air: true } : { on: Boolean(view.odu) };
  const note = band
    ? "Ducted to each zone"
    : vrf
      ? view.vrfTree?.method === "branch-box"
        ? view.vrfTree.fittings.filter((f) => f.kind === "box").length > 1
          ? "A joint to each branch box, a pipe per head"
          : "One line to the branch box, a pipe per head"
        : view.vrfTree?.method === "mixed"
          ? "Joints, and a branch box for its heads"
          : "One shared line, a joint per branch"
      : multi
        ? "One line pair per port"
        : "One line pair";

  /* drawn in SVG, a row at a time: a line's ends are the row's top, middle
     and bottom, which only percentages know */
  const vline = (key: string, x: number, span: "full" | "top" | "bottom", tone: PipeTone) => (
    <line
      key={key}
      className={`ds-sb-pipe v${pipeClass(tone)}`}
      x1={x}
      x2={x}
      y1={span === "bottom" ? "50%" : 0}
      y2={span === "top" ? "50%" : "100%"}
    />
  );
  const hline = (key: string, x: number, tone: PipeTone) => (
    <line key={key} className={`ds-sb-pipe h${pipeClass(tone)}`} x1={x} x2={gutter} y1="50%" y2="50%" />
  );
  const pipes = (lines: React.ReactNode[]) => (
    <svg className="ds-sb-pipes" width={gutter} aria-hidden="true">
      {lines}
    </svg>
  );
  /* a row the lines only pass: the band waiting empty, a unit with no zone,
     the drop between the outdoor and the first zone */
  const passing = (): React.ReactNode[] =>
    trunk ? [vline("trunk", GUT_OFF, "full", trunkTone)] : view.zones.map((z, k) => vline(z.zone.id, xOf(k), "full", zoneTone(z)));
  /* THE RAIL FOLLOWS THE DRAWING (Isaac, 2026-09-29). A VRF's marks come
     from its sized tree — the plan's once the pipework reaches every head,
     else the zones in order — never from the list. Drawn, the rows run in
     the pipework's own order (depth first from the outdoor), so the heads on
     one box or one joint sit together; each fitting is marked on the first
     row whose head hangs off it, and a joint that only feeds other fittings
     (the one before two boxes) on the first row beneath it. */
  const tree = vrf && !band ? view.vrfTree : null;
  const parentOf = new Map((tree?.sections ?? []).map((s) => [s.to, s.from]));
  const fittingOf = new Map((tree?.fittings ?? []).map((f) => [f.nodeId, f]));
  const zoneHeads = (z: ZoneView) => view.heads.filter((a) => a.roomId === z.zone.id);
  const rows: ZoneView[] = (() => {
    if (!tree?.drawn) return view.zones;
    const kids = new Map<string, string[]>();
    for (const s of tree.sections) kids.set(s.from, [...(kids.get(s.from) ?? []), s.to]);
    const tos = new Set(tree.sections.map((s) => s.to));
    const root = tree.sections.find((s) => !tos.has(s.from))?.from;
    const rank = new Map<string, number>();
    const seen = new Set<string>();
    /* a joint's own heads first, then what carries on down the trunk: the
       head off the joint before a box sits at the joint, not under the box
       (Isaac, 2026-09-29, walk C) */
    const headIds = new Set(view.heads.map((a) => a.id));
    const isHead = (id: string) => headIds.has(id);
    const walk = (id: string) => {
      if (seen.has(id)) return;
      seen.add(id);
      rank.set(id, rank.size);
      const ks = [...(kids.get(id) ?? [])].sort((a, b) => Number(isHead(b)) - Number(isHead(a)));
      for (const k of ks) walk(k);
    };
    if (root) walk(root);
    const first = (z: ZoneView) => Math.min(...zoneHeads(z).map((a) => rank.get(a.id) ?? Infinity), Infinity);
    return [...view.zones].sort((a, b) => first(a) - first(b));
  })();
  /* ONE UNIT, SEVERAL ROOMS (Isaac, 2026-10-28). A unit given a group of the
     system's rooms is one row, where its own room would be, its rooms held
     under it: one line from the outdoor to it, air from it to each room */
  const groupOf = new Map<string, Allocation>();
  for (const a of view.heads) {
    const served = roomsServed(a);
    if (served.length > 1) for (const r of served) if (!groupOf.has(r)) groupOf.set(r, a);
  }
  const railRows: { z: ZoneView; group: { unit: Allocation; zones: ZoneView[] } | null }[] = [];
  const grouped = new Set<string>();
  for (const z of rows) {
    const unit = groupOf.get(z.zone.id);
    if (!unit) {
      railRows.push({ z, group: null });
      continue;
    }
    if (grouped.has(unit.id)) continue;
    grouped.add(unit.id);
    const zones = roomsServed(unit)
      .map((id) => view.zones.find((x) => x.zone.id === id))
      .filter((x): x is ZoneView => x != null);
    railRows.push({ z: zones[0] ?? z, group: { unit, zones } });
  }
  /* the air each ducted unit sends its rooms, and the outlets that carry it
     (airflow.ts): under a band unit or a group, a room says its L/s */
  const airs = systemAir(draft, pack, sys);
  const airIn = (unitId: string, roomId: string): RoomAir | null =>
    airs.find((u) => u.unit.id === unitId)?.rooms.find((r) => r.roomId === roomId) ?? null;
  const airText = (r: RoomAir | null): string | null => (r ? `${Math.round(r.ls)} L/s, ${outletsText(r)}` : null);
  const n = railRows.length;
  const sp = gutterSpacing(n);
  const gutter = trunk ? GUT_TRUNK : GUT_OFF + Math.max(1, n) * sp + 8;
  const xOf = (k: number) => GUT_OFF + (n - 1 - k) * sp;
  /* the fitting a VRF zone's heads hang off: a joint, header or branch box */
  const zoneFitting = (z: ZoneView) => {
    if (!tree) return null;
    for (const a of zoneHeads(z)) {
      const f = fittingOf.get(headSection(tree, a.id)?.from ?? "");
      if (f) return f;
    }
    return null;
  };
  /* the fittings above a zone's own, nearest first: the joint before a box */
  const upstreamOf = (z: ZoneView) => {
    const out: NonNullable<ReturnType<typeof zoneFitting>>[] = [];
    let at = parentOf.get(zoneFitting(z)?.nodeId ?? "");
    while (at) {
      const f = fittingOf.get(at);
      if (f) out.push(f);
      at = parentOf.get(at);
    }
    return out;
  };
  const markedAt = new Map<string, number>();
  railRows.forEach(({ z }, i) => {
    for (const f of [zoneFitting(z), ...upstreamOf(z)])
      if (f && !markedAt.has(f.nodeId)) markedAt.set(f.nodeId, i);
  });
  /* a zone's row: the lines of the zones below pass it, its own turns in */
  const zonePipes = (z: ZoneView, i: number): React.ReactNode[] => {
    if (trunk) {
      return [
        vline("trunk", GUT_OFF, i < n - 1 ? "full" : "top", trunkTone),
        hline("branch", GUT_OFF, zoneTone(z)),
        ...(() => {
          if (!tree) return [];
          const own = zoneFitting(z);
          /* the fittings first reached at this row: its heads' own on the
             branch, any above it higher up the trunk */
          const here = [own, ...upstreamOf(z)].filter(
            (f): f is NonNullable<typeof own> => f != null && markedAt.get(f.nodeId) === i
          );
          /* its own fitting on the branch line; those above it stack up the trunk */
          let above = 0;
          return here.map((f) => {
            /* counted before it is read, as `++above` in the ternary did —
               but as a statement: React Compiler 1.0 cannot lower an update
               to a variable this closure captures, and refuses the rail */
            if (f !== own) above = above + 1;
            const y = f === own ? "50%" : `${Math.max(8, 50 - 22 * above)}%`;
            return f.kind === "box" ? (
              <rect key={f.nodeId} className="ds-sb-box" x={GUT_OFF - 7} y={y} width={14} height={10} rx={2} transform="translate(0 -5)">
                {f.part && <title>{f.part}</title>}
              </rect>
            ) : (
              <rect
                key={f.nodeId}
                className="ds-sb-joint"
                x={GUT_OFF - (f.kind === "header" ? 7 : 4)}
                y={y}
                width={f.kind === "header" ? 14 : 8}
                height={8}
                rx={2}
                transform="translate(0 -4)"
              >
                {f.part && <title>{f.part}</title>}
              </rect>
            );
          });
        })(),
      ];
    }
    return [
      ...railRows.slice(i + 1).map(({ z: below }, j) => vline(below.zone.id, xOf(i + 1 + j), "full", zoneTone(below))),
      vline(z.zone.id, xOf(i), "top", zoneTone(z)),
      hline("elbow", xOf(i), zoneTone(z)),
    ];
  };

  const describe = `Schematic of ${sys.name}: ${
    view.odu ? `${oduModel} above` : "no outdoor yet, above"
  } ${view.zones.length} ${view.zones.length === 1 ? "zone" : "zones"}${band ? `, ${band.model} on the band` : ""}`;

  return (
    <section
      className={`ds-sb-rail${dragging ? ` dragging ${dragging}` : ""}`}
      aria-label={describe}
      style={{ "--sys": sys.colour } as React.CSSProperties}
    >
      <div className="ds-sb-rail-head">
        <h3 className="ds-sb-rail-title">Piping</h3>
        <span className="ds-sb-rail-note">{note}</span>
      </div>
      <div className="ds-sb-rail-scroll" onClick={() => onSelect(null)}>
        {/* the outdoor: dashed until something lands; pressing it turns the
            list to Outdoor, and an outdoor dragged from there lands on it */}
        <div
          className={`ds-sb-out${view.odu ? "" : " empty"}${outdoorOn ? " on" : ""}${over === "outdoor" ? " over" : ""}${
            view.odu && !valid ? " fails" : ""
          }`}
          role="button"
          tabIndex={0}
          aria-label={view.odu ? `Outdoor ${oduModel}` : "Outdoor"}
          aria-pressed={outdoorOn}
          onClick={(e) => {
            e.stopPropagation();
            onOutdoor();
          }}
          onKeyDown={pressKeys(onOutdoor)}
          {...targetProps("outdoor", (p) => {
            if ("oduModel" in p) onDropOutdoor(p.oduModel);
          })}
        >
          {next ? (
            /* law 10: the model is the card's title, what it is goes under it */
            <>
              <span className="ds-sb-out-top">
                <span className="ds-sb-out-model">{view.odu ? oduModel : "No outdoor yet"}</span>
                {portsText && <span className={`ds-sb-out-ports${portsBad ? " bad" : ""}`}>{portsText}</span>}
              </span>
              <span className="ds-sb-out-kind">Outdoor</span>
            </>
          ) : (
            <>
              <span className="ds-sb-out-top">
                <span className="ds-sb-out-label">Outdoor</span>
                {portsText && <span className={`ds-sb-out-ports${portsBad ? " bad" : ""}`}>{portsText}</span>}
              </span>
              <span className="ds-sb-out-model">{view.odu ? oduModel : "No outdoor yet"}</span>
            </>
          )}
          {view.odu && (
            <span className={`ds-sb-state ${valid ? "ok" : "bad"}`}>
              {`${view.oduByHand ? "Picked" : "Proposed"}, combination ${valid ? "valid" : "fails"}`}
            </span>
          )}
        </div>

        {/* the band: a unit dropped here serves the whole system */}
        {showBand && (
          <div className="ds-sb-row" style={{ paddingLeft: gutter }}>
            {pipes(
              band
                ? [
                    vline("feed", GUT_OFF, "top", { on: Boolean(view.odu) }),
                    hline("in", GUT_OFF, { on: Boolean(view.odu) }),
                    vline("air", GUT_OFF, "bottom", trunkTone),
                  ]
                : passing()
            )}
            <div
              className={`ds-sb-band${band ? "" : " empty"}${over === "band" ? " over" : ""}${
                band && selected === band.id ? " sel" : ""
              }`}
              {...targetProps("band", headOnly(onDropBand))}
            >
              {band ? (
                <button
                  type="button"
                  className="ds-sb-band-btn"
                  aria-label={`${band.model}, serves the whole system`}
                  aria-pressed={selected === band.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect(band.id);
                  }}
                >
                  <span className="ds-sb-band-model">{band.model}</span>
                  <span className="ds-sb-band-facts">
                    {[
                      kwText(kwOf(pack, band.model, draft.settings.sizingBasis)),
                      iduRowOf(pack, band.model)?.airflow_ls != null ? `${iduRowOf(pack, band.model)!.airflow_ls} L/s` : null,
                      view.bandPipe ? `${view.bandPipe} mm` : null,
                      "serves the whole system",
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </button>
              ) : (
                <span className="ds-sb-band-word">Whole system</span>
              )}
            </div>
          </div>
        )}

        {/* heads with no zone of this system: waiting above the zones */}
        {view.strays.map((a) => (
          <div key={a.id} className="ds-sb-row" style={{ paddingLeft: gutter }}>
            {pipes(passing())}
            <button
              type="button"
              className={`ds-sb-stray${selected === a.id ? " sel" : ""}`}
              aria-label={`${a.model}, no zone`}
              aria-pressed={selected === a.id}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(a.id);
              }}
            >
              <span className="ds-sb-stray-model">{a.model}</span>
              <span className="ds-sb-stray-word">No zone</span>
            </button>
          </div>
        ))}

        {n > 0 && (
          <div className="ds-sb-feed">{pipes(passing())}</div>
        )}

        {railRows.map(({ z, group }, i) => {
          const key = `zone:${z.zone.id}`;
          const aimed = z.zone.id === aimedZoneId;
          if (group) {
            const { unit, zones } = group;
            const row = iduRowOf(pack, unit.model);
            const unitKw = kwOf(pack, unit.model, draft.settings.sizingBasis);
            const loads = zones.map((m) => m.loadKw);
            const summed = loads.some((l) => l != null) ? loads.reduce<number>((t, l) => t + (l ?? 0), 0) : null;
            /* judged as one: the unit against its rooms' loads together, at
               less when it is zoned (zoning.ts) */
            const groupLoad = summed == null ? null : needOf(summed, unitDiversity(pack, view.sys, unit));
            const word: Word =
              unitKw == null || groupLoad == null || groupLoad <= 0
                ? { text: kwText(unitKw), tone: "quiet" }
                : coversLoad(unitKw, groupLoad)
                  ? { text: `Covered, ${unitKw.toFixed(1)} of ${groupLoad.toFixed(1)} kW`, tone: "ok" }
                  : { text: `${shortKw(groupLoad, unitKw).toFixed(1)} kW short`, tone: "bad" };
            const isSel = selected === unit.id;
            const pipe = z.pipe;
            return (
              <div key={`group:${unit.id}`} className="ds-sb-row" style={{ paddingLeft: gutter }}>
                {pipes(zonePipes(z, i))}
                <div
                  className={`ds-sb-group${isSel ? " sel" : ""}${over === key ? " over" : ""}`}
                  {...targetProps(key, headOnly((m) => onDropHead(z.zone.id, m)))}
                >
                  <button
                    type="button"
                    className="ds-sb-group-head"
                    aria-label={`${unit.model}, serves ${roomsLabel(zones.map((m) => m.name))}`}
                    aria-pressed={isSel}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(unit.id);
                    }}
                  >
                    <span className="ds-sb-zone-line">
                      <span className="ds-sb-group-model">
                        <Fade>{unit.model}</Fade>
                      </span>
                      <span className="ds-sb-zone-kw">{kwText(unitKw)}</span>
                    </span>
                    <span className="ds-sb-zone-line">
                      <span className="ds-sb-group-facts">
                        <Fade>
                          {[row?.airflow_ls != null ? `${row.airflow_ls} L/s` : null, roomsLabel(zones.map((m) => m.name))]
                            .filter(Boolean)
                            .join(", ")}
                        </Fade>
                      </span>
                      {pipe && <span className="ds-sb-zone-pipe">{pipe}</span>}
                    </span>
                  </button>
                  <div className="ds-sb-group-rooms">
                    {/* the air from the unit to its rooms, dashed as the band's is */}
                    <svg className="ds-sb-group-air" aria-hidden="true">
                      <line className="ds-sb-pipe on air" x1={1} y1={0} x2={1} y2="100%" />
                    </svg>
                    {zones.map((m) => {
                      const air = airText(airIn(unit.id, m.zone.id));
                      return (
                        <div key={m.zone.id} className={`ds-sb-group-room${ticked?.includes(m.zone.id) ? " ticked" : ""}`}>
                          <span className={`ds-sb-zone-line${ticked ? " ticking" : ""}`}>
                            {tickBox(m.zone.id, m.name)}
                            <span className="ds-sb-zone-name">{m.name}</span>
                            <span className="ds-sb-zone-pipe">{kwText(m.loadKw)}</span>
                          </span>
                          {air && <span className="ds-sb-zone-air">{air}</span>}
                          {!ticked && (
                            <button
                              type="button"
                              className="ds-sb-zone-x"
                              aria-label={`Clear ${m.name} from ${sys.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onRemoveZone(m.zone.id);
                              }}
                            >
                              <Icon name="x" size={12} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <span className="ds-sb-zone-line foot">
                    <span className={`ds-sb-state ${word.tone}`}>{word.text}</span>
                  </span>
                </div>
              </div>
            );
          }
          return (
            <div key={z.zone.id} className="ds-sb-row" style={{ paddingLeft: gutter }}>
              {pipes(zonePipes(z, i))}
              <div
                className={`ds-sb-zone${over === key ? " over" : ""}${z.cant ? " cant" : ""}${z.short ? " short" : ""}${
                  aimed && !ticked ? " aimed" : ""
                }${ticked?.includes(z.zone.id) ? " ticked" : ""}`}
                {...targetProps(key, headOnly((m) => onDropHead(z.zone.id, m)))}
              >
                {/* the card is the aim: under its words, so a click anywhere
                    on it chooses where the list's Add puts the next unit.
                    Not "Add to <zone>": that is the list's button, which
                    performs the add */}
                {ticked ? (
                  /* ticking: the whole card ticks it, the tick is its name */
                  <button
                    type="button"
                    className="ds-sb-zone-aim"
                    tabIndex={-1}
                    aria-hidden="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      tickZone(z.zone.id);
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className="ds-sb-zone-aim"
                    aria-label={`Put the next unit in ${z.name}`}
                    aria-pressed={aimed}
                    onClick={(e) => {
                      e.stopPropagation();
                      onAimZone(z.zone.id);
                    }}
                  />
                )}
                <span className={`ds-sb-zone-top${ticked ? " ticking" : ""}`}>
                  {tickBox(z.zone.id, z.name)}
                  <span className="ds-sb-zone-name">{z.name}</span>
                  <span className="ds-sb-zone-need">{z.loadKw != null ? `${z.loadKw.toFixed(1)} kW` : "No load yet"}</span>
                </span>
                {/* a unit a line: its model, and its kW at the right */}
                {z.lines.map((line) => {
                  const isSel = line.mine && selected === line.alloc.id;
                  return (
                    <span key={line.alloc.id} className="ds-sb-zone-line">
                      {line.mine ? (
                        <button
                          type="button"
                          className={`ds-sb-head-model${isSel ? " sel" : ""}`}
                          aria-label={`${line.alloc.model} in ${z.name}`}
                          aria-pressed={isSel}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelect(line.alloc.id);
                          }}
                        >
                          <Fade>{line.alloc.model}</Fade>
                        </button>
                      ) : (
                        <span className="ds-sb-head-model other">
                          <span className="ds-sb-head-dot" style={{ background: line.sys.colour }} aria-hidden="true" />
                          <Fade>{line.alloc.model}</Fade>
                        </span>
                      )}
                      <span className="ds-sb-zone-kw">{kwText(line.kw)}</span>
                    </span>
                  );
                })}
                {/* then the zone's word, and the pipe size of its last unit at
                    the right: a split's from its pair, a multi head's its own
                    connection */}
                {z.lines.length > 0 && (
                  <span className="ds-sb-zone-line foot">
                    <span className={`ds-sb-state ${z.word.tone}${z.cant ? " wrap" : ""}`}>{z.word.text}</span>
                    {z.pipe && !z.cant && <span className="ds-sb-zone-pipe">{z.pipe}</span>}
                  </span>
                )}
                {z.lines.length === 0 && (
                  <span className="ds-sb-zone-line">
                    {/* a zone the band feeds has its unit, the one above, and
                        says the air it gets and the outlets that carry it */}
                    <span className="ds-sb-zone-none">
                      {band ? (airText(airIn(band.id, z.zone.id)) ?? band.model) : "No unit yet"}
                    </span>
                    {z.word.text && <span className={`ds-sb-state ${z.word.tone}`}>{z.word.text}</span>}
                  </span>
                )}
                {z.slot && !next && (
                  <span
                    className={`ds-sb-slot${over === `slot:${z.zone.id}` ? " over" : ""}`}
                    {...targetProps(`slot:${z.zone.id}`, headOnly((m) => onDropSlot(z, m)))}
                  >
                    {z.slot === "split" ? "Add another split" : "Add another unit"}
                  </span>
                )}
                {/* the next flow: the aimed zone's Add swaps its unit, so a
                    second unit is asked for here */}
                {next && onAnother && aimed && !ticked && another !== z.zone.id && z.lines.some((l) => l.mine) && (
                  <button
                    type="button"
                    className="ds-sb-slot"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAnother(z.zone.id);
                    }}
                  >
                    {view.kind === "split" ? "Add another split" : "Add another unit"}
                  </button>
                )}
                {!ticked && (
                  <button
                    type="button"
                    className="ds-sb-zone-x"
                    aria-label={`Clear ${z.name} from ${sys.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveZone(z.zone.id);
                    }}
                  >
                    <Icon name="x" size={12} />
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {/* Add zone claims another of the plan's zones. It is not a zone, so
            no line runs into it. Combine zones goes under it; while it is
            on, Combine and Cancel take the place of both */}
        {ticked ? (
          <div className="ds-sb-addwrap two" style={{ paddingLeft: gutter }}>
            {refused && <span className="ds-sb-state bad wrap">{refused}</span>}
            <button type="button" className="pt-btn pt-btn--36 pt-btn--main" disabled={!joinable} onClick={onJoin}>
              <span className="pt-btn__word">{ticked.length >= 2 ? `Combine ${ticked.length} zones` : "Combine"}</span>
            </button>
            <button type="button" className="pt-btn pt-btn--36 pt-btn--second" onClick={() => onTicks?.(null)}>
              <span className="pt-btn__word">Done</span>
            </button>
          </div>
        ) : (canAdd || canCombine) && (
          <div className={`ds-sb-addwrap${canAdd && canCombine ? " two" : ""}`} style={{ paddingLeft: gutter }}>
            {canAdd && (
              <div className="ds-sb-addone">
                <button
                  ref={addZoneBtn}
                  type="button"
                  className={`ds-sb-add${addZoneOpen ? " on" : ""}`}
                  aria-haspopup="dialog"
                  aria-expanded={addZoneOpen}
                  onClick={(e) => {
                    e.stopPropagation();
                    onAddZone();
                  }}
                >
                  <Icon name="plus" size={12} />
                  Add zone
                </button>
                {addZoneOpen && (
                  <div
                    ref={addZoneBox}
                    className="ds-sb-addzone"
                    role="dialog"
                    aria-label="Add zone"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {free.length > 0 && <p className="ds-sb-addzone-label">Without a system</p>}
                    {free.map(({ zone }) => (
                      <button key={zone.id} type="button" className="ds-sb-addzone-opt" onClick={() => onClaim(zone.id)}>
                        <span className="ds-sb-dot unclaimed" />
                        <span className="ds-sb-addzone-name">{zoneName(zone)}</span>
                        <span className="ds-sb-addzone-load">{kwText(roomLoadKw(draft, zone))}</span>
                      </button>
                    ))}
                    {taken.length > 0 && <p className="ds-sb-addzone-label">On another system</p>}
                    {taken.map(({ zone, sharedWith }) => (
                      <button key={zone.id} type="button" className="ds-sb-addzone-opt" onClick={() => onClaim(zone.id)}>
                        <span className="ds-sb-dot" style={{ background: sharedWith[0].colour }} />
                        <span className="ds-sb-addzone-name">
                          {zoneName(zone)}
                          <span className="ds-sb-addzone-sub">{sharedWith.map((s) => s.name).join(", ")}</span>
                        </span>
                        <span className="ds-sb-addzone-load">{kwText(roomLoadKw(draft, zone))}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {canCombine && (
              <button
                type="button"
                className="ds-sb-add"
                onClick={(e) => {
                  e.stopPropagation();
                  onTicks?.([]);
                }}
              >
                Combine zones
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/* ─────────────────────────── a head's detail ─────────────────────────── */

const ZONE_CONTROLS: [ZoneControl, string][] = [
  ["off", "Off"],
  ["on_off", "On/off"],
  ["temperature", "Temperature"],
];

/* ZONING on an open ducted unit (zoning.ts; Isaac, 2026-10-28: "build in
   some zone dampers. And controllers and sensors"): Off, On/off or
   Temperature; the zones its rooms make, a zone opened to tick which rooms
   share it; the kit the brand's pack gives for that many zones; wireless or
   wired sensors; and the zone that takes the spill */
function ZoningPanel({
  draft,
  pack,
  sys,
  alloc,
  onChange,
  next = false,
}: {
  draft: DesignDocument;
  pack: DataPack;
  sys: DesignSystem;
  alloc: Allocation;
  onChange: (next: DesignDocument | null, error?: string) => void;
  /** the next flow: the switch is under Head type, not here */
  next?: boolean;
}) {
  const [openZone, setOpenZone] = useState<string | null>(null);
  const air = unitAir(draft, pack, sys, alloc);
  if (!air || air.rooms.length === 0) return null;
  const z = zoningOf(sys, alloc.id);
  const zones = zonesOf(air, z);
  const kit = zoneKit(pack, z, zones);
  const set = (change: Partial<UnitZoning>) => onChange(setZoning(draft, sys.id, alloc.id, change));
  /* the next flow sets it under Head type, beside the list; here are its
     zones, controller, sensors and spill once it is on */
  if (next && z.control === "off") return null;
  return (
    <div className="ds-sb-zoning" role="group" aria-label={next ? "Zones" : "Zoning"}>
      <span className="ds-sb-label">{next ? "Zones" : "Zoning"}</span>
      {!next && (
        <div className="ds-sb-switch" role="group" aria-label="Zone control">
          {ZONE_CONTROLS.map(([k, word]) => (
            <button key={k} type="button" className="ds-sb-switch-opt" aria-pressed={z.control === k} onClick={() => set({ control: k })}>
              {word}
            </button>
          ))}
        </div>
      )}
      {zones.length > 0 && (
        <>
          <div className="ds-sb-zones">
            {zones.map((zone) => {
              const isOpen = openZone === zone.key;
              return (
                <div key={zone.key} className="ds-sb-zone-group">
                  <button
                    type="button"
                    className="ds-sb-serve"
                    aria-expanded={isOpen}
                    aria-label={`${zone.label} ${zone.name}`}
                    onClick={() => setOpenZone(isOpen ? null : zone.key)}
                  >
                    <span className="ds-sb-zone-label">{zone.label}</span>
                    <span className="ds-sb-serve-name">{zone.name}</span>
                    <span className="ds-sb-serve-kw">{zone.roomIds.length === 1 ? "1 room" : `${zone.roomIds.length} rooms`}</span>
                  </button>
                  {isOpen && (
                    <div className="ds-sb-serves" role="group" aria-label={`Rooms in ${zone.label}`}>
                      {air.rooms.map((r) => {
                        const on = zone.roomIds.includes(r.roomId);
                        const alone = on && zone.roomIds.length === 1;
                        return (
                          <button
                            key={r.roomId}
                            type="button"
                            role="checkbox"
                            aria-checked={on}
                            className="ds-sb-serve"
                            disabled={alone}
                            onClick={() => onChange(joinZone(draft, sys.id, alloc.id, air, r.roomId, on ? null : zone.key))}
                          >
                            <span className={`ds-sb-tick${on ? " on" : ""}`} aria-hidden="true">
                              {on && (
                                <svg width="10" height="10" viewBox="0 0 16 16">
                                  <path d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                                </svg>
                              )}
                            </span>
                            <span className="ds-sb-serve-name">{r.name}</span>
                            <span className="ds-sb-serve-kw">{zones.find((x) => x.roomIds.includes(r.roomId))?.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <dl className="ds-sb-kv">
            <dt>Controller</dt>
            <dd>{kit.interfaceModel ?? (kit.problem ? "None fits" : "Zone controller")}</dd>
          </dl>
          {kit.problem && <p className="ds-sb-zoning-problem">{kit.problem}</p>}
          {z.control === "temperature" && (
            <div className="ds-sb-zoning-row">
              <span className="ds-sb-label">Sensors</span>
              <div className="ds-sb-switch" role="group" aria-label="Sensors">
                {(["wireless", "wired"] as const).map((k) => (
                  <button key={k} type="button" className="ds-sb-switch-opt" aria-pressed={z.sensors === k} onClick={() => set({ sensors: k })}>
                    {k === "wireless" ? "Wireless" : "Wired"}
                  </button>
                ))}
              </div>
            </div>
          )}
          {zones.length > 1 && (
            <div className="ds-sb-zoning-row">
              <span className="ds-sb-label">Spill zone</span>
              <div className="ds-sb-switch" role="group" aria-label="Spill zone">
                {zones.map((zone) => (
                  <button
                    key={zone.key}
                    type="button"
                    className="ds-sb-switch-opt"
                    aria-pressed={z.spill === zone.key}
                    aria-label={`Spill into ${zone.label} ${zone.name}`}
                    onClick={() => set({ spill: z.spill === zone.key ? null : zone.key })}
                  >
                    {zone.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function UnitDetail({
  draft,
  pack,
  basis,
  view,
  alloc,
  onChange,
  onClose,
  next = false,
}: {
  draft: DesignDocument;
  pack: DataPack;
  basis: SizingBasis;
  view: SystemView;
  alloc: Allocation;
  onChange: (next: DesignDocument | null, error?: string) => void;
  onClose: () => void;
  /** the next flow: no eyebrow and no cross (the unit goes when something
      else is pressed), and its sizes are the list's own rows */
  next?: boolean;
}) {
  const { sys } = view;
  const zone = view.zones.find((z) => z.zone.id === alloc.roomId) ?? null;
  const current = iduRowOf(pack, alloc.model);
  const pairFlow = sys.type === "split" || sys.type === "ducted";

  /* the sizes it could be: the same series, units this system type can take */
  const candidates = useMemo((): IndoorUnit[] => {
    if (!current) return [];
    const pool = pairFlow
      ? pack.indoor_units.filter((u) => pack.pair_tables.some((p) => p.idu_model === u.model))
      : sys.type === "vrf"
        ? poolOf(pack, "vrf")
        : multiCapableIdus(pack);
    return pool
      .filter((u) => u.series === current.series)
      .sort((a, b) => a.capacity_cool_kw - b.capacity_cool_kw || a.model.localeCompare(b.model));
  }, [pack, pairFlow, current, sys.type]);

  const rows = useMemo(
    () =>
      candidates.map((u) => {
        if (u.model === alloc.model) {
          return { u, doc: draft, ok: true as boolean, reason: undefined as string | undefined };
        }
        const r = swapAllocation(draft, pack, basis, sys.id, alloc.id, u.model);
        return { u, doc: r.doc, ok: r.ok, reason: r.reason };
      }),
    [candidates, draft, pack, basis, sys.id, alloc.id, alloc.model]
  );
  const beforeOdu = view.odu?.model ?? "";
  const pipe = pipeSize(pack, sys, alloc, view.odu?.model ?? null, view.vrfTree);
  const kw = kwOf(pack, alloc.model, basis);
  /* a ducted or bulkhead unit can be given a group of the system's rooms;
     any other head serves the one room it is in */
  const airway = current != null && DUCT_AIRWAY_FORMS.includes(current.form_factor);
  const served = roomsServed(alloc);

  return (
    <div className="ds-sb-side-scroll ds-sb-pane">
      <div className="ds-sb-side-head">
        {!next && (
          <span className="ds-sb-side-kind">{alloc.serves === "system" ? "Whole system unit" : "Indoor unit"}</span>
        )}
        <div className="ds-sb-detail-head">
          <h3 className="ds-sb-side-title">{alloc.model}</h3>
          <span className="ds-sb-spring" />
          {!next && (
            <button className="ds-sb-x" onClick={onClose} aria-label="Close unit detail">
              <Icon name="x" size={16} />
            </button>
          )}
        </div>
        <span className="ds-sb-side-sub">
          {alloc.serves === "system"
            ? "Whole system"
            : served.length > 1
              ? roomsLabel(served.map((id) => view.zones.find((z) => z.zone.id === id)?.name ?? "").filter(Boolean))
              : zone
                ? zone.name
                : "No zone"}
          , {sys.name}
        </span>
      </div>
      {(kw != null || pipe) && (
        <dl className="ds-sb-kv">
          {kw != null && (
            <>
              <dt>Capacity</dt>
              <dd>{kwText(kw)}</dd>
            </>
          )}
          {pipe && (
            <>
              <dt>Pipe</dt>
              <dd>{pipe} mm</dd>
            </>
          )}
        </dl>
      )}
      {/* the next flow has no Rooms it serves: a head serves its zone, and
          zones are put together with Combine (the 3570 walk, 10 December
          2026: it was a second way to do the same thing) */}
      {alloc.serves !== "system" && airway && !next && (
        <div className="ds-sb-serves" role="group" aria-label="Rooms it serves">
          <span className="ds-sb-label">Rooms it serves</span>
          {view.zones.map((z) => {
            const on = served.includes(z.zone.id);
            /* the units already in a room it does not serve, so a bedroom
               with its own bulkhead says so */
            const others = z.lines.filter((l) => l.alloc.id !== alloc.id).map((l) => l.alloc.model);
            const last = on && served.length === 1;
            return (
              <button
                key={z.zone.id}
                type="button"
                role="checkbox"
                aria-checked={on}
                className="ds-sb-serve"
                disabled={last}
                onClick={() => {
                  const next = on ? served.filter((r) => r !== z.zone.id) : [...served, z.zone.id];
                  onChange(setRoomsServed(draft, pack, { systemId: sys.id, allocationId: alloc.id, roomIds: next }));
                }}
              >
                <span className={`ds-sb-tick${on ? " on" : ""}`} aria-hidden="true">
                  {on && (
                    <svg width="10" height="10" viewBox="0 0 16 16">
                      <path d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                    </svg>
                  )}
                </span>
                <span className="ds-sb-serve-name">
                  {z.name}
                  {!on && others.length > 0 && <span className="ds-sb-serve-sub">{others.join(", ")}</span>}
                </span>
                <span className="ds-sb-serve-kw">{kwText(z.loadKw)}</span>
              </button>
            );
          })}
        </div>
      )}
      {/* zoning is for a unit with more than one room behind it: the rooms
          ticked to it, or, for one that serves the whole system (a ducted
          system's usual shape), the system's zones. Until 13 November 2026
          the next flow counted only the ticked rooms, so a whole-system
          ducted unit, which ticks none, never showed it (Isaac: "Where is
          zoning") */}
      {airway && (!next || (alloc.serves === "system" ? view.zones.length : served.length) > 1) && (
        <ZoningPanel draft={draft} pack={pack} sys={sys} alloc={alloc} onChange={onChange} next={next} />
      )}
      {alloc.serves !== "system" && (!airway || next) && (
        <label className="ds-sb-field">
          <span>Zone</span>
          <select
            value={zone ? zone.zone.id : ""}
            onChange={(e) => onChange(moveAllocation(draft, sys.id, alloc.id, e.target.value))}
          >
            {!zone && (
              <option value="" disabled>
                No zone
              </option>
            )}
            {view.zones.map((z) => (
              <option key={z.zone.id} value={z.zone.id}>
                {z.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {!next && rows.length > 1 && (
        <div className="ds-sb-sizes">
          <span className="ds-sb-label">Sizes</span>
          <ul>
            {rows.map(({ u, doc: after, ok, reason }) => {
              const isCurrent = u.model === alloc.model;
              const verdict = zone && ok ? roomVerdict(after, pack, basis, zone.zone) : null;
              const afterSys = after.systems.find((s) => s.id === sys.id);
              const afterOdu = afterSys ? (allocationsOf(afterSys).find((a) => a.role === "odu")?.model ?? "") : "";
              const afterWord = afterSys && ok ? combinationWord(after, pack, afterSys) : null;
              const word: Word | null = !verdict
                ? null
                : verdict.word === "Fits"
                  ? { text: "Fits", tone: "ok" }
                  : verdict.word === "Undersized"
                    ? { text: "Short", tone: "bad" }
                    : verdict.word === "Oversized"
                      ? { text: "Oversized", tone: "warn" }
                      : null;
              return (
                <li key={u.model}>
                  <button
                    className={`ds-sb-size${isCurrent ? " current" : ""}`}
                    disabled={isCurrent || !ok}
                    onClick={() => onChange(after)}
                  >
                    <span className="ds-sb-size-model">{u.model}</span>
                    <span className="ds-sb-size-kw">{kwText(sizingCapacityKw(u, basis))}</span>
                    {isCurrent ? (
                      <span className="ds-sb-word quiet">Current</span>
                    ) : !ok ? (
                      <span className="ds-sb-word bad">{reason}</span>
                    ) : (
                      <>
                        {word && <span className={`ds-sb-word ${word.tone}`}>{word.text}</span>}
                        {afterWord === "Fails" && <span className="ds-sb-word bad">Combination fails</span>}
                        {afterWord === "Valid" && afterOdu !== beforeOdu && (
                          <span className="ds-sb-word quiet">Outdoor becomes {afterOdu}</span>
                        )}
                      </>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <button
        className={next ? "pt-btn pt-btn--36 pt-btn--delete ds-sb-remove-next" : "ds-sb-btn ds-sb-remove"}
        onClick={() => {
          onChange(removeAllocation(draft, sys.id, alloc.id, pack));
          onClose();
        }}
      >
        Remove unit
      </button>
    </div>
  );
}
