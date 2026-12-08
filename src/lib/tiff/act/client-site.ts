/* WHO AND WHERE: A CLIENT, THEN ITS SITE — pure; the book comes from the doors.

   In ServiceM8 a client can have sites: a bakery with two shops, a builder
   with a house on every street. Each site is its own account under the
   client, with its own address, and the jobs there hang off the site. Tiff's
   new brain read names and addresses as two unrelated things, so a service
   call said for "the bakery" at its Raglan St shop was made on the bakery's
   head account, beside the shop it was for (Isaac, 7 December 2026: "I don't
   think she's quite got it right", then "Design the brain properly").

   Here a client is found the way ServiceM8 keeps it. The name said finds the
   client (a site's own name finds its client too); the address said finds
   which of its sites, by the site's address or by where its jobs have been.
   A client with sites and no site at that address gets a new one under it
   (Isaac, 7 December 2026: "1" to making a new site under that client, not
   asking every time). A client with no sites stays as it is: a homeowner's
   job is made on them at whatever address is said, as the New Job form does.

   When the name answers to two clients and nothing said tells them apart,
   or the client has several sites and no address was said, it says so, and
   the brain asks: it never guesses between them. */

import { nameAlike, plain } from "./sounds";
import { keptPlace, placeAlike, saidPlace } from "./place";
import type { BookCompany, JobBook } from "./find-job";

/** How alike an address must be to be the same place. */
export const SAME_PLACE = 0.8;
/** How alike a name must be to be the client meant. */
const NAMED = 0.6;
/** How close two clients' fits may be before neither is clearly meant. */
const TIE = 0.1;

export type SiteOf = { uuid: string; name: string; address: string | null };
export type ClientOf = { uuid: string; name: string; address: string | null; sites: SiteOf[] };

export type WhoAndWhere = {
  /** The client meant (a head account, never a site), or null. */
  client: ClientOf | null;
  /** Its site at the address said, when it has one there. */
  site: SiteOf | null;
  /** An address was said, the client has sites, and none is there: a new site under it. */
  newSite: boolean;
  /** Several clients the name answers to, when nothing said picks one. */
  several: ClientOf[];
  /** The client has sites and no address was said to pick one. */
  whichSite: boolean;
  /** Whose the address said is, when it's another client's. */
  elsewhere: { client: string; site: string | null } | null;
};

const oneLine = (s: string | null | undefined) => (s ?? "").replace(/\s*\n\s*/g, ", ").trim() || null;

