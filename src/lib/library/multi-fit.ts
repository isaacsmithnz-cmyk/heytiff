import type { DataPack, IndoorUnit, OutdoorUnit } from "@/lib/studio/packs/schema";
import { indexNotation } from "@/lib/studio/packs/schema";
import { checkVrfSet, isVrfHead, vrfBand, vrfRatio } from "@/lib/studio/vrf";
import { checkMultiCompatibility } from "@/lib/studio/multi";
import { matchUnits, squash } from "./unit-specs";

/* WILL THESE HEADS GO ON THAT OUTDOOR? — pure, the studio's own check, for Tiff.

   Isaac, 29 November 2026, in a talk: "how many units I can put off a 140
   PUMY outdoor … three 3.6 kilowatt … and four 2.8 kilowatt … will that fit
   on this?" She found no model, searched the install manual, read 5,500
   tokens of it and wrote 200 words: 21.7 s and 9.7c. The pack had the answer
   all along (PUMY-SP140: 12 heads at most, 50 to 130% of its rated kW, from
   M-P0860), and the studio checks a design against it every time a head is
   placed. This is that check, asked in words: the same findings, so what
   Tiff says and what the studio draws never disagree.

   Heads come by model, or by rated kW when that's all that was said: a kW
   is taken as one of the brand's VRF heads of that rating (City Multi rates
   each size: a 3.6 is a 32), which is all a kW-rated outdoor counts. A
   multi-split's combination table is by head model, so kW alone there is
   said, never guessed. */

export type FitHead = { model?: string; kw?: number; count?: number };

export type MultiFit =
  | { found: string }
  | {
      outdoor: string;
      brand: string;
      kind: "vrf" | "multi" | "split";
      /** yes, no, or null when the book can't say from what was given */
      fits: boolean | null;
      /** what the heads come to against the outdoor */
      connected: string | null;
      /** the outdoor's limits, as the book gives them */
      limits: string[];
      /** each red or amber finding, in the studio's own words */
      findings: string[];
      /** how each head was read */
      heads: string[];
      note?: string;
      source: string | null;
    };

const kw = (n: number) => `${Math.round(n * 10) / 10} kW`;

/** The outdoor named, across every pack: the first outdoor match. */
function outdoorOf(packs: readonly DataPack[], said: string): { pack: DataPack; odu: OutdoorUnit } | null {
  const hit = matchUnits(packs, said, 8).find((u) => u.side === "outdoor");
  if (!hit) return null;
  for (const pack of packs) {
    const odu = pack.outdoor_units.find((u) => `o:${u.brand}:${u.model}` === hit.key);
    if (odu) return { pack, odu };
  }
  return null;
}

/** A head as said: its model in this pack, or a VRF head of that rating. */
function headOf(pack: DataPack, odu: OutdoorUnit, h: FitHead): { unit: IndoorUnit | null; how: string } {
  if (h.model && h.model.trim()) {
    const q = squash(h.model);
    const exact = pack.indoor_units.find((u) => squash(u.model) === q) ?? pack.indoor_units.find((u) => squash(u.model).startsWith(q)) ?? pack.indoor_units.find((u) => squash(u.model).includes(q));
    return exact ? { unit: exact, how: `${exact.model}, ${kw(exact.capacity_cool_kw)}` } : { unit: null, how: `${h.model}: not in the ${odu.brand} data book` };
  }
  if (typeof h.kw === "number" && h.kw > 0) {
    if (odu.system_type !== "vrf") return { unit: null, how: `${kw(h.kw)}: needs its model, the book's table is by model` };
    const rated = pack.indoor_units.filter((u) => Math.abs(u.capacity_cool_kw - h.kw!) < 0.05 && isVrfHead(pack, u));
    const u = rated[0];
    return u
      ? { unit: u, how: `${kw(h.kw)}, read as a ${u.capacity_index != null ? `size ${u.capacity_index} ` : ""}head (${u.model})` }
      : { unit: null, how: `${kw(h.kw)}: no VRF head in the book is rated that` };
  }
  return { unit: null, how: "a head with no model or kW" };
}

