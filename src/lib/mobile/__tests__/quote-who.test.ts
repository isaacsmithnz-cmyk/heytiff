/* Who hears that a quote is theirs to do: the person a "Quote needed first" picks, once (Alex, job 3580, 30 November 2026). */
jest.mock("server-only", () => ({}));
jest.mock("@/lib/supabase-server", () => ({ supabaseAdmin: {} }));
import { quoterToTell } from "../quote-who";
import { endingOf } from "../visit-ending-plan";

const quote = (quoteWho?: string) => endingOf({ answer: "quote_first", detail: { quoteWords: "Swap the pump", ...(quoteWho ? { quoteWho } : {}) } })!;

test("the person first picked is told", () => {
  expect(quoterToTell(null, quote("Luke Brown"))).toBe("Luke Brown");
  expect(quoterToTell({ answer: "coming_back", detail: { waiting: "parts" } }, quote("Luke Brown"))).toBe("Luke Brown");
});

test("the same person again rings nobody; someone else is told", () => {
  expect(quoterToTell({ answer: "quote_first", detail: { quoteWho: "Luke Brown" } }, quote("luke brown"))).toBeNull();
  expect(quoterToTell({ answer: "quote_first", detail: { quoteWho: "Luke Brown" } }, quote("Sam Lee"))).toBe("Sam Lee");
});

test("nobody picked, or another answer, tells nobody", () => {
  expect(quoterToTell(null, quote())).toBeNull();
  expect(quoterToTell(null, endingOf({ answer: "finished", detail: { quoteToo: true, quoteWords: "x" } })!)).toBeNull();
});
