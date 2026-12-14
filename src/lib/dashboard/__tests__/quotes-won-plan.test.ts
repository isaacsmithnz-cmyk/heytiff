import { isStamp, quotesWon, type WonCandidate } from "../quotes-won-plan";

/* Quotes won: jobs made Work Orders in the window that were a quote first
   (Isaac, 11 December 2026: "They must have been a quote first to have won
   it. Work orders don't really count."). */

const job = (uuid: string, over: Partial<WonCandidate>): WonCandidate => ({
  uuid,
  status: "Work Order",
  work_order_date: "2026-12-03 09:12:00",
  quote_date: "0000-00-00 00:00:00",
  quote_sent_stamp: "0000-00-00 00:00:00",
  ...over,
});

test("a quote sent, one only dated, one Tiff wrote; a straight work order is left out", () => {
  const won = quotesWon(
    [
      job("A", { quote_sent_stamp: "2026-11-23 10:00:00" }),
      job("B", { quote_date: "2026-11-20 00:00:00", work_order_date: "2026-12-05 08:00:00", status: "Completed" }),
      job("C-TIFF", { work_order_date: "2026-11-28 08:00:00" }),
      job("D", {}),
    ],
    new Set(["c-tiff"]),
    "2026-11-11",
  );
  expect(won).toEqual([
    { jobUuid: "B", wonOn: "2026-12-05", sentOn: "2026-11-20", done: true },
    { jobUuid: "A", wonOn: "2026-12-03", sentOn: "2026-11-23", done: false },
    { jobUuid: "C-TIFF", wonOn: "2026-11-28", sentOn: null, done: false },
  ]);
});

test("won before the window, or not a work order, isn't won now", () => {
  const sent = { quote_sent_stamp: "2026-10-01 10:00:00" };
  expect(
    quotesWon(
      [job("OLD", { ...sent, work_order_date: "2026-11-10 23:00:00" }), job("Q", { ...sent, status: "Quote" }), job("NODATE", { ...sent, work_order_date: "0000-00-00 00:00:00" })],
      new Set(),
      "2026-11-11",
    ),
  ).toEqual([]);
});

test("ServiceM8's empty date isn't a date", () => {
  expect(isStamp("0000-00-00 00:00:00")).toBe(false);
  expect(isStamp(null)).toBe(false);
  expect(isStamp("")).toBe(false);
  expect(isStamp("2026-11-23 10:00:00")).toBe(true);
});
