/**
 * @jest-environment node
 */

/* The Wallet's company cards (lib/mobile/wallet): who sees which card, who
   may add, change and report one, and who is told when one is lost. The
   database is a stand-in that records every filter it was handed, so a test
   can see what a read asked for and what a write would have written. */

import type { MobileCtx } from "@/lib/mobile/auth";
import type { Capability } from "@/lib/permissions";

jest.mock("server-only", () => ({}));
jest.mock("@/lib/au-dates", () => ({ ...jest.requireActual("@/lib/au-dates"), todayInAu: () => "2026-11-30" }));

type Call = { table: string; op: string; filters: string[]; values?: unknown };
const calls: Call[] = [];
let cardRows: Record<string, unknown>[] = [];

jest.mock("@/lib/supabase-server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const call: Call = { table, op: "select", filters: [] };
      calls.push(call);
      const result = () => {
        if (table === "company_cards" && call.op === "select") {
          const id = call.filters.find((f) => f.startsWith("eq id "))?.slice(6);
          return id ? { data: cardRows.find((r) => r.id === id) ?? null, error: null } : { data: cardRows, error: null };
        }
        if (table === "company_cards" && call.op === "insert") return { data: { id: "new-card" }, error: null };
        if (table === "staff_profiles") return { data: call.filters.some((f) => f.startsWith("in id")) ? [{ id: "card-sam", full_name: "Sam Lee" }] : { id: "card-sam" }, error: null };
        return { data: [], error: null };
      };
      const q: Record<string, unknown> = {
        select: () => q,
        insert: (v: unknown) => ((call.op = "insert"), (call.values = v), q),
        update: (v: unknown) => ((call.op = "update"), (call.values = v), q),
        delete: () => ((call.op = "delete"), q),
        eq: (c: string, v: unknown) => (call.filters.push(`eq ${c} ${v}`), q),
        is: (c: string, v: unknown) => (call.filters.push(`is ${c} ${v}`), q),
        in: (c: string, v: unknown) => (call.filters.push(`in ${c} ${String(v)}`), q),
        or: (s: string) => (call.filters.push(`or ${s}`), q),
        order: () => q,
        limit: () => q,
        maybeSingle: async () => result(),
        then: (res: (v: unknown) => unknown) => res(result()),
      };
      return q;
    },
  },
}));

let me: string | null = "card-isaac";
jest.mock("@/lib/workboard/projects-query", () => ({ staffIdFor: async () => me }));
jest.mock("@/lib/org/query", () => ({
  orgExpiryWindow: async () => ({ warnDays: 30, email: true }),
  orgBrand: async () => ({ name: "Diamond Air Solutions", website: "diamondair.com.au", phone: null, email: null, abn: null, logoUrl: null, logoTone: null, color: null }),
}));
jest.mock("@/lib/staff/query", () => ({ getStaff: async () => null, listStaffDirectory: async () => [{ id: "card-sam", name: "Sam Lee" }] }));
const told: string[][] = [];
jest.mock("@/lib/mobile/holders", () => ({ staffHolding: async () => ["card-boss"] }));
jest.mock("@/lib/mobile/push", () => ({
  pushToStaff: async (_o: string, ids: string[], m: { title: string; body: string }) => (told.push([...ids, m.title, m.body]), 1),
}));

import { createCard, markCard, readWallet } from "@/lib/mobile/wallet";

const ctx = (caps: Capability[]): MobileCtx => ({ userId: "auth0|x", orgId: "org-diamond", role: "staff", caps: new Set(caps), orgIds: ["org-diamond"] });
const fuel = { id: "fuel", kind: "fuel", label: "Fuel card", last4: "4821", used_for: "Van 2", expires_on: "2028-08-01", holder_staff_id: "card-sam", status: "active" };
const reece = { id: "reece", kind: "account", label: "Reece trade account", last4: "0077", used_for: null, expires_on: null, holder_staff_id: null, status: "active" };

beforeEach(() => {
  calls.length = 0;
  told.length = 0;
  cardRows = [fuel, reece];
  me = "card-isaac";
});

it("shows someone without the register their own cards and the whole team's, and only in their workspace", async () => {
  await readWallet(ctx([]));
  const read = calls.find((c) => c.table === "company_cards")!;
  expect(read.filters).toEqual(["eq org_id org-diamond", "or holder_staff_id.is.null,holder_staff_id.eq.card-isaac"]);
});

it("shows the register's people every card, and words them", async () => {
  const w = await readWallet(ctx(["assets_all"]));
  expect(calls.find((c) => c.table === "company_cards")!.filters).toEqual(["eq org_id org-diamond"]);
  expect(w.canManage).toBe(true);
  expect(w.cards).toEqual([
    { id: "fuel", kind: "fuel", label: "Fuel card", last4: "4821", line: "With Sam, for Van 2", word: null },
    { id: "reece", kind: "account", label: "Reece trade account", last4: "0077", line: "The whole team", word: null },
  ]);
});

it("says the cards can't be read when the table isn't there yet, and still opens", async () => {
  cardRows = null as unknown as Record<string, unknown>[];
  const w = await readWallet(ctx([]));
  expect(w.cards).toBeNull();
});

it("lets only the register's people add a card", async () => {
  const input = { kind: "fuel" as const, label: "Fuel card", last4: "4821", usedFor: null, expiresOn: null, holder: null };
  expect(await createCard(ctx([]), input)).toMatchObject({ ok: false, status: 403 });
  expect(calls.some((c) => c.op === "insert")).toBe(false);
  expect(await createCard(ctx(["assets_all"]), input)).toEqual({ ok: true, id: "new-card" });
  expect(calls.filter((c) => c.op === "insert").map((c) => c.table)).toEqual(["company_cards", "company_card_holds"]);
});

it("lets the holder report their card lost, and tells the register's people", async () => {
  me = "card-sam";
  expect(await markCard(ctx([]), "fuel", "lost")).toEqual({ ok: true, id: "fuel" });
  expect(calls.find((c) => c.op === "update")!.values).toMatchObject({ status: "lost" });
  expect(told).toEqual([["card-boss", "Fuel card •• 4821 is lost", "Sam reported it. Cancel it with the bank or supplier."]]);
});

it("won't let someone report a card they don't hold, or put one back", async () => {
  expect(await markCard(ctx([]), "fuel", "lost")).toMatchObject({ ok: false, status: 404 });
  me = "card-sam";
  expect(await markCard(ctx([]), "fuel", "found")).toMatchObject({ ok: false, status: 403 });
  expect(calls.some((c) => c.op === "update")).toBe(false);
});
