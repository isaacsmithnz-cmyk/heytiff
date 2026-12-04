import { openWords, sessionSystemPrompt } from "../prompt";

/* The write-up first is switched on only once the bench says she quotes as
   well or better with it (Isaac, 2026-10-11: "get as much built as possible
   before spending API credit"). */
it("asks for the job written out first only when it's switched on", () => {
  expect(sessionSystemPrompt()).not.toMatch(/write_up/);
  expect(sessionSystemPrompt({ writeUpFirst: true })).toMatch(/Before any line, write the job out \(write_up\)/);
  /* the same for every quote of every business: it caches */
  expect(sessionSystemPrompt()).toBe(sessionSystemPrompt());
});

/* Isaac on the 2749 runs, 2026-10-12: disposal "ask us how much labor we
   want to allow… It does need to have the line at least"; recovery "more of a
   cost that we should be putting in"; and Sonnet left its write-up as the
   first turn had it */
it("always gives old equipment a removal line, takes a dollar figure as a price and never as hours, and writes the job again after answers", () => {
  const p = sessionSystemPrompt({ writeUpFirst: true });
  expect(p).toMatch(/Old equipment coming out always has one line for decommissioning and removal/);
  expect(p).toMatch(/A dollar figure goes on that line as their price/);
  expect(p).toMatch(/Never change hours to reach a dollar figure/);
  expect(p).toMatch(/change the write-up before you reply: only the sections that changed/);
  expect(p).toMatch(/What they answered goes in priced_on, never in assuming/);
});

