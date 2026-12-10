/** @jest-environment node */
/* The crew's week carries the job being booked, so Book a visit says up front
   what booking it does (Isaac, 10 December 2026, 3260: "It can stay completed
   probably, it may be warranty"). */

jest.mock("server-only", () => ({}));

const jobRows: Record<string, unknown>[] = [];
jest.mock("@/lib/supabase-server", () => ({
  supabaseAdmin: {
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        in: () => q,
        limit: async () => ({ data: jobRows, error: null }),
      };
      return q;
    },
  },
}));
jest.mock("@/lib/integrations/sm8-writes", () => ({ readSm8WriteState: async () => null }));
jest.mock("../schedule-crew", () => ({
  crewOf: async () => [{ uuid: "aaaaaaaa-0000-4000-8000-000000000001", name: "Isaac" }],
  titlesOf: async () => new Map(),
}));
jest.mock("../free-days", () => ({ readDaysOf: async () => new Map() }));

import { readCrewWeek } from "../crew-days";
import type { MobileCtx } from "../auth";

const ctx = { orgId: "org-1" } as MobileCtx;
const JOB = "0b1e0b1e-0000-4000-8000-000000009001";
const ask = (job: string | null) => ({ from: "2026-12-07", count: 7, job, skip: [], minutes: null });

beforeEach(() => {
  jobRows.length = 0;
});

describe("the job on the crew's week", () => {
  it("a Completed job is bookable, with the day it was completed", async () => {
    jobRows.push({ status: "Completed", active: 1, completion_date: "2026-10-29 20:13:14" });
    expect((await readCrewWeek(ctx, ask(JOB)))?.job).toEqual({ status: "Completed", completed: "2026-10-29", bookable: true });
  });

  it("a Work Order is bookable and has no completed day", async () => {
    jobRows.push({ status: "Work Order", active: 1, completion_date: null });
    expect((await readCrewWeek(ctx, ask(JOB)))?.job).toEqual({ status: "Work Order", completed: null, bookable: true });
  });

  it("an Unsuccessful job, or one taken out, isn't", async () => {
    jobRows.push({ status: "Unsuccessful", active: 1, completion_date: null });
    expect((await readCrewWeek(ctx, ask(JOB)))?.job).toMatchObject({ status: "Unsuccessful", bookable: false });
    jobRows[0] = { status: "Work Order", active: 0, completion_date: null };
    expect((await readCrewWeek(ctx, ask(JOB)))?.job).toMatchObject({ bookable: false });
  });

  it("says nothing of a job when none is asked for, or the mirror hasn't it", async () => {
    expect((await readCrewWeek(ctx, ask(null)))?.job).toBeNull();
    expect((await readCrewWeek(ctx, ask(JOB)))?.job).toBeNull();
  });
});
