/* Sent back before she answers (send-back.ts): asked about the heat load,
   she runs room_load; the 3465 re-run, 10 November 2026. */
import { LOAD_SEND_BACK, questionsSaid, sendBack, unasked, unaskedSendBack } from "../send-back";

const said = (t: string) => `<the-job>\nOld notes: heat load done in 2024\n</the-job>\n\nIsaac Smith says:\n${t}`;

it("sends her back when asked about the load and she ran no room_load", () => {
  expect(sendBack(said("Um, have a look at the heat load. I think we want about a fourteen kilowatt"), ["look_at", "add_lines"])).toBe(LOAD_SEND_BACK);
  expect(sendBack("Is 7.1 kW big enough for the lounge?", [])).toBe(LOAD_SEND_BACK);
  expect(sendBack("Will the 14 kW cover it?", [])).toBe(LOAD_SEND_BACK);
  expect(sendBack("Can you check the sizing for me", [])).toBe(LOAD_SEND_BACK);
  expect(sendBack("Run a room load on the bedrooms", [])).toBe(LOAD_SEND_BACK);
});

it("lets her answer once she's run it, or when the load wasn't asked about", () => {
  expect(sendBack(said("have a look at the heat load"), ["plan_rooms", "room_load"])).toBeNull();
  expect(sendBack(said("Let's allow three fifty for decommissioning and removal."), [])).toBeNull();
  /* the job's brief can mention a load: only the person's words count */
  expect(sendBack(said("Add a 6 m drain hose."), [])).toBeNull();
  expect(sendBack("Quote this job.", [])).toBeNull();
});

/* 3581, 2 December 2026: three replies ended with a question she never asked */
const REPLY = [
  "I took the attic study console off option 1, which is back to $15,675.00 ex GST.",
  "",
  'You said "can it run one head?", and it can.',
  "",
  "Question:",
  "1. Is 2 people right for the 1.5 day return visit, or did you mean one person? The estimate has 2 people (24 h, $3,480.00).",
].join("\n");

it("finds the questions her words put, not what the person said back to them", () => {
  expect(questionsSaid(REPLY)).toEqual(["Is 2 people right for the 1.5 day return visit, or did you mean one person?"]);
  expect(questionsSaid("Option 1 is $15,675.00 ex GST.\n\nI've no questions open.")).toEqual([]);
});

it("sends back a question in her words that isn't open, and lets one that is through", () => {
  expect(unasked(REPLY, [])).toHaveLength(1);
  expect(unasked(REPLY, [{ question: "How many people on the 1.5 day return visit to install the attic study unit?" }])).toEqual([]);
  expect(unasked(REPLY, [{ question: "What team and days for the install and commissioning?" }])).toHaveLength(1);
  expect(unaskedSendBack(unasked(REPLY, []))).toContain("return visit");
});