export function multiFit(packs: readonly DataPack[], outdoorSaid: string, heads: readonly FitHead[]): MultiFit {
  const at = outdoorOf(packs, outdoorSaid);
  if (!at) return { found: `No outdoor in the data books matches ${outdoorSaid.trim() || "that"}.` };
  const { pack, odu } = at;
  const kind = odu.system_type === "vrf" ? "vrf" : odu.system_type === "multi" ? "multi" : "split";

  const read: string[] = [];
  const units: IndoorUnit[] = [];
  let missing = false;
  for (const h of heads) {
    const n = Math.max(1, Math.min(64, Math.round(Number(h.count) || 1)));
    const { unit, how } = headOf(pack, odu, h);
    read.push(n > 1 ? `${n} x ${how}` : how);
    if (!unit) missing = true;
    else for (let i = 0; i < n; i++) units.push(unit);
  }

  const source = odu.provenance && "source" in odu.provenance && odu.provenance.source
    ? [odu.provenance.source, "edition" in odu.provenance ? odu.provenance.edition : null, "page" in odu.provenance && odu.provenance.page ? `p. ${odu.provenance.page}` : null].filter(Boolean).join(", ")
    : null;
  const base = { outdoor: odu.model, brand: odu.brand, kind, heads: read, source } as const;

  if (kind === "split") {
    return { ...base, fits: units.length <= 1 && !missing ? null : false, connected: null, limits: ["a split takes one indoor unit"], findings: units.length > 1 ? [`${units.length} heads, and a split takes one`] : [], note: "For a split's pairing, look it up with data_pack." };
  }

  if (kind === "vrf") {
    const band = vrfBand(odu, units.length);
    const limits = band
      ? [`${band.max_idus} heads at most`, `${band.ratio_min_pct} to ${band.ratio_max_pct}% of ${odu.ratio_basis === "kw" ? kw(odu.capacity_cool_kw) : `index ${odu.capacity_index ?? "?"}`}${odu.ratio_basis === "kw" ? ` (${kw((odu.capacity_cool_kw * band.ratio_min_pct) / 100)} to ${kw((odu.capacity_cool_kw * band.ratio_max_pct) / 100)})` : ""}`]
      : [];
    const r = units.length ? vrfRatio(odu, units) : null;
    const connected = r ? (r.basis === "kw" ? `${kw(r.connected)}, ${r.pct}% of ${kw(r.outdoor)}` : `index ${r.connected}, ${r.pct}% of ${r.outdoor}`) : null;
    if (!band) return { ...base, fits: null, connected, limits, findings: [], note: `${odu.model} has no connection limits in the data book.` };
    const found = units.length ? checkVrfSet(pack, odu, units) : [];
    const red = found.filter((f) => f.severity === "red").map((f) => f.message);
    const amber = found.filter((f) => f.severity !== "red").map((f) => f.message);
    return {
      ...base,
      fits: red.length ? false : missing ? null : units.length ? true : null,
      connected,
      limits,
      findings: [...red, ...amber],
      ...(missing ? { note: "Some heads couldn't be read, so they aren't counted." } : {}),
    };
  }

  /* a multi-split: its own rule, by head model */
  const rule = pack.multi_rules.find((m) => m.odu_model_ref === odu.model);
  if (!rule) return { ...base, fits: null, connected: null, limits: [], findings: [], note: `${odu.model} has no multi rule in the data book.` };
  if (missing || !units.length) return { ...base, fits: null, connected: null, limits: [], findings: [], note: `${odu.model} is checked by its combination table, by head model: name each head's model.` };
  const found = checkMultiCompatibility(rule, odu, units, indexNotation(pack, odu.brand));
  const red = found.filter((f) => f.severity === "red").map((f) => f.message);
  const total = units.reduce((t, u) => t + u.capacity_cool_kw, 0);
  return { ...base, fits: !red.length, connected: `${kw(total)} of heads`, limits: [], findings: found.map((f) => f.message) };
}
