/**
 * @jest-environment node
 */

/* A paper Tiff couldn't read comes back as an empty draft with why, in words, so
   the phone says more than "Tiff couldn't read it" (bug 147, Isaac, 29 November
   2026: the New vehicle screen said only that, whatever had gone wrong). */

let rego: unknown;
jest.mock("server-only", () => ({}));
jest.mock("@/app/actions/fleet", () => ({ addLog: jest.fn(), recordRenewal: jest.fn(), saveVehicle: jest.fn() }));
jest.mock("@/app/actions/fleet-ai", () => ({
  readRegoCertificate: async () => {
    if (rego instanceof Error) throw rego;
    return rego;
  },
  readRenewalDocument: async () => ({ ok: false, reason: "no-key" }),
  readServiceRecord: async () => ({ ok: false, reason: "Unsupported file type." }),
}));
jest.mock("@/lib/documents/upload-slots", () => ({ landSlot: jest.fn(), openSlot: jest.fn() }));
jest.mock("@/lib/fleet/query", () => ({ staffProfileIdFor: jest.fn() }));
jest.mock("@/lib/mobile/auth", () => ({ actAsPhoneUser: (_ctx: unknown, fn: () => Promise<unknown>) => fn() }));

import { readPaper } from "@/lib/mobile/vehicle-papers";
import type { MobileCtx } from "@/lib/mobile/auth";

const ctx = { orgId: "o", userId: "u" } as unknown as MobileCtx;
const read = (what: string) => readPaper(ctx, { what, data: "abc", mediaType: "image/jpeg" });

describe("readPaper", () => {
  it("says why a certificate wasn't read", async () => {
    rego = { ok: false, reason: "Tiff is busy — try again in a minute." };
    expect(await read("new")).toEqual({ ok: true, value: { read: false, fields: {}, reason: "Tiff is busy — try again in a minute." } });
  });

  it("says a read that threw couldn't be completed", async () => {
    rego = new Error("boom");
    expect(await read("new")).toEqual({ ok: true, value: { read: false, fields: {}, reason: "Tiff couldn't complete that." } });
  });

  it("puts no key in words", async () => {
    expect(await read("rego")).toEqual({ ok: true, value: { read: false, fields: {}, reason: "Tiff isn't set up to read papers yet." } });
  });

  it("passes a service record's reason through", async () => {
    expect(await read("service")).toEqual({ ok: true, value: { read: false, fields: {}, reason: "Unsupported file type." } });
  });

  it("gives what she read, with no reason", async () => {
    rego = { ok: true, plate: "ABC123", make: "Toyota" };
    expect(await read("new")).toEqual({ ok: true, value: { read: true, fields: { plate: "ABC123", make: "Toyota" } } });
  });
});
