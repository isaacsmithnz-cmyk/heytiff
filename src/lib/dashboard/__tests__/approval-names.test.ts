import { namesFor } from "../approval-names";

/* Two people who share a first name are told apart by their whole name;
   everyone else is their first name. Made-up names. */

test("two Alexes get their whole names, the rest their first", () => {
  const names = namesFor([
    { staffId: "a1", name: "Alex Sample" },
    { staffId: "a2", name: "Alex Example" },
    { staffId: "s1", name: "Sam Testing" },
    { staffId: "a1", name: "Alex Sample" },
  ]);
  expect(names.get("a1")).toBe("Alex Sample");
  expect(names.get("a2")).toBe("Alex Example");
  expect(names.get("s1")).toBe("Sam");
});

test("the same person twice is still one person", () => {
  expect(namesFor([{ staffId: "a1", name: "Alex Sample" }, { staffId: "a1", name: "Alex Sample" }]).get("a1")).toBe("Alex");
});

test("no name at all is Someone", () => {
  expect(namesFor([{ staffId: "x", name: null }]).get("x")).toBe("Someone");
});
