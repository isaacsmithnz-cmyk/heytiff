/* Customer details in ServiceM8 — the decisions, pure (customer details to
   ServiceM8).

   The job card's customer dialog saves as a set of record changes, each its
   own queued row (kind "customer"), each to one ServiceM8 record:

     jobcontact  a person on the job, with their role: added (under a uuid
                 chosen when the row was queued), changed, or removed
     company     the client's (or site's) name and address, changed
     job         the job's billing address and its site address
                 (job_address), changed

   Paths, fields and scopes read off ServiceM8's reference on 2026-10-03:
   jobcontact.json and jobcontact/{uuid}.json (manage_job_contacts; DELETE
   sets active to 0), company/{uuid}.json (manage_customers; `name`
   required on an update), job/{uuid}.json (manage_jobs; `status` required
   on an update, so the sender reads it live and sends it back unchanged).
   Updates change only the fields sent. `job_address` is the same field a
   new job is made with (sm8-job-plan's jobBody); the site was never changed
   after that until the phone's Contact sheet (Isaac, 17 November 2026, bug
   26: "Contact and address should be editable").

   ONE ROW PER RECORD PER SAVE (sm8_writes' dedupe_key):
   customer:<the dialog's press id>:<object>:<record uuid>. */

import { CUSTOMER_WORDS } from "./sm8-customer-words";

export { CUSTOMER_WORDS };

export type CustomerObject = "jobcontact" | "company" | "job";
export type CustomerOp = "create" | "update" | "delete";

/** A job contact's roles, as ServiceM8 stores them, and the words for each.
    No "Site Contact": ServiceM8 has none and refuses one (400), so a site
    contact is a JOB contact (29 November 2026: Tiff's "the site contact on
    3611 is…" was refused, the only one of 5,500 contacts ever so typed). */
export const CONTACT_ROLES = [
  { type: "JOB", word: "Job contact" },
  { type: "BILLING", word: "Billing contact" },
  { type: "Property Manager", word: "Property manager" },
  { type: "Property Owner", word: "Property owner" },
  { type: "Tenant", word: "Tenant" },
] as const;

/** The fields each record may have changed by HeyTiff, and nothing else. */
export const CUSTOMER_FIELDS: Record<CustomerObject, readonly string[]> = {
  jobcontact: ["first", "last", "mobile", "phone", "email", "type"],
  company: ["name", "address"],
  job: ["billing_address", "job_address"],
};

export const customerSubject = (pressId: string, object: CustomerObject, uuid: string) => `customer:${pressId}:${object}:${uuid.toLowerCase()}`;

export type FormContact = { uuid: string | null; first: string; last: string; mobile: string; phone: string; email: string; type: string };

/** What the dialog holds: the job, its client or site, the billing address
    and the job's contacts, and the job's site address. A billing address
    or site address that is null (or, for the site, left out) isn't
    changed. */
export type CustomerForm = {
  jobUuid: string;
  company: { uuid: string; name: string; address: string } | null;
  billingAddress: string | null;
  contacts: FormContact[];
  siteAddress?: string | null;
};

