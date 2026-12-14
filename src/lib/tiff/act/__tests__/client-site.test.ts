/**
 * @jest-environment node
 */
jest.mock("@/lib/supabase-server", () => ({ supabaseAdmin: {} }));

import { whoAndWhere } from "../client-site";
import { ACT_TOOLS, runActTool, type TurnState } from "../tools";
import { cardLines, cardFrom, type Card } from "../cards";
import type { JobBook } from "../find-job";
import type { Viewer } from "@/lib/tiff/registry";

/* FAKE DATA ONLY: invented clients and streets. A bakery with two shops, its head
   account holding an old job at one of them (as the real one did); a builder with
   no sites; two clients who sound alike; a homeowner. */
const book: JobBook = {
  companies: [
    { uuid: "bakery", name: "Rivers Bakery", parentUuid: null, address: "" },
    { uuid: "bakery-lorem", name: "Rivers Bakery (Lorem St)", parentUuid: "bakery", address: "5A Lorem St, Sampleton NSW 2095" },
    { uuid: "bakery-ipsum", name: "Rivers Bakery (Ipsum Lane)", parentUuid: "bakery", address: "5B Ipsum Ln, Sampleton NSW 2095" },
    { uuid: "dolor", name: "Dolor Building", parentUuid: null, address: "1 Dolor Rd, Loremvale NSW 2000" },
    { uuid: "sam1", name: "Sam Amet", parentUuid: null, address: "3 Amet St, Loremvale NSW 2000" },
    { uuid: "sam2", name: "Sam Amett", parentUuid: null, address: "9 Consec Ave, Loremvale NSW 2000" },
    { uuid: "home", name: "Ana Tempor", parentUuid: null, address: "12 Tempor St, Sampleton NSW 2095" },
    /* two clients kept by a first name alone */
    { uuid: "william", name: "William", parentUuid: null, address: null },
    { uuid: "katherine", name: "Katherine", parentUuid: null, address: "10 Lorem Ave, Sampleton NSW 2095" },
  ],
  jobs: [
    { uuid: "j1", number: "1001", address: "5A Lorem St, Sampleton NSW 2095", status: "Completed", companyUuid: "bakery-lorem", date: "2026-05-01" },
    { uuid: "j2", number: "1002", address: "5A Lorem St, Sampleton NSW 2095", status: "Completed", companyUuid: "bakery", date: "2025-01-01" },
    { uuid: "j3", number: "1003", address: "5B Ipsum Ln, Sampleton NSW 2095", status: "Work Order", companyUuid: "bakery-ipsum", date: "2026-11-01" },
    { uuid: "j4", number: "1004", address: "7 Elit St, Loremvale NSW 2000", status: "Completed", companyUuid: "dolor", date: "2026-02-01" },
  ],
};

describe("who and where", () => {
  it("finds the client's site by the address said, misheard, ahead of the head account's old job there", () => {
    const w = whoAndWhere(book, { client: "Rivers Bakery", place: "5A Lorum Street" });
    expect(w.client?.uuid).toBe("bakery");
    expect(w.site?.uuid).toBe("bakery-lorem");
    expect(w.newSite).toBe(false);
  });
  it("finds the client by a site's own name", () => {
    expect(whoAndWhere(book, { client: "Rivers Bakery Ipsum Lane" }).client?.uuid).toBe("bakery");
  });
  it("makes a new site under a client with sites when none is at the address", () => {
    const w = whoAndWhere(book, { client: "Rivers Bakery", place: "40 Consec Ave, Loremvale" });
    expect(w).toMatchObject({ site: null, newSite: true });
    expect(w.client?.uuid).toBe("bakery");
  });
  it("asks which site when the client has several and no address is said", () => {
    expect(whoAndWhere(book, { client: "Rivers Bakery" }).whichSite).toBe(true);
  });
  it("keeps a client with no sites as it is, at any address", () => {
    const w = whoAndWhere(book, { client: "Dolor Building", place: "88 Amet St, Loremvale" });
    expect(w).toMatchObject({ site: null, newSite: false, whichSite: false });
    expect(w.client?.uuid).toBe("dolor");
  });
  it("asks between two clients who sound alike, unless the address tells them apart", () => {
    expect(whoAndWhere(book, { client: "Sam Amet" }).several.map((c) => c.uuid).sort()).toEqual(["sam1", "sam2"]);
    expect(whoAndWhere(book, { client: "Sam Amet", place: "9 Consec Ave" }).client?.uuid).toBe("sam2");
  });
  it("finds no client for a business whose name only sounds like two kept by a first name (bug 186)", () => {
    expect(whoAndWhere(book, { client: "Bill and Kath Early Learning", place: "Sampleton" })).toMatchObject({ client: null, several: [] });
  });
  it("says whose an address is when it's another client's", () => {
    const w = whoAndWhere(book, { client: "Ana Tempor", place: "5B Ipsum Lane, Sampleton" });
    expect(w.elsewhere).toEqual({ client: "Rivers Bakery", site: "Rivers Bakery (Ipsum Lane)" });
  });
});

