/* Draw your own in the app: it says "ready", takes the piece the app hands it (through the bridge or a posted
   message), and hands back what's saved, or null when it's put away. */

import { act, render } from "@testing-library/react";

const loaded: unknown[] = [];
let send: ((o: unknown) => void) | null = null;
const destroyed = jest.fn();
jest.mock("../ui", () => ({
  mountDrawOwn: (_el: HTMLElement, s: (o: unknown) => void) => {
    send = s;
    return { load: (p: unknown) => loaded.push(p), destroy: destroyed };
  },
}));

import { DrawOwn } from "../draw-own";

const said: string[] = [];
beforeEach(() => {
  said.length = 0;
  loaded.length = 0;
  send = null;
  window.ReactNativeWebView = { postMessage: (m) => said.push(m) };
});
afterEach(() => {
  delete window.ReactNativeWebView;
});

it("says ready, takes the piece the app hands it, and hands back what's saved", () => {
  const { unmount } = render(<DrawOwn />);
  expect(said).toEqual(["ready"]);
  act(() => window.heytiffDraw!({ qty: 2, note: "x" }));
  expect(loaded).toEqual([{ qty: 2, note: "x" }]);
  act(() => send!({ p: { X: 1 }, pic: "data:image/png;base64,AA", qty: 2, note: "x" }));
  expect(JSON.parse(said[1])).toEqual({ draw: { p: { X: 1 }, pic: "data:image/png;base64,AA", qty: 2, note: "x" } });
  act(() => send!(null));
  expect(JSON.parse(said[2])).toEqual({ draw: null });
  unmount();
  expect(destroyed).toHaveBeenCalled();
  expect(window.heytiffDraw).toBeUndefined();
});

it("takes a posted message too, for the app's web build in a frame, and nothing else", () => {
  render(<DrawOwn />);
  act(() => {
    window.dispatchEvent(new MessageEvent("message", { data: "something else" }));
    window.dispatchEvent(new MessageEvent("message", { data: { heytiff3d: {} } }));
    window.dispatchEvent(new MessageEvent("message", { data: { heytiffDraw: { qty: 4 } } }));
  });
  expect(loaded).toEqual([{ qty: 4 }]);
});