/** Who and where what was said names. */
export function whoAndWhere(book: JobBook, ask: { client?: string; place?: string }): WhoAndWhere {
  const place = saidPlace(ask.place);
  const said = plain(ask.client).length >= 2 ? ask.client! : "";
  const out: WhoAndWhere = { client: null, site: null, newSite: false, several: [], whichSite: false, elsewhere: null };

  const sitesOf = new Map<string, BookCompany[]>();
  for (const c of book.companies) if (c.parentUuid) sitesOf.set(c.parentUuid, [...(sitesOf.get(c.parentUuid) ?? []), c]);
  const jobsOf = new Map<string, string[]>();
  for (const j of book.jobs) if (j.companyUuid && j.address) jobsOf.set(j.companyUuid, [...(jobsOf.get(j.companyUuid) ?? []), j.address]);

  /* how alike the place said is to an account: its own address, or anywhere its jobs have been */
  const atPlace = (c: BookCompany) => {
    if (!place) return 0;
    let best = placeAlike(place, keptPlace(c.address));
    for (const a of jobsOf.get(c.uuid) ?? []) if (best < 1) best = Math.max(best, placeAlike(place, keptPlace(a)));
    return best;
  };
  const siteOf = (c: BookCompany): SiteOf => ({ uuid: c.uuid, name: c.name ?? "", address: oneLine(c.address) ?? oneLine(jobsOf.get(c.uuid)?.[0]) });
  const clientOf = (c: BookCompany): ClientOf => ({ uuid: c.uuid, name: c.name ?? "", address: oneLine(c.address), sites: (sitesOf.get(c.uuid) ?? []).map(siteOf) });
  const byUuid = new Map(book.companies.map((c) => [c.uuid, c]));
  const headOf = (c: BookCompany) => (c.parentUuid ? byUuid.get(c.parentUuid) ?? null : c);

  /* the clients the name answers to: by their own name, or a site's */
  type Hit = { head: BookCompany; fit: number; site: BookCompany | null; here: number };
  const hits = new Map<string, Hit>();
  if (said) {
    for (const c of book.companies) {
      const head = headOf(c);
      if (!head) continue;
      const fit = nameAlike(said, c.name) * (c.parentUuid ? 0.95 : 1);
      if (fit < NAMED) continue;
      const was = hits.get(head.uuid);
      if (!was || fit > was.fit) hits.set(head.uuid, { head, fit, site: null, here: 0 });
    }
  }
  /* which of each one's sites is at the place said (a site before the head account itself) */
  for (const h of hits.values()) {
    let best: BookCompany | null = null;
    let bestAt = 0;
    for (const s of sitesOf.get(h.head.uuid) ?? []) {
      const at = atPlace(s);
      if (at >= SAME_PLACE && at > bestAt) [best, bestAt] = [s, at];
    }
    h.site = best;
    h.here = best ? bestAt : atPlace(h.head) >= SAME_PLACE ? atPlace(h.head) : 0;
  }

  /* the one meant: at the place said first, then by name; two alike and nothing to tell them apart is several */
  const ranked = [...hits.values()].sort((a, b) => Number(b.here > 0) - Number(a.here > 0) || b.fit - a.fit);
  const [first, second] = ranked;
  if (first && second && Number(first.here > 0) === Number(second.here > 0) && first.fit - second.fit < TIE) {
    out.several = ranked.slice(0, 4).map((h) => clientOf(h.head));
  } else if (first) {
    out.client = clientOf(first.head);
    out.site = first.site ? siteOf(first.site) : null;
    const hasSites = (sitesOf.get(first.head.uuid) ?? []).length > 0;
    /* a client with sites keeps every job on one: none at the place said is a new one, even where the head account has had a job */
    if (place && !first.site && hasSites) out.newSite = true;
    if (!place && hasSites) {
      /* one site is the site; several and no address said is a question */
      const sites = sitesOf.get(first.head.uuid)!;
      if (sites.length === 1) out.site = siteOf(sites[0]!);
      else out.whichSite = true;
    }
  }

  /* the place said is someone else's: say whose */
  if (place && !(out.client && (out.site || first?.here))) {
    let owner: BookCompany | null = null;
    let ownerAt = 0;
    for (const c of book.companies) {
      if (out.client && headOf(c)?.uuid === out.client.uuid) continue;
      const at = atPlace(c);
      if (at >= SAME_PLACE && at > ownerAt) [owner, ownerAt] = [c, at];
    }
    if (owner) {
      const head = headOf(owner);
      out.elsewhere = { client: head?.name ?? owner.name ?? "", site: owner.parentUuid ? owner.name ?? null : null };
    }
  }
  return out;
}

/** The lines the brain reads about who and where, for a tool's answer. */
export function whoAndWhereForModel(w: WhoAndWhere) {
  return {
    ...(w.client ? { client: w.client.name, sites: w.client.sites.map((s) => `${s.name}${s.address ? `, ${s.address}` : ""}`) } : {}),
    ...(w.site ? { site: `${w.site.name}${w.site.address ? `, ${w.site.address}` : ""}` } : {}),
    ...(w.newSite ? { new_site: true } : {}),
    ...(w.several.length ? { several_clients: w.several.map((c) => `${c.name}${c.address ? `, ${c.address}` : ""}`) } : {}),
    ...(w.elsewhere ? { address_is_of: w.elsewhere.site ? `${w.elsewhere.site} (a site of ${w.elsewhere.client})` : w.elsewhere.client } : {}),
  };
}
