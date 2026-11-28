import { askedForRows, coversOf, requirementsWords } from "../review-covers";
import { reviewOf } from "../review";

/* Asked for (join 3, slice 3): the builder's fine print, traced by Tiff's check. */

const fine = [
  { text: "3-phase, EER 3.0 to 3.5", from: "Drawings, page 27" },
  { text: "Ventilation to AS1668.2-2012", from: "A000" },
  { text: "Coordinate with the mechanical engineer's design", from: "A001" },
];

it("numbers the requirements for her, and nothing when there are none", () => {
  expect(requirementsWords(fine)).toBe(
    "## What the builder's set asks for, numbered\n1. 3-phase, EER 3.0 to 3.5 (Drawings, page 27)\n2. Ventilation to AS1668.2-2012 (A000)\n3. Coordinate with the mechanical engineer's design (A001)",
  );
  expect(requirementsWords([])).toBe("");
});

it("keeps one cover per requirement there is", () => {
  expect(
    coversOf(
      [
        { n: 2, state: "said", by: "Designed to AS1668.2" },
        { n: 1, state: "priced", by: "Both outdoors 3-phase" },
        { n: 2, state: "missing", by: "" },
        { n: 9, state: "priced", by: "x" },
        { n: 3, state: "wrong", by: "" },
      ],
      3,
    ),
  ).toEqual([
    { n: 1, state: "priced", by: "Both outdoors 3-phase" },
    { n: 2, state: "said", by: "Designed to AS1668.2" },
  ]);
});

it("reads as Asked for: each requirement with what covers it, then what's not ours", () => {
  const rows = askedForRows(
    fine,
    ["Fireproof downlight covers"],
    [
      { n: 1, state: "priced", by: "Both outdoors 3-phase" },
      { n: 3, state: "missing", by: "" },
    ],
  );
  expect(rows.map((r) => [r.text.slice(0, 12), r.state, r.by])).toEqual([
    ["3-phase, EER", "priced", "Both outdoors 3-phase"],
    ["Ventilation ", null, ""],
    ["Coordinate w", "missing", ""],
    ["Fireproof do", "notOurs", ""],
  ]);
  expect(askedForRows(fine, [], null).every((r) => r.state === null)).toBe(
    true,
  );
});

it("is kept with the check", () => {
  const r = reviewOf({
    stamp: "s",
    findings: [],
    covers: [{ n: 1, state: "priced", by: "x" }],
  });
  expect(r?.covers).toEqual([{ n: 1, state: "priced", by: "x" }]);
  expect(reviewOf({ stamp: "s", findings: [] })).not.toHaveProperty("covers");
});