export type CustomerChange = {
  object: CustomerObject;
  op: CustomerOp;
  /** the record changed or removed; null for a contact to be added */
  uuid: string | null;
  fields: Record<string, string>;
  label: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX: Record<string, number> = { first: 60, last: 60, mobile: 40, phone: 40, email: 200, type: 40, name: 100, address: 500, billing_address: 500, job_address: 500 };

const ADDRESSES = new Set(["address", "billing_address", "job_address"]);
const clean = (k: string, v: string) => {
  const t = ADDRESSES.has(k) ? v.replace(/\r\n/g, "\n").trim() : v.replace(/\s+/g, " ").trim();
  return t.slice(0, MAX[k] ?? 200);
};

const personName = (c: Pick<FormContact, "first" | "last">) => [c.first, c.last].map((s) => s.trim()).filter(Boolean).join(" ") || "Someone";
const fill = (s: string, name: string) => s.replace("{name}", name);

/** The changes between what the dialog opened with and what it saves, or
    why it can't be saved. */
export function customerChanges(before: CustomerForm, after: CustomerForm): { ok: true; changes: CustomerChange[] } | { ok: false; error: string } {
  if (before.jobUuid !== after.jobUuid || !UUID.test(after.jobUuid)) return { ok: false, error: CUSTOMER_WORDS.press.unqueued };
  const changes: CustomerChange[] = [];

  if (before.company && after.company && before.company.uuid === after.company.uuid) {
    const name = clean("name", after.company.name);
    const address = clean("address", after.company.address);
    if (!name) return { ok: false, error: "The customer needs a name." };
    const fields: Record<string, string> = {};
    if (name !== clean("name", before.company.name)) fields.name = name;
    if (address !== clean("address", before.company.address)) fields.address = address;
    if (Object.keys(fields).length > 0) changes.push({ object: "company", op: "update", uuid: after.company.uuid, fields, label: fill(CUSTOMER_WORDS.label.client, name) });
  }

  /* the job's two addresses: one row, as they are one record */
  const job: Record<string, string> = {};
  const billing = clean("billing_address", after.billingAddress ?? "");
  if (after.billingAddress !== null && billing !== clean("billing_address", before.billingAddress ?? "")) job.billing_address = billing;
  if (typeof after.siteAddress === "string" && typeof before.siteAddress === "string") {
    const site = clean("job_address", after.siteAddress);
    if (site !== clean("job_address", before.siteAddress)) {
      if (!site) return { ok: false, error: "The site needs an address." };
      job.job_address = site;
    }
  }
  if (Object.keys(job).length > 0) {
    const label = job.job_address !== undefined ? (job.billing_address !== undefined ? CUSTOMER_WORDS.label.siteAndBilling : CUSTOMER_WORDS.label.site) : CUSTOMER_WORDS.label.billing;
    changes.push({ object: "job", op: "update", uuid: after.jobUuid, fields: job, label });
  }

  const was = new Map(before.contacts.filter((c) => c.uuid).map((c) => [c.uuid!.toLowerCase(), c]));
  const kept = new Set<string>();
  for (const c of after.contacts) {
    const v = Object.fromEntries(CUSTOMER_FIELDS.jobcontact.map((k) => [k, clean(k, (c as unknown as Record<string, string>)[k] ?? "")]));
    if (v.email && !EMAIL.test(v.email)) return { ok: false, error: `${personName(c)}'s email address doesn't look right.` };
    const empty = !v.first && !v.last && !v.mobile && !v.phone && !v.email;
    if (!c.uuid) {
      if (!empty) changes.push({ object: "jobcontact", op: "create", uuid: null, fields: { ...v, type: v.type || "JOB" }, label: fill(CUSTOMER_WORDS.label.contactAdd, personName(c)) });
      continue;
    }
    const prior = was.get(c.uuid.toLowerCase());
    if (!prior) continue;
    kept.add(c.uuid.toLowerCase());
    if (empty) {
      changes.push({ object: "jobcontact", op: "delete", uuid: c.uuid, fields: {}, label: fill(CUSTOMER_WORDS.label.contactRemove, personName(prior)) });
      continue;
    }
    const fields: Record<string, string> = {};
    for (const k of CUSTOMER_FIELDS.jobcontact) if (v[k] !== clean(k, (prior as unknown as Record<string, string>)[k] ?? "")) fields[k] = v[k]!;
    if (Object.keys(fields).length > 0) changes.push({ object: "jobcontact", op: "update", uuid: c.uuid, fields, label: fill(CUSTOMER_WORDS.label.contactEdit, personName(c)) });
  }
  for (const [uuid, prior] of was) {
    if (!kept.has(uuid)) changes.push({ object: "jobcontact", op: "delete", uuid: prior.uuid!, fields: {}, label: fill(CUSTOMER_WORDS.label.contactRemove, personName(prior)) });
  }
  return { ok: true, changes };
}

/** Only the fields an object may have changed, from what a row carries. */
export function allowedFields(object: CustomerObject, fields: unknown): Record<string, string> {
  const f = fields && typeof fields === "object" && !Array.isArray(fields) ? (fields as Record<string, unknown>) : {};
  return Object.fromEntries(CUSTOMER_FIELDS[object].filter((k) => typeof f[k] === "string").map((k) => [k, f[k] as string]));
}

/** Whether a record read back holds what was sent. */
export function holds(record: Record<string, unknown>, fields: Record<string, string>): boolean {
  return Object.entries(fields).every(([k, v]) => String(record[k] ?? "").trim() === v.trim());
}