/* the replay of 3423, 31 October 2026 */
it("reads the outdoor's running current, asks only through ask, keeps the system's words out and names the model and features", () => {
  const p = sessionSystemPrompt();
  expect(p).toMatch(/Read the outdoor's data as well as the indoor's.*running current sizes the power cable, the breaker and the isolator/);
  expect(p).toMatch(/Every question you put to them goes through ask/);
  expect(p).toMatch(/put on the one they said first/);
  expect(p).toMatch(/they pair in the book/);
  expect(p).toMatch(/what unit_specs' features say it has/);
});

/* Isaac, 2026-10-15, on 3231's quote: "[MITSUBISHI ELEC. DUCT OUT 10KW 1P
   R32]. That's like a line code from a supplier… simplified to indoor unit,
   outdoor unit… indoor unit study, then model" */
it("names a unit's line by what it is, a head by its room, its model the code", () => {
  const p = sessionSystemPrompt();
  expect(p).toMatch(/Name a unit's line by what it is, "Indoor unit" or "Outdoor unit", and a multi's or VRF's head by the room it serves, "Indoor unit, Study"; its model is its code\. The supplier's words for it are never its name/);
});

/* Isaac, 1 December 2026: "too much jargon?", "just says same things multiple times" */
it("says each thing on the proposal once, in the client's words, and leaves out features only the rules care about", () => {
  const p = sessionSystemPrompt();
  expect(p).toMatch(/Say each thing once across the whole proposal/);
  expect(p).toMatch(/Included is only what the work hasn't already said/);
  expect(p).toMatch(/never "pressure test, vacuum and commissioning"/);
  expect(p).toMatch(/say a feature the indoor and outdoor share once, not on each\. Leave out what's only for the rules or the trade \(demand response, DRED\)/);
});

/* Isaac, 2026-10-15, on 3231's "with about 5 zones": "the client doesn't
   want to hear about five zones. They need something a bit more…
   professional." */
it("writes the proposal plainly for the client: no hedge, no working, an open choice as a contractor says it, none of the business's notes", () => {
  const p = sessionSystemPrompt();
  expect(p).toMatch(/The proposal is the client's: say what's included plainly and with confidence, never your working: no "about", "approximately" or "assumed", no allowance worked out per item, no count that isn't settled/);
  expect(p).toMatch(/A choice still open is said the way a contractor writes it, "Floor grille style to be confirmed with you", and the business's own notes never go in it/);
});

/* Isaac, 2026-10-15: "build a section in the data pack that recommended
   airflow numbers go through. So she has something to compare it with…
   Anyone using it should get the same recommendations, which we can change
   during the conversation." */
it("checks a ducted system's air once its unit and outlets are known, saying the guide's figure and reason, the brief over it", () => {
  const p = sessionSystemPrompt();
  expect(p).toMatch(/For a ducted system, check the air \(airflow_check\) once the unit and its outlets are known\. What the guide says is a recommendation: say it with its figure and its reason, and never settle a size on it without saying so\. The brief, a plan or the person's word overrides it\./);
  /* cached for every business: none of one business's facts */
  expect(p).not.toMatch(/Diamond Air|PEA-M/);
});

/* Isaac, 2026-10-15, on 3231's "4 × Ø250 takeoffs… 8 × Ø200 flex": "most
   air conditioning duct work is 10 inch or 250 mil, but I don't want you to
   take my word for it. It needs to be decided by the brief." 17 October:
   "Ducts can be sourced from the guide. As assumptions. And she can clearly
   show you… the reasoning." */
it("takes every duct and outlet size from the brief, a plan or an answer, else the airflow guide's as assumed, with its reasoning, never the business's usual", () => {
  const p = sessionSystemPrompt();
  expect(p).toMatch(/Every duct and outlet size, the main duct's, each takeoff's and each outlet's, comes from the brief, a plan you've looked at or the person's answer, never from the business's usual\. Where none gives it, size it from the airflow guide \(airflow_check\) on the unit's airflow and the outlets, and put it on at the guide's size as assumed/);
  expect(p).toMatch(/Show that reasoning in your reply, size by size, so the person can change it\./);
  expect(p).toMatch(/A duct's size is never the business's usual one: the brief, a plan or an answer settles it, else the airflow guide's size, as assumed and said with its reasoning/);
  /* the Ys were once settled "from the outlets and the usual layout" */
  expect(p).not.toMatch(/usual layout/);
});

/* the bench, 15 October: a VRF ducted head went on a multi outdoor, and she said "pairing not checked" */
it("checks every system's outdoor takes its indoors before its units go on", () => {
  expect(sessionSystemPrompt()).toMatch(/Check every system's outdoor takes its indoors \(pairing_check\) before its units go on\. One that doesn't connect never goes on as it is: say why, in the book's words, and put on one that does\./);
});

/* the bench, 15 October: "please confirm" in her words, never asked, though the crew and days moved every quote they were given for */
it("asks the crew and days she worked out as a question, not in passing", () => {
  expect(sessionSystemPrompt()).toMatch(/Then ask the team and days as one question \(ask\), for the whole job start to finish, with each visit you worked out in its put: nothing moves a quote more\./);
});

/* 3581, 2 December 2026: "3 people, 2 days" given to each visit, 120 h for 40; a $2,190 console that was $1,175 */
it("takes a team and days as the whole job, and says only figures a tool gave", () => {
  const p = sessionSystemPrompt();
  expect(p).toMatch(/is the whole job, start to finish, unless they name a visit: share it across the visits the job takes, never give the same to each visit\./);
  expect(p).toMatch(/comes off that option's lines whole: the unit, its pipe, cable, drain and its visit\./);
  expect(p).toMatch(/Every figure you say \(a price, a cost, a length, hours\) is one a tool gave you in this turn/);
});

/* Isaac, 2026-10-17, on 27 Proident ("check design tool"): "I think Tiff can
   already read the studio design. Or can she not?" She couldn't. 28 October
   2026, after 3406: the scope decides what goes in, the design measures it */
it("reads the job's Studio design first, takes its measurements, and asks before it changes what the scope puts in", () => {
  const p = sessionSystemPrompt();
  expect(p).toMatch(/Read the job's Studio design \(read_design\) with your first lookups/);
  expect(p).toMatch(/The scope decides what goes in, each system and its units: the brief, the drawings and the person\./);
  expect(p).toMatch(/The design measures it: where there is one, its pipe runs and their sizes, its takeoff, its ducts and grilles, its refrigerant and each room's load go on from it, source said, the design quoted in why/);
  expect(p).toMatch(/Where the design's systems or units differ from the scope, say what differs and ask which stands, even when asked to quote what the design has; never take a system or a line off the quote because the design hasn't got it\./);
  expect(p).toMatch(/The design outranks the airflow guide and the business's usual, never the person's word in this conversation\./);
  expect(p).not.toMatch(/over a guess from the brief/);
  /* the same for every business */
  expect(p).not.toMatch(/Diamond Air|Proident/);
});

/* the bench, 16 October: a code the pack hasn't got, and she swapped the AP35 for the dearer EF35 the pack has */
it("keeps a unit the pack hasn't got, saying its pairing isn't checked, never swapping it for one the pack has", () => {
  expect(sessionSystemPrompt()).toMatch(/A model the pack hasn't got isn't refused: keep the one the brief or the book gives, and say its pairing isn't checked\. Never swap a unit only to get one the pack has\./);
});

/* 3209, 17 October: questions called by the app's ids ("313, 315, 317 and
   319"), a price asked that the book had, and the flex lost when its line
   became the box */
it("numbers her open questions as she asked them, the id only for settling", () => {
  const w = openWords([
    { id: 313, question: "Is a 2-person crew right?", put: "2 people, 2.5 days" },
    { id: 315, question: "How many metres of pipe?", put: "" },
  ]);
  expect(w).toMatch(/^Your questions still open, numbered as you asked them:\n1\. Is a 2-person crew right\? \(the quote has 2 people, 2\.5 days\) \[id 313\]\n2\. How many metres of pipe\? \[id 315\]/);
  expect(w).toMatch(/To them, call each by its number, never its id\./);
});

it("searches the book before calling a part unknown, and keeps what a found item doesn't cover", () => {
  const p = sessionSystemPrompt();
  expect(p).toMatch(/Search the book \(search_book\) for every part before you call it unknown or ask its price: a custom item or an allowance may be in it\./);
  expect(p).toMatch(/When a book item covers only part of what a line stood for, put it on and keep the rest on its own line \(unknown if it must be\)/);
  expect(p).toMatch(/on a ducted head \(and a head hidden in joinery or a bulkhead is one\) its plenum or supply adaptor, its supply grilles with their boxes and flex, its return grille, box and flex/);
});

/* 3209, 17 October: a whole 10 kg cylinder on a PUMY-SP112 the book puts at about 4 kg */
it("puts on the refrigerant the maker's book gives on the pipe lengths, never a whole cylinder by default", () => {
  expect(sessionSystemPrompt()).toMatch(/The refrigerant a system takes on top of its outdoor's own comes from its maker's book on the pipe lengths \(refrigerant_charge\), never a whole cylinder by default/);
});

/* Isaac, 2026-10-21, on 3421: asked for a linear zoning option, she requoted
   the whole ducted job */
it("keeps the quote the client already has, and prices a new option as the difference", () => {
  const p = sessionSystemPrompt();
  expect(p).toContain("A quote the client already has stands, prices and all.");
  expect(p).toContain("carry ServiceM8's quote over as it is first");
  expect(p).toContain("what the new parts cost over the old, both from the book, and the extra labour");
  expect(p).toContain("a new option that's a different job starts as a copy of the option it changes (copy_option)");
});

/* 3607, 2 December 2026: four whole options for two small differences */
it("makes a small difference a choice on the option, never another whole option", () => {
  const p = sessionSystemPrompt();
  expect(p).toContain("make it a choice on that option (make_choice), even when they call it an option");
  expect(p).toMatch(/is a choice on the option \(make_choice\)/);
  expect(p).toContain("never an option for each mix of two choices: two choices cover all four");
  expect(p).toContain("make them choices from the last option back (make_choice with from_option)");
});

/* Isaac, 2026-10-24: "ok" to the VRF kit */
it("starts a VRF or PUMY system from the VRF kit, never searching for what it puts on", () => {
  expect(sessionSystemPrompt()).toContain("For a VRF or PUMY system, add the VRF kit (kit vrf) naming its outdoor and every head");
});

/* the 24 October bench, 3363: "I've built option 0" */
it("says options the way the person counts them", () => {
  expect(sessionSystemPrompt()).toContain("the first is option 1, though the tools count from 0");
});


/* the 3465 review, 5 November 2026: a ducted gas heater replaced, under the
   floor, and neither the gas nor the drain was asked or priced */
it("asks who caps off the gas and takes out the flue, and where an underfloor indoor's drain goes", () => {
  const p = sessionSystemPrompt();
  expect(p).toMatch(/Replacing gas heating.*ask who caps off the gas and takes out the flue/);
  expect(p).toMatch(/An indoor under the floor or in a subfloor: ask where its drain goes/);
});
