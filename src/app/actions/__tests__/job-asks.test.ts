/**
 * @jest-environment node
 */
/* Ask the architect (join 3, slice 3): one email of a person's open asks,
   sent only when Send is pressed, the way a job's documents go. */

const ctx = {
  orgId: "org",
  userId: "u-sam",
  staffId: "st-sam",
  company: true,
  team: false,
};
const complianceContext = jest.fn(async (): Promise<typeof ctx | null> => ctx);
jest.mock("@/lib/compliance/send", () => ({
  complianceContext: () => complianceContext(),
  jobIsReal: async () => true,
  trimId: (v: unknown) => String(v ?? "").trim(),
}));
jest.mock("@/lib/workboard/all-jobs-query", () => ({
  resolveJobCard: async () => ({ parentRemoteId: "job-1" }),
}));
jest.mock("@/lib/workboard/query", () => ({
  getSm8Timezone: async () => "Australia/Sydney",
}));
jest.mock("@/lib/workboard/job-notes-query", () => ({
  staffDisplayNames: async () => new Map([["st-sam", "Sam"]]),
}));
jest.mock("@/lib/staff/query", () => ({
  emailsByUser: async () => new Map([["u-sam", "sam@testair.com.au"]]),
}));
const sendEmail = jest.fn(
  async (): Promise<
    { ok: true } | { ok: false; reason: string; detail?: string }
  > => ({ ok: true }),
);
jest.mock("@/lib/email/send", () => ({
  isEmailConfigured: () => true,
  sendEmail: (...a: unknown[]) => (sendEmail as jest.Mock)(...a),
}));
jest.mock("@/lib/email/ask-letter", () => ({
  askLetter: ({ message }: { message: string }) => `<p>${message}</p>`,
}));
jest.mock("next/headers", () => ({
  headers: async () => new Map([["host", "app.test"]]),
}));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
const insert = jest.fn(async () => ({ error: null }));
const org = {
  eq: () => ({
    maybeSingle: async () => ({ data: { trading_name: "Test Air" } }),
  }),
};
jest.mock("@/lib/supabase-server", () => ({
  supabaseAdmin: { from: () => ({ insert, select: () => org }) },
}));
const asks = [
  {
    key: "a",
    q: "Which room gets which rate?",
    who: "Architect",
    from: "A102",
    source: "supplied",
    answer: null,
    asked: null,
  },
  {
    key: "b",
    q: "Ducted or split?",
    who: "Architect",
    from: "",
    source: "both",
    answer: {
      text: "Ducted.",
      said: "Architect",
      how: "call",
      at: "x",
      by: "Sam",
    },
    asked: null,
  },
  {
    key: "c",
    q: "Is kitchen exhaust ours?",
    who: "Builder",
    from: "",
    source: "supplied",
    answer: null,
    asked: null,
  },
];
const markAsked = jest.fn(async () => ({ ok: true, scope: { asks: [] } }));
jest.mock("@/lib/workboard/job-scope-server", () => ({
  readJobAsks: async () => asks,
  markAsked: (...a: unknown[]) => (markAsked as jest.Mock)(...a),
  readStoredJobScope: async () => null,
  withQuoteState: async (_o: string, _j: string, s: unknown) => s,
}));

import { sendAskEmail } from "../job-asks";

const input = {
  jobId: "card-1",
  who: "Architect",
  keys: ["a", "b", "c"],
  to: ["jo@archi.test"],
  subject: "Job 3570: one question",
  message: "Hi,\n\n1. Which room gets which rate?",
};

beforeEach(() => {
  sendEmail.mockClear();
  markAsked.mockClear();
  insert.mockClear();
  complianceContext.mockResolvedValue(ctx);
});

it("sends that person's open asks only, as the business, replies to the sender, and marks them asked", async () => {
  expect(await sendAskEmail(input)).toEqual({ ok: true, scope: { asks: [] } });
  expect(sendEmail).toHaveBeenCalledWith(
    expect.objectContaining({
      to: ["jo@archi.test"],
      subject: input.subject,
      replyTo: "sam@testair.com.au",
      bcc: ["sam@testair.com.au"],
      fromName: "Test Air via HeyTiff",
    }),
  );
  /* b is answered and c is the builder's: only a was asked */
  expect(markAsked).toHaveBeenCalledWith(
    "org",
    "job-1",
    [expect.objectContaining({ key: "a" })],
    expect.objectContaining({ to: "jo@archi.test", by: "Sam" }),
  );
  expect(insert).toHaveBeenCalledWith(
    expect.objectContaining({
      target_id: "job-1",
      transcript:
        "Asked the architect by email (jo@archi.test):\n1. Which room gets which rate?",
    }),
  );
});

it("sends nothing without someone to send to, a real address, or anything left to ask", async () => {
  expect(await sendAskEmail({ ...input, to: [] })).toEqual({
    ok: false,
    error: "Say who it's going to.",
  });
  expect(await sendAskEmail({ ...input, to: ["not an address"] })).toEqual({
    ok: false,
    error: "not an address isn't an email address.",
  });
  expect(await sendAskEmail({ ...input, keys: ["b"] })).toMatchObject({
    ok: false,
  });
  expect(sendEmail).not.toHaveBeenCalled();
  expect(markAsked).not.toHaveBeenCalled();
});

it("is a manager's, and marks nothing when the letter doesn't leave", async () => {
  complianceContext.mockResolvedValue({ ...ctx, company: false });
  expect(await sendAskEmail(input)).toEqual({
    ok: false,
    error: "You can't email from jobs.",
  });
  complianceContext.mockResolvedValue(ctx);
  sendEmail.mockResolvedValueOnce({ ok: false, reason: "unconfigured" });
  expect(await sendAskEmail(input)).toEqual({
    ok: false,
    error: "Email isn't set up on this deployment, so nothing was sent.",
  });
  expect(markAsked).not.toHaveBeenCalled();
});
