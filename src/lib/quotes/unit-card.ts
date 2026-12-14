import type { DataPack, IndoorUnit, OutdoorUnit } from "@/lib/studio/packs/schema";
import { formFactorLabel } from "@/lib/studio/form-factors";
import { linkedModel, sameUnit, type ConfirmedLink } from "./lookups";

/* A UNIT ON THE QUOTE, AS ITS MAKER'S BOOK HAS IT (bug 103, Isaac, 25 November
   2026 on the phone's quote: "Unit specs would be good", then 8 December
   2026: "Just have the specs for now"). What it is, its size and weight, the
   power and breaker it needs, its pipe and how far that may run: each row
   only where the pack holds it, never a figure of our own. Pure: the server
   finds the pack, the web and the phone draw the card. */

export type CardRow = { label: string; value: string };

export type UnitCard = {
  role: "indoor" | "outdoor";
  model: string;
  /** what it is, in a few words: "Wall-mounted", "Outdoor, multi for up to 3" */
  kind: string;
  rows: CardRow[];
};

export type FoundUnit =
  | { role: "outdoor"; pack: DataPack; unit: OutdoorUnit }
  | { role: "indoor"; pack: DataPack; unit: IndoorUnit };

/** The unit a code names in the packs given, the outdoors first, an order
    code no pack names through the business's confirmed links. The packs are
    tried in the order given: the line's own maker first, where it's known. */
export function findUnit(packs: readonly DataPack[], code: string, links: readonly ConfirmedLink[] = []): FoundUnit | null {
  const linked = linkedModel(links, code);
  for (const model of linked ? [code, linked] : [code]) {
    for (const pack of packs) {
      const o = pack.outdoor_units.find((u) => sameUnit(model, u.model));
      if (o) return { role: "outdoor", pack, unit: o };
      const i = pack.indoor_units.find((u) => sameUnit(model, u.model));
      if (i) return { role: "indoor", pack, unit: i };
    }
  }
  return null;
}

/* the pipe sizes a trade says, in inches; the book's mm where it isn't one */
const INCH: Record<string, string> = { "6.35": "1/4", "9.52": "3/8", "12.7": "1/2", "15.88": "5/8", "19.05": "3/4", "22.22": "7/8", "25.4": "1", "28.58": "1 1/8", "31.75": "1 1/4", "34.92": "1 3/8", "38.1": "1 1/2", "41.28": "1 5/8" };
const mm = (v: number) => String(Math.round(v * 100) / 100);
export function pipeWords(liquid: number, gas: number): string {
  const l = INCH[mm(liquid)];
  const g = INCH[mm(gas)];
  return l && g ? `${l} and ${g} inch` : `${mm(liquid)} and ${mm(gas)} mm`;
}

const kw = (v: number) => (Math.round(v * 10) / 10).toFixed(1);
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

function capacity(cool: number, heat: number): string | null {
  if (!num(cool)) return null;
  return num(heat) ? `${kw(cool)} kW cooling, ${kw(heat)} kW heating` : `${kw(cool)} kW cooling`;
}

function size(w?: number, h?: number, d?: number): string | null {
  const f = (v: number) => v.toLocaleString("en-AU");
  return num(w) && num(h) && num(d) ? `${f(w)} mm wide, ${f(h)} high, ${f(d)} deep` : null;
}

function sound(lo?: number, hi?: number): string | null {
  if (num(lo) && num(hi) && lo !== hi) return `${lo} to ${hi} dB(A)`;
  const one = num(hi) ? hi : num(lo) ? lo : null;
  return one != null ? `${one} dB(A)` : null;
}

/** An outdoor's power, as its book prints it: the phase and the most it draws. */
function power(o: OutdoorUnit): string | null {
  const phase = o.phase === "3" ? "Three phase" : o.phase === "1" ? "Single phase" : null;
  const draws = num(o.max_amps_a) ? `draws up to ${o.max_amps_a} A` : num(o.mca_a) ? `${o.mca_a} A circuit` : null;
  if (!phase) return draws ? draws.charAt(0).toUpperCase() + draws.slice(1) : null;
  return draws ? `${phase}, ${draws}` : phase;
}

function breaker(o: OutdoorUnit): string | null {
  if (!num(o.breaker_a)) return null;
  return num(o.min_cable_mm2) ? `${o.breaker_a} A, cable ${o.min_cable_mm2} mm² or bigger` : `${o.breaker_a} A`;
}

const lift = (m: number) => `${m} m height difference`;

/** How far an outdoor's pipe may run, by its book: a split with the indoor
    on the quote (or every pair, where they all agree), a multi by its rule,
    a VRF by its table. Null where the book's figure needs a pair the quote
    hasn't. */
