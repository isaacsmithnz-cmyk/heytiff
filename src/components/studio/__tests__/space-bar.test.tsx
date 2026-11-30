/* The subfloor or roof space's bar (the mock "Roof space",
   https://claude.ai/artifact/6ZRwfWLfxh2LxrFunsEeUw, Isaac, 30 November 2026:
   "1"): on 3581 a roof space came up as a chip that followed a floor, a greyed
   chip and a box that said mm. */

import { fireEvent, render, screen } from "@testing-library/react";
import { SpaceBar } from "../air-tools";

const bar = (o: Partial<Parameters<typeof SpaceBar>[0]> = {}) => {
  const onHeight = jest.fn();
  const onFollow = jest.fn();
  render(<SpaceBar kind="over" floorName="first floor" fromPlans={false} byHand={false} onFollow={onFollow} areaM2={65.79} heightMm={null} onHeight={onHeight} {...o} />);
  return { onHeight, onFollow };
};

it("names it, asks for the ceiling to the roof, and says Not set until it's typed", () => {
  const { onHeight } = bar();
  expect(screen.getByText("Roof space")).toBeTruthy();
  expect(screen.getByText("Ceiling to roof")).toBeTruthy();
  expect(screen.getByText("Not set")).toBeTruthy();
  expect(screen.getByText("65.8 m², the first floor's outline")).toBeTruthy();
  /* no chips: where its shape comes from is a fact, and nothing is greyed out */
  expect(screen.queryByRole("button")).toBeNull();
  const box = screen.getByRole("textbox", { name: "Roof space, ceiling to roof, mm" });
  fireEvent.change(box, { target: { value: "900" } });
  fireEvent.blur(box);
  expect(onHeight).toHaveBeenCalledWith(900);
});

it("once drawn by hand, says so and offers the floor's outline back", () => {
  const { onFollow } = bar({ byHand: true, areaM2: 58.7, heightMm: 900 });
  expect(screen.queryByText("Not set")).toBeNull();
  expect(screen.getByText("58.7 m², drawn by hand")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Use the floor's outline" }));
  expect(onFollow).toHaveBeenCalled();
});

it("a subfloor asks for the ground to the floor, and one off the plans goes back to the plans' outline", () => {
  bar({ kind: "under", floorName: "ground floor", fromPlans: true, byHand: true, areaM2: null });
  expect(screen.getByText("Subfloor")).toBeTruthy();
  expect(screen.getByText("Ground to floor")).toBeTruthy();
  expect(screen.getByText("Drawn by hand")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Use the plans' outline" })).toBeTruthy();
});
