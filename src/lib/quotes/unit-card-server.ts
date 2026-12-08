import "server-only";
import type { DataPack } from "@/lib/studio/packs/schema";
import { installedPacks } from "@/lib/studio/packs/server";
import { correctedPack } from "@/lib/studio/packs/overrides-server";
import { brandOfCode } from "./brand";
import type { QuoteLine } from "./lines";
import { confirmedLinks } from "./lookups-server";
import { cardsFor, type UnitCard } from "./unit-card";

/* EACH UNIT LINE'S SPECS, OFF ITS MAKER'S PACK (bug 103; unit-card.ts). Any
   maker with a pack installed, where the fit checks read Mitsubishi
   Electric's alone: the maker the code names is tried first, the others only
   for a code it doesn't place, each pack read once, as HQ has corrected it. */

const PACK_OF: Record<string, string> = { mitsubishi: "mitsubishi-electric", daikin: "daikin" };

/** Every unit line's card by its id; null for one no installed pack names. */
export async function unitCardsOf(lines: readonly QuoteLine[], orgId?: string | null): Promise<Record<string, UnitCard | null>> {
  const units = lines.filter((l) => l.kind === "unit" && l.code);
  if (units.length === 0) return {};
  const [refs, links] = await Promise.all([installedPacks().catch(() => []), confirmedLinks(orgId).catch(() => [])]);
  const brands = [...new Set(refs.map((r) => r.brand))];
  const loaded = new Map<string, Promise<DataPack | null>>();
  const pack = (brand: string) => {
    let p = loaded.get(brand);
    if (!p) loaded.set(brand, (p = correctedPack(brand).catch(() => null)));
    return p;
  };
  /* the packs for a line: its maker's first, then the rest, but only read
     when the first doesn't place it (cardsFor asks again with all) */
  const own = (l: QuoteLine) => {
    const b = brandOfCode(l.code!, l.name);
    return b && brands.includes(PACK_OF[b]!) ? PACK_OF[b]! : null;
  };
  const owners = [...new Set(units.map(own).filter((b): b is string => !!b))];
  const first = (await Promise.all(owners.map(pack))).filter((p): p is DataPack => !!p);
  let cards = cardsFor(units, first, links);
  if (units.some((u) => cards[u.id] === null)) {
    const all = (await Promise.all(brands.map(pack))).filter((p): p is DataPack => !!p);
    /* its maker's pack still first */
    const ordered = [...first, ...all.filter((p) => !first.includes(p))];
    cards = cardsFor(units, ordered, links);
  }
  return cards;
}
