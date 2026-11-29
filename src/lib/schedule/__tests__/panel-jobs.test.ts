import { panelJobsOf } from "../panel-jobs";
import type { JobsListRow } from "@/lib/workboard/jobs-list";

/* THE SCHEDULE'S JOBS PANEL FINDS A JOB BY ITS ADDRESS (bug 133, Isaac, 27
   November 2026: "whats going on with search?" over "urunga" finding
   nothing). Its words were the Jobs list's, whose suburb is ServiceM8's
   geocoded town: empty where the address didn't geocode, so a job whose
   address says the town was never found by it. ⌘K looks in the address;
   the panel does too. */

const row = (over: Partial<JobsListRow> & { key: string }): JobsListRow => ({
  href: "/dashboard/jobs/x",
  number: "4101",
  numberOurs: false,
  client: "Example Holdings",
  site: null,
  kind: "Install",
  hue: "purple",
  state: "Waiting on a day",
  tone: "look",
  next: "Raised 2 Nov",
  on: "2026-11-02",
  ahead: false,
  who: [],
  valueCents: null,
  views: ["all", "to-book"],
  words: "4101 example holdings install",
  ...over,
});

describe("the panel's words", () => {
  it("take in the job's written address, so its street and town find it", () => {
    const [job] = panelJobsOf({
      rows: [row({ key: "sm8:j-1" })],
      addresses: { "j-1": "12 Example Rd Urunga NSW 2455" },
    });
    expect(job.words).toContain("urunga");
    expect(job.words).toContain("example rd");
    expect(job.words).toContain("4101 example holdings");
  });

  it("keep the list's own words for a job without an address, and only ServiceM8 jobs", () => {
    const jobs = panelJobsOf({
      rows: [row({ key: "sm8:j-2" }), row({ key: "agreement:a-1" })],
      addresses: {},
    });
    expect(jobs.map((j) => j.uuid)).toEqual(["j-2"]);
    expect(jobs[0].words).toBe("4101 example holdings install");
  });
});
