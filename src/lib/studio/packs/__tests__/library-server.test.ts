/* Design's start screen keeps its library for five minutes (2 December
   2026): reading every brand's files off disk was the slowest part of
   opening Design, on every open. */

const installed = jest.fn();
const withOverrides = jest.fn();
jest.mock("../server", () => ({ installedPacks: () => installed() }));
jest.mock("../overrides-server", () => ({
  loadPackWithOverrides: (brand: string, version: string) => withOverrides(brand, version),
}));
jest.mock("../library", () => ({
  libraryManifest: (packs: unknown[]) => ({ count: packs.length }),
}));

import { studioLibrary } from "../library-server";

beforeEach(() => {
  jest.useFakeTimers();
  installed.mockReset().mockResolvedValue([{ brand: "acme", version: "2026.1" }]);
  withOverrides.mockReset().mockResolvedValue({ meta: {}, pack: {} });
});
afterEach(() => jest.useRealTimers());

it("reads the packs once, keeps them five minutes, then reads again", async () => {
  jest.setSystemTime(new Date("2026-12-02T10:00:00Z"));
  expect(await studioLibrary()).toEqual({ count: 1 });
  await studioLibrary();
  jest.setSystemTime(new Date("2026-12-02T10:04:59Z"));
  await studioLibrary();
  expect(installed).toHaveBeenCalledTimes(1);

  jest.setSystemTime(new Date("2026-12-02T10:05:01Z"));
  await studioLibrary();
  expect(installed).toHaveBeenCalledTimes(2);
});

it("forgets a read that failed, so the next open tries again", async () => {
  jest.setSystemTime(new Date("2026-12-02T11:00:00Z"));
  installed.mockRejectedValueOnce(new Error("disk"));
  await expect(studioLibrary()).rejects.toThrow("disk");
  expect(await studioLibrary()).toEqual({ count: 1 });
});