export function runOf(pack: DataPack, o: OutdoorUnit, indoors: readonly IndoorUnit[]): string | null {
  if (o.system_type === "multi") {
    const r = pack.multi_rules.find((m) => m.odu_model_ref === o.model);
    if (!r) return null;
    const parts = [num(r.max_per_branch_m) ? `Up to ${r.max_per_branch_m} m a head` : null, num(r.max_total_pipe_m) ? `${r.max_total_pipe_m} m in all` : null, num(r.max_lift_m) ? lift(r.max_lift_m) : null].filter(Boolean);
    return parts.length ? parts.join(", ") : null;
  }
  if (o.system_type === "vrf") {
    const t = pack.vrf_pipe_tables.find((v) => v.series === o.pipe_table_ref);
    if (!t) return null;
    const L = t.limits;
    const up = Math.max(L.max_lift_odu_above_m || 0, L.max_lift_odu_below_m || 0);
    const parts = [num(L.max_farthest_actual_m) ? `Up to ${L.max_farthest_actual_m} m to the farthest head` : null, num(L.max_total_m) ? `${L.max_total_m} m in all` : null, up > 0 ? lift(up) : null].filter(Boolean);
    return parts.length ? parts.join(", ") : null;
  }
  const pairs = pack.pair_tables.filter((p) => p.odu_model === o.model);
  const mine = indoors.length === 1 ? pairs.filter((p) => p.idu_model === indoors[0]!.model) : [];
  const use = mine.length ? mine : pairs;
  if (!use.length) return null;
  const same = use.every((p) => p.max_length_m === use[0]!.max_length_m && p.max_lift_m === use[0]!.max_lift_m && (p.max_length_basis ?? "actual") === (use[0]!.max_length_basis ?? "actual"));
  if (!same) return null;
  const p = use[0]!;
  const length = p.max_length_basis === "equivalent" ? `Up to ${p.max_length_m} m equivalent` : `Up to ${p.max_length_m} m`;
  return num(p.max_lift_m) ? `${length}, ${lift(p.max_lift_m)}` : length;
}

function outdoorKind(pack: DataPack, o: OutdoorUnit): string {
  if (o.system_type === "multi") {
    const r = pack.multi_rules.find((m) => m.odu_model_ref === o.model);
    const ports = o.ports ?? r?.port_pipe_sizes.length;
    return ports ? `Outdoor, multi for up to ${ports}` : "Outdoor, multi";
  }
  if (o.system_type === "vrf") return "Outdoor, VRF";
  return "Outdoor";
}

/** The card for a unit found in its pack; `with` the other units on its
    system on the quote: an indoor's outdoor, or an outdoor's indoors. */
export function unitCard(found: FoundUnit, withUnits: { outdoor?: OutdoorUnit | null; indoors?: readonly IndoorUnit[] } = {}): UnitCard {
  const rows: CardRow[] = [];
  const add = (label: string, value: string | null) => {
    if (value) rows.push({ label, value });
  };
  if (found.role === "outdoor") {
    const o = found.unit;
    add("Capacity", capacity(o.capacity_cool_kw, o.capacity_heat_kw));
    add("Size", size(o.width_mm, o.height_mm, o.depth_mm));
    add("Weight", num(o.weight_kg) ? `${o.weight_kg} kg` : null);
    add("Power", power(o));
    add("Breaker", breaker(o));
    add("Pipe", `${pipeWords(o.conn_liquid_mm, o.conn_gas_mm)}, ${o.refrigerant}`);
    add("Pipe run", runOf(found.pack, o, withUnits.indoors ?? []));
    add("Sound", sound(o.sound_low_dba, o.sound_high_dba));
    return { role: "outdoor", model: o.model, kind: outdoorKind(found.pack, o), rows };
  }
  const u = found.unit;
  add("Capacity", capacity(u.capacity_cool_kw, u.capacity_heat_kw));
  add("Size", size(u.width_mm, u.height_mm, u.depth_mm));
  add("Weight", num(u.weight_kg) ? `${u.weight_kg} kg` : null);
  add("Airflow", num(u.airflow_ls) ? (num(u.static_pressure_pa) ? `${u.airflow_ls} L/s, up to ${u.static_pressure_pa} Pa` : `${u.airflow_ls} L/s`) : null);
  add("Pipe", `${pipeWords(u.conn_liquid_mm, u.conn_gas_mm)}, ${u.refrigerant}`);
  const o = withUnits.outdoor;
  add("Pipe run", o ? runOf(found.pack, o, [u]) : null);
  add("Sound", sound(u.sound_low_dba, u.sound_high_dba));
  return { role: "indoor", model: u.model, kind: formFactorLabel(u.form_factor), rows };
}

/** A line as cardsFor reads it. */
export type CardLine = { id: string; code: string | null; optionIndex: number; system: string };

/** Every unit line's card, by its id: each found in the packs given (its
    maker's first), an indoor's pipe run read with the one outdoor on its
    system in the same option, an outdoor's with the indoors there, where
    the maker's the same. Null for a code no pack places. */
export function cardsFor(lines: readonly CardLine[], packs: readonly DataPack[], links: readonly ConfirmedLink[] = []): Record<string, UnitCard | null> {
  const found = new Map<string, FoundUnit | null>();
  for (const l of lines) found.set(l.id, l.code ? findUnit(packs, l.code, links) : null);
  const onSystem = (l: CardLine) => lines.filter((o) => o.optionIndex === l.optionIndex && o.system === l.system).map((o) => found.get(o.id)).filter((f): f is FoundUnit => !!f);
  const out: Record<string, UnitCard | null> = {};
  for (const l of lines) {
    const f = found.get(l.id) ?? null;
    if (!f) {
      out[l.id] = null;
      continue;
    }
    const mates = onSystem(l).filter((m) => m.pack === f.pack);
    const outdoors = mates.filter((m): m is Extract<FoundUnit, { role: "outdoor" }> => m.role === "outdoor");
    const indoors = mates.filter((m): m is Extract<FoundUnit, { role: "indoor" }> => m.role === "indoor").map((m) => m.unit);
    out[l.id] = unitCard(f, f.role === "indoor" ? { outdoor: outdoors.length === 1 ? outdoors[0]!.unit : null } : { indoors });
  }
  return out;
}