describe("a new job's card", () => {
  const newJob = ACT_TOOLS.find((t) => t.name === "propose_new_job")!;
  const state = (): TurnState => ({
    viewer: {} as Viewer,
    nowTime: "09:30",
    book: async () => book,
    team: async () => [],
    customers: async () => [],
    screenJob: null,
    cards: [],
    cardBase: 0,
    pick: null,
    seen: new Map(),
  });

  it("goes on the client's site at that address, as a Work Order for work to do", async () => {
    const st = state();
    const r = await runActTool(st, newJob, { client: "Rivers Bakery", address: "5A Lorum St", work: "Service call", stage: "Work Order" });
    expect(r.ok).toBe(true);
    const c = st.cards[0]!;
    expect(c).toMatchObject({ existingClient: { uuid: "bakery", name: "Rivers Bakery" }, site: { uuid: "bakery-lorem" }, status: "Work Order", address: "5A Lorem St, Sampleton NSW 2095" });
    expect(cardLines(c).slice(0, 2)).toEqual(["New Work Order for Rivers Bakery (already a customer)", "at their site Rivers Bakery (Lorem St)"]);
    expect(c.notes).toContain("On their site Rivers Bakery (Lorem St).");
  });
  it("goes on a new site under the client at a new address", async () => {
    const st = state();
    await runActTool(st, newJob, { client: "Rivers Bakery", address: "40 Consec Ave, Loremvale", work: "Quote for a split", stage: "Quote" });
    expect(st.cards[0]).toMatchObject({ site: { uuid: null, address: "40 Consec Ave, Loremvale" }, status: "Quote" });
  });
  it("asks which site, drafting nothing, when none was said", async () => {
    const st = state();
    const r = await runActTool(st, newJob, { client: "Rivers Bakery", work: "Service call", stage: "Work Order" });
    expect(r.ok).toBe(false);
    expect(String(r.value)).toMatch(/2 sites.*Ask which site/);
    expect(st.cards).toHaveLength(0);
  });
  it("makes a new client when they say it's one, though the name answers to two (bug 186)", async () => {
    const st = state();
    const asked = await runActTool(st, newJob, { client: "Sam Amet", work: "Clean three splits", stage: "Work Order" });
    expect(asked.ok).toBe(false);
    expect(String(asked.value)).toMatch(/new_client true/);
    const r = await runActTool(st, newJob, { client: "Sam Amet", address: "4 Elit St, Loremvale", work: "Clean three splits", stage: "Work Order", new_client: true });
    expect(r.ok).toBe(true);
    expect(st.cards[0]).toMatchObject({ client: "Sam Amet", existingClient: null, address: "4 Elit St, Loremvale", status: "Work Order" });
    expect(st.cards[0]!.site).toBeUndefined();
    expect(cardLines(st.cards[0]!)[0]).toBe("New Work Order for Sam Amet");
  });
  it("keeps its site through the phone and back", () => {
    const c: Card = { id: "c1", kind: "new_job", existingClient: { uuid: "0000aaaa-0000-4000-8000-000000000001", name: "Rivers Bakery" }, site: { uuid: null, name: "40 Consec Ave", address: "40 Consec Ave" }, address: "40 Consec Ave", text: "Quote", status: "Quote", notes: [] };
    expect(cardFrom(JSON.parse(JSON.stringify(c)))?.site).toEqual({ uuid: null, name: "40 Consec Ave", address: "40 Consec Ave" });
    expect(cardFrom({ ...c, site: { uuid: "not a uuid!", name: "x" } })?.site).toBeUndefined();
    expect(cardFrom({ ...c, existingClient: null })?.site).toBeUndefined();
  });
});
