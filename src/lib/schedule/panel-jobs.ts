/* The Schedule's Jobs panel, from the Jobs list's read: its ServiceM8 jobs,
   each with the words its search looks in. Pure, so the read
   (schedule-page-query's schedulePanelJobs) stays a fetch and this a rule. */

import type { JobsListData } from "@/lib/workboard/jobs-list-query";
import type { PanelJob } from "./schedule-page-query";

const SM8 = "sm8:";

/** TO BOOK, TIDIED (Isaac, 2 December 2026: "only show to book items
    backdated 6 weeks initially, then only new jobs going forwards"): a job
    waits on a day in the panel only if it was won or raised from 21 October
    2026 on, six weeks before he asked; the older ones stay on the Jobs list
    and under All. */
export const TO_BOOK_FROM = "2026-10-21";

/** THE PANEL'S WORDS REACH THE ADDRESS (bug 133, Isaac, 27 November 2026:
    "whats going on with search?" over "urunga" finding nothing): the Jobs
    list's words are the number, client, suburb, what it is and its kind, and
    the suburb is ServiceM8's geocoded town, empty or another name where the
    address didn't geocode. ⌘K looks in the written address too, so the
    panel does: the street and the town as the job's address says them. */
export function panelJobsOf(list: Pick<JobsListData, "rows" | "about" | "addresses"> | null): PanelJob[] {
  const about = list?.about ?? {};
  const addresses = list?.addresses ?? {};
  return (list?.rows ?? [])
    .filter((r) => r.key.startsWith(SM8))
    .map((r) => {
      const uuid = r.key.slice(SM8.length);
      const address = addresses[uuid];
      return {
        uuid,
        number: r.number,
        client: r.client,
        site: r.site,
        kind: r.kind,
        hue: r.hue,
        state: r.state,
        tone: r.tone,
        toBook: r.views.includes("to-book") && !!r.on && r.on >= TO_BOOK_FROM,
        words: address ? `${r.words} ${address.toLowerCase()}` : r.words,
        about: about[uuid] ?? null,
      };
    });
}
