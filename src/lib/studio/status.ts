/* Where a system is up to, in one line: the words a system's card says at
   rest (docs/studio-zones-and-systems.md, "A card at rest is its name, type
   and brand, and one line"). A failing combination or a short zone takes the
   line, in red; otherwise the line is what's left, by its name and never
   with "next" (Isaac, 20 November 2026: "remove suggetions like next build
   system, just say build system"). */

import type { DesignDocument, DesignSystem } from "./document";
import type { DataPack } from "./packs/schema";
import type { SizingBasis } from "./loads";
import { allocationsOf, hasAllocations } from "./allocations";
import { roomVerdict, trayItems } from "./builder";
import { systemKind, systemZones } from "./zones";
import { blockingFindings, doneReason, systemFindings } from "./verdict";
import { installState } from "./install";
import { coverPct } from "./fit";

/** the zones short, said in one phrase: by name while there are one or
    two, by count past that ("Theatre and Bed 4 short", "3 zones short") */
export function zonesShortWord(names: readonly string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return `${names[0]} short`;
  if (names.length === 2) return `${names[0]} and ${names[1]} short`;
  return `${names.length} zones short`;
}

/** a system's zones that are short, each with its cover percent */
function shortZones(
  doc: DesignDocument,
  pack: DataPack,
  basis: SizingBasis,
  sys: DesignSystem
): { name: string; pct: number | null }[] {
  return systemZones(doc, sys.id).flatMap((zone) => {
    const v = roomVerdict(doc, pack, basis, zone);
    return v.word === "Undersized" && v.loadKw
      ? [{ name: String(zone.props.name ?? "Zone"), pct: coverPct(v.coverKw, v.loadKw) }]
      : [];
  });
}

/** EVERY RED THING ON A SYSTEM, one each (the 3570 walk, 10 December 2026:
    "The side panel shows one issue per system"): each finding that fails
    the combination, by what is wrong and what fixes it, then each zone that
    is short. The system's screen lists them all; its card says them in one
    line (cardStatus). */
export interface SystemProblem {
  text: string;
  why?: string;
}
export function systemProblems(
  doc: DesignDocument,
  pack: DataPack | null,
  basis: SizingBasis,
  sys: DesignSystem
): SystemProblem[] {
  if (!pack) return [];
  const out: SystemProblem[] = blockingFindings(systemFindings(doc, pack, sys)).map((f) => ({
    text: f.message,
    why: f.fix ? `${f.fix}.` : undefined,
  }));
  if (systemKind(doc, sys) === "empty") return out;
  for (const z of shortZones(doc, pack, basis, sys)) out.push({ text: `${z.name} short, ${z.pct}%` });
  return out;
}

export interface CardStatus {
  text: string;
  tone: "quiet" | "ok" | "bad";
  /** a failing combination's reason and fix, in full — the open card says
      it, so "Fails" never stands without a why (Isaac, 2026-09-29) */
  why?: string;
}

/** a built system that isn't done building: its combination fails or one of
    its zones is short, the two things its card says in red. The Next chip
    and How to design keep it at Build system till both are right (Isaac,
    14 November 2026: "Do both", on Build system ticked with a room short). */
export function systemNeedsWork(
  doc: DesignDocument,
  pack: DataPack,
  basis: SizingBasis,
  sys: DesignSystem
): boolean {
  if (blockingFindings(systemFindings(doc, pack, sys)).length) return true;
  return systemZones(doc, sys.id).some((zone) => {
    const v = roomVerdict(doc, pack, basis, zone);
    return v.word === "Undersized" && !!v.loadKw;
  });
}

export function cardStatus(
  doc: DesignDocument,
  pack: DataPack | null,
  basis: SizingBasis,
  sys: DesignSystem
): CardStatus {
  const zones = systemZones(doc, sys.id);
  const empty = { text: zones.length ? "No units yet" : "No zones", tone: "quiet" as const };
  if (!pack) return empty;
  const findings = systemFindings(doc, pack, sys);
  const built = systemKind(doc, sys) !== "empty";
  /* every short zone, not the first: a second one short was never said */
  const shorts = built ? shortZones(doc, pack, basis, sys) : [];
  if (blockingFindings(findings).length) {
    const also = shorts.length ? `, ${zonesShortWord(shorts.map((z) => z.name))}` : "";
    return { text: `Combination fails${also}`, tone: "bad", why: doneReason(findings) ?? undefined };
  }
  if (!built) return empty;
  if (shorts.length === 1) return { text: `${shorts[0].name} short, ${shorts[0].pct}%`, tone: "bad" };
  if (shorts.length > 1) return { text: zonesShortWord(shorts.map((z) => z.name)), tone: "bad" };
  const units = hasAllocations(sys) ? allocationsOf(sys).filter((a) => a.model).length : 0;
  const toPlace = trayItems(doc, pack).filter((t) => t.systemId === sys.id).length;
  if (toPlace > 0) {
    /* each half kept whole, so a narrow row breaks the line at its comma
       ("5 units," over "2 to place"), not inside "to place" */
    const whole = (s: string) => s.replace(/ /g, "\u00a0");
    return { text: `${whole(`${units} ${units === 1 ? "unit" : "units"}`)}, ${whole(`${toPlace} to place`)}`, tone: "quiet" };
  }
  if (installState(doc, pack, sys) !== "complete") {
    return { text: "Install details", tone: "quiet" };
  }
  return { text: "Ready for the design sheet", tone: "ok" };
}
