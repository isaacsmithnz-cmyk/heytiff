import "server-only";

/* WHERE THE NEW BRAIN'S BOOK, TEAM AND CUSTOMERS COME FROM — server only.
   Through ./doors, the one place lib/tiff/act reads other sections. The job
   book (every live job and client, a few hundred kilobytes) is kept a minute
   per business, so a conversation's turns share one read. */

import { bookingsOn, usedFound, clientsOf, customersNamed, jobsOf, teamOf } from "./doors";
import type { ActTurnInput } from "./brain";
import type { JobBook } from "./find-job";
import { priceAfter, quoteNow } from "./quote-door";

const KEPT_MS = 60_000;
const books = new Map<string, { at: number; book: Promise<JobBook> }>();

export function jobBookOf(orgId: string): Promise<JobBook> {
  const kept = books.get(orgId);
  if (kept && Date.now() - kept.at < KEPT_MS) return kept.book;
  const book = Promise.all([jobsOf(orgId), clientsOf(orgId)]).then(([jobs, companies]) => ({ jobs, companies }));
  books.set(orgId, { at: Date.now(), book });
  book.catch(() => books.delete(orgId));
  return book;
}

export function actDeps(orgId: string): ActTurnInput["deps"] {
  return {
    book: () => jobBookOf(orgId),
    team: () => teamOf(orgId),
    customers: (name) => customersNamed(orgId, name),
    bookings: (staffId, day) => bookingsOn(orgId, staffId, day),
    usedFind: (words, jobUuid) => usedFound(orgId, words, jobUuid),
    quote: { now: (jobUuid) => quoteNow(orgId, jobUuid), after: (jobUuid, now, things, options) => priceAfter(orgId, jobUuid, now, things, options) },
  };
}
