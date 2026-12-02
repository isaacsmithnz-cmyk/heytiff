import { installedPacks, type InstalledPackRef } from "./server";
import { loadPackWithOverrides } from "./overrides-server";
import { libraryManifest, type LibraryManifest } from "./library";

/* THE LIBRARY COMES WITH THE PAGE. The start screen lists what the studio
   can design with — brand, system, series, model — and says what arrived
   since this browser last looked. Read here, on the server, off the same
   disk and through the same override-aware loader the engine reads
   (`loadStudioPack`), so the listing and the unit browser agree.

   The newest installed version of each brand, as `latestInstalledPack`
   resolves it ("2026.1"-style versions sort lexically). A pack that fails to
   load is left out rather than taking the screen down: the home is for
   designing, and a pack's problems are checked in HQ's data pages. */
/* KEPT FOR FIVE MINUTES, as the Library keeps its packs
   (lib/library/packs-server): reading, migrating and checking every brand's
   files off disk is the slowest part of opening Design, and they only change
   with a release. HQ's corrections show within the five minutes, as they do
   in the Library. A read that fails is forgotten, so the next open tries
   again. */
const KEEP_MS = 5 * 60 * 1000;
let kept: Promise<LibraryManifest> | null = null;
let readAt = 0;

export function studioLibrary(): Promise<LibraryManifest> {
  if (kept && Date.now() - readAt > KEEP_MS) kept = null;
  if (!kept) {
    readAt = Date.now();
    kept = readStudioLibrary().catch((e) => {
      kept = null;
      throw e;
    });
  }
  return kept;
}

async function readStudioLibrary(): Promise<LibraryManifest> {
  const latest = new Map<string, InstalledPackRef>();
  for (const ref of await installedPacks()) {
    const cur = latest.get(ref.brand);
    if (!cur || ref.version.localeCompare(cur.version) > 0) latest.set(ref.brand, ref);
  }
  const results = await Promise.allSettled(
    [...latest.values()].map(async (ref) => {
      const { meta, pack } = await loadPackWithOverrides(ref.brand, ref.version);
      return { meta, pack };
    })
  );
  const packs = [];
  for (const r of results) if (r.status === "fulfilled") packs.push(r.value);
  return libraryManifest(packs);
}
