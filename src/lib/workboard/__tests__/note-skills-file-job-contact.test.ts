/**
 * @jest-environment node
 */

/* A JOB CONTACT TIFF ADDS IS ONE SERVICEM8 TAKES, AND ONE IT REFUSED IS
   SAID (29 November 2026, the prod walk: "the site contact on 3611 is…" went
   as type "Site Contact", ServiceM8 has none and answered 400, and she said
   "… is a contact on the job"). Names here are made up. */
jest.mock("server-only", () => ({}));
jest.mock("@/app/actions/booking-sm8", () => ({}));
jest.mock("@/app/actions/fleet", () => ({}));
const saves: { contacts: { type: string }[] }[] = [];
let answer: unknown = { ok: true, saved: 1, waiting: 0, failed: [] };
jest.mock("@/app/actions/job-customer", () => ({
  readCustomerForEdit: async () => ({ ok: true, form: { jobUuid: "job-1", contacts: [], company: null, siteAddress: "", billingAddress: null } }),
  saveCustomer: async (_press: string, form: { contacts: { type: string }[] }) => (saves.push(form), answer),
}));
jest.mock("@/app/actions/leave", () => ({}));
jest.mock("@/app/actions/site-notes", () => ({}));
jest.mock("@/lib/dashboard/reminders-query", () => ({}));
jest.mock("@/lib/fleet/query", () => ({}));
jest.mock("@/lib/integrations/sm8-kinds", () => ({}));
jest.mock("@/lib/integrations/sm8-press", () => ({}));
jest.mock("@/lib/jobs/job-stars", () => ({}));
jest.mock("@/lib/mobile/auth", () => ({}));
jest.mock("@/lib/mobile/complete-checked", () => ({}));
jest.mock("@/lib/mobile/day", () => ({}));
jest.mock("@/lib/mobile/schedule-change", () => ({}));
jest.mock("@/lib/mobile/used", () => ({}));
jest.mock("@/lib/mobile/used-plan", () => ({}));
jest.mock("@/lib/mobile/used-read", () => ({}));
jest.mock("@/lib/permissions-server", () => ({ can: async () => true }));
jest.mock("@/lib/quotes/lines-job-server", () => ({}));
jest.mock("@/lib/quotes/lines-server", () => ({}));
jest.mock("@/lib/quotes/session/tools-server", () => ({}));
jest.mock("@/lib/schedule/blocks-store", () => ({}));
jest.mock("@/lib/supabase-server", () => ({}));
jest.mock("@/lib/workboard/note-move-read", () => ({}));
jest.mock("@/lib/workboard/query", () => ({}));
jest.mock("@/lib/workboard/visit-tasks-server", () => ({}));
jest.mock("@/lib/email/proposal-server", () => ({}));
jest.mock("@/lib/customers/find-server", () => ({}));
jest.mock("@/app/actions/job-new", () => ({}));

import { doSkill } from "../note-skills-file";

const ctx = { orgId: "org-1", userId: "auth0|me", staffId: "s-me", press: null };
const o = { today: "2026-11-29", jobLabel: null, receipt: null, who: "" };
const on = { kind: "job" as const, id: "job-1" };
const tess = { kind: "job_contact" as const, name: "Tess Sample", phone: "0400 000 000", email: "", role: "site contact" };

beforeEach(() => {
  saves.length = 0;
  answer = { ok: true, saved: 1, waiting: 0, failed: [] };
});

it("a site contact goes as ServiceM8's JOB contact, the one it has", async () => {
  const r = await doSkill(ctx, tess, 0, on, o);
  expect(saves[0]!.contacts[0]!.type).toBe("JOB");
  expect(r.line).toBe("Tess Sample is a contact on the job.");
});

it("one ServiceM8 refused is said as not added, never as added", async () => {
  answer = { ok: true, saved: 0, waiting: 0, failed: ["ServiceM8 refused the change."] };
  const r = await doSkill(ctx, tess, 0, on, o);
  expect(r.line).toBe("Tess Sample wasn't added: ServiceM8 refused the change.");
});

it("one still going says so", async () => {
  answer = { ok: true, saved: 0, waiting: 1, failed: [] };
  expect((await doSkill(ctx, tess, 0, on, o)).line).toBe("Tess Sample is a contact on the job, on its way to ServiceM8.");
});
