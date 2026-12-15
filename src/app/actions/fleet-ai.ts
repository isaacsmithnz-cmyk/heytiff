"use server";

import { meteredClient } from "@/lib/ai/client";
import { anyPaper } from "@/lib/ai/any-paper";
import { splitFuel } from "@/lib/fleet/receipt";
import Anthropic from "@anthropic-ai/sdk";
import { can, getDbRole } from "@/lib/permissions-server";
import type { RenewalKind } from "@/components/fleet/logic";
import {
  FINANCE_PROMPT,
  FINANCE_READ_SCHEMA,
  INVOICE_PROMPT,
  INVOICE_READ_SCHEMA,
  parseFinanceRead,
  parsePurchaseInvoice,
  parseRegoCertificate,
  parseRenewalRead,
  REGO_CERT_PROMPT,
  REGO_CERT_SCHEMA,
  RENEWAL_READ_SCHEMA,
  renewalPrompt,
  parseServiceRecord,
  SERVICE_PROMPT,
  SERVICE_READ_SCHEMA,
  type FinanceRead,
  type PurchaseInvoiceRead,
  type RegoCertificateRead,
  type RenewalRead,
  type ServiceRecordRead,
} from "@/lib/fleet/readers";

/* Fleet ← Tiff: live AU-market vehicle valuations + fuel-receipt reading.
   First real Claude integration in the app. Role rules are enforced HERE, not
   just hidden in the UI (spec: valuations are Manager+; receipts any member). */

const MODEL = "claude-opus-4-8";

function offline(): string | null {
  return process.env.ANTHROPIC_API_KEY ? null : "no-key";
}

function reasonFor(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return "Tiff is offline — API key rejected.";
  if (err instanceof Anthropic.RateLimitError) return "Tiff is busy — try again in a minute.";
  if (err instanceof Anthropic.APIConnectionError) return "Couldn't reach Tiff — check the connection.";
  if (err instanceof Anthropic.APIError) return "Tiff hit an API error — try again.";
  return "Tiff couldn't complete that.";
}

/* Fleet valuation used to live here. It moved to the route handler at
   `src/app/api/fleet/value/route.ts` when it gained web search: grounding a
   valuation in live listings turned a one-shot call into a multi-minute one,
   and `maxDuration` is a route-segment option an action cannot set for itself.
   Receipt reading stays an action — it is a single short vision call. */

/* ---------------- fuel-receipt reading (any signed-in member) ---------------- */

/* A fuel docket is TWO documents at once: a fleet fact (how much fuel went in
   which van) and a tax record (what was spent, on what GST, with whom). It was
   only ever read as the first. `gst` and `abn` are what the second needs — the
   two figures the ATO asks for and the two a photo of a docket already has
   printed on it. */
export type ReadReceiptResult =
  | {
      ok: true;
      litres: number | null;
      cost: number | null;
      station: string | null;
      date: string | null;
      gst: number | null;
      abn: string | null;
      /** what else the receipt has on it, left off the fuel (bug 187) */
      notFuel?: { total: number; items: number } | null;
    }
  | { ok: false; reason: string };

const RECEIPT_SCHEMA = {
  type: "object",
  properties: {
    litres: { anyOf: [{ type: "number" }, { type: "null" }] },
    cost: { anyOf: [{ type: "number" }, { type: "null" }] },
    station: { anyOf: [{ type: "string" }, { type: "null" }] },
    date: { anyOf: [{ type: "string" }, { type: "null" }] },
    gst: { anyOf: [{ type: "number" }, { type: "null" }] },
    abn: { anyOf: [{ type: "string" }, { type: "null" }] },
    total: { anyOf: [{ type: "number" }, { type: "null" }] },
    other: { anyOf: [{ type: "number" }, { type: "null" }] },
    other_items: { anyOf: [{ type: "integer" }, { type: "null" }] },
  },
  required: ["litres", "cost", "station", "date", "gst", "abn", "total", "other", "other_items"],
  additionalProperties: false,
};

/** An ABN as it will be stored: eleven digits, no spaces. Returns null for
    anything else rather than half a number — a malformed ABN on a BAS is
    worse than a blank one, because a blank one looks like what it is. */
function normaliseAbn(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const digits = raw.replace(/\D/g, "");
  return digits.length === 11 ? digits : null;
}

const RECEIPT_MEDIA = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
type ReceiptMedia = (typeof RECEIPT_MEDIA)[number];

export async function readFuelReceipt(
  imageBase64: string,
  mediaType: string,
): Promise<ReadReceiptResult> {
  // Any member may scan a receipt — logging fuel is intrinsic, even for
  // someone with no vehicle assigned (they may fuel a pool vehicle).
  if (!(await getDbRole())) return { ok: false, reason: "Sign in to scan receipts." };
  if (offline()) return { ok: false, reason: "no-key" };
  /* A photo of thermal paper, usually — but a fuel card's monthly tax
     invoice arrives as a PDF, and it is the same tax record. */
  const isPdf = mediaType === "application/pdf";
  if (!isPdf && !RECEIPT_MEDIA.includes(mediaType as ReceiptMedia)) {
    return { ok: false, reason: "Unsupported file type." };
  }
  if (!imageBase64 || imageBase64.length > 14_000_000) {
    // ~10MB decoded — plenty for a phone photo of a docket
    return { ok: false, reason: "That file is too large to read." };
  }

  try {
    const client = meteredClient("fleet-doc", { cheapFirst: true });
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 16000,
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: RECEIPT_SCHEMA },
      },
      messages: [
        {
          role: "user",
          content: [
            documentBlock(imageBase64, mediaType, isPdf),
            {
              type: "text",
              text:
                "This is usually a fuel receipt/docket or fuel tax invoice from an Australian servo. Extract:\n" +
                "- litres: litres of fuel purchased\n" +
                "- cost: the FUEL alone in dollars, GST inclusive, with cents: the fuel line(s) less any " +
                "fuel discount (e.g. \"Fuel Discount 8c/l -3.81\"). Not the shop items.\n" +
                "- total: the receipt's total paid, everything on it\n" +
                "- other: the dollars of everything else bought (drinks, food, car wash, gas bottles), " +
                "0 when the receipt has only fuel\n" +
                "- other_items: how many lines of everything else, 0 when only fuel\n" +
                "- station: a short station name (brand + suburb if shown, e.g. \"Shell Coburg\")\n" +
                "- date: the purchase date as yyyy-mm-dd\n" +
                "- gst: the GST amount in dollars as printed, for the whole receipt, ONLY if the docket prints one. Do not " +
                "calculate it from the total — if no GST line is shown, return null.\n" +
                "- abn: the supplier's ABN, digits only, ONLY if one is printed on the docket. " +
                "It is 11 digits and usually labelled \"ABN\". Do not confuse it with a phone " +
                "number, store number, receipt or transaction number, or an ACN (9 digits).\n\n" +
                "Use null for anything not clearly readable — a guessed tax figure is worse " +
                "than a blank one. " + anyPaper("fuel bought"),
            },
          ],
        },
      ],
    });
    if (response.stop_reason === "refusal") {
      return { ok: false, reason: "Tiff declined to read this image." };
    }
    const text = response.content.find((b) => b.type === "text")?.text ?? "";
    const parsed = JSON.parse(text) as {
      litres: number | null;
      cost: number | null;
      station: string | null;
      date: string | null;
      gst: number | null;
      abn: string | null;
      total?: number | null;
      other?: number | null;
      other_items?: number | null;
    };
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    /* the fuel alone, and what else was on it, only when it adds up; GST on
       the fuel never more than an eleventh of it, nor than the receipt
       prints. A figure that fails is a misread line (the servo's loyalty
       points, or the litre price), and dropping it is right: null means
       "check the docket", a wrong number means a wrong BAS. */
    const split = splitFuel({ fuel: n(parsed.cost), total: n(parsed.total), gst: n(parsed.gst), other: n(parsed.other), otherItems: n(parsed.other_items) });
    return {
      ok: true,
      litres: typeof parsed.litres === "number" && parsed.litres > 0 ? parsed.litres : null,
      cost: split.cost,
      station: typeof parsed.station === "string" && parsed.station.trim() ? parsed.station.trim().slice(0, 60) : null,
      date: typeof parsed.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? parsed.date : null,
      gst: split.gst,
      abn: normaliseAbn(parsed.abn),
      notFuel: split.notFuel,
    };
  } catch (err) {
    return { ok: false, reason: reasonFor(err) };
  }
}

/* ---------------- purchase-invoice reading (assets_all) ---------------- */

/* The paper behind the purchase price (issue #509). Same scan-then-confirm
   contract as the fuel docket: Tiff reads the document, the form fields fill,
   and the person saves what they can see — nothing lands unreviewed. PDFs are
   accepted here because purchase invoices usually ARE PDFs, where a docket is
   a photo of thermal paper. */

/* What to ask for and what to believe live in lib/fleet/readers.ts with the
   other document readers, tested without a key. */
export type ReadInvoiceResult = ({ ok: true } & PurchaseInvoiceRead) | { ok: false; reason: string };

export async function readPurchaseInvoice(
  fileBase64: string,
  mediaType: string,
): Promise<ReadInvoiceResult> {
  // Register knowledge — the same tier that may enter the price it evidences.
  if (!(await can("assets_all"))) return { ok: false, reason: "Reading invoices needs the register." };
  if (offline()) return { ok: false, reason: "no-key" };
  const isPdf = mediaType === "application/pdf";
  if (!isPdf && !RECEIPT_MEDIA.includes(mediaType as ReceiptMedia)) {
    return { ok: false, reason: "Unsupported file type." };
  }
  if (!fileBase64 || fileBase64.length > 14_000_000) {
    return { ok: false, reason: "That file is too large to read." };
  }

  try {
    const client = meteredClient("fleet-doc", { cheapFirst: true });
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 16000,
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: INVOICE_READ_SCHEMA },
      },
      messages: [
        {
          role: "user",
          content: [documentBlock(fileBase64, mediaType, isPdf), { type: "text", text: INVOICE_PROMPT }],
        },
      ],
    });
    if (response.stop_reason === "refusal") {
      return { ok: false, reason: "Tiff declined to read this document." };
    }
    const text = response.content.find((b) => b.type === "text")?.text ?? "";
    return { ok: true, ...parsePurchaseInvoice(JSON.parse(text)) };
  } catch (err) {
    return { ok: false, reason: reasonFor(err) };
  }
}

/* ---------------- renewal reading (assets_all) ---------------- */

/* The paper behind an expiry date (issue #509, slice 2). One reader for all
   three renewal kinds: an insurance schedule, a rego notice and a green slip
   carry the same core facts — who it is with, what it cost, from when, until
   when — and differ only in the extras each kind prints. What to ask for and
   what to believe live in lib/fleet/readers.ts, where they are tested without
   a key; this is the call. Same scan-then-confirm contract as the invoice:
   this fills a form the person then saves. */

export type ReadRenewalResult = ({ ok: true } & RenewalRead) | { ok: false; reason: string };

export async function readRenewalDocument(
  fileBase64: string,
  mediaType: string,
  kind: RenewalKind,
): Promise<ReadRenewalResult> {
  if (!(await can("assets_all"))) return { ok: false, reason: "Reading renewals needs the register." };
  if (offline()) return { ok: false, reason: "no-key" };
  const isPdf = mediaType === "application/pdf";
  if (!isPdf && !RECEIPT_MEDIA.includes(mediaType as ReceiptMedia)) {
    return { ok: false, reason: "Unsupported file type." };
  }
  if (!fileBase64 || fileBase64.length > 14_000_000) {
    return { ok: false, reason: "That file is too large to read." };
  }

  try {
    const client = meteredClient("fleet-doc", { cheapFirst: true });
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 16000,
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: RENEWAL_READ_SCHEMA },
      },
      messages: [
        {
          role: "user",
          content: [
            documentBlock(fileBase64, mediaType, isPdf),
            { type: "text", text: renewalPrompt(kind) },
          ],
        },
      ],
    });
    if (response.stop_reason === "refusal") {
      return { ok: false, reason: "Tiff declined to read this document." };
    }
    const text = response.content.find((b) => b.type === "text")?.text ?? "";
    return { ok: true, ...parseRenewalRead(JSON.parse(text), kind) };
  } catch (err) {
    return { ok: false, reason: reasonFor(err) };
  }
}

/* ---------------- the certificate of registration (assets_all) ---------------- */

/* Adding a vehicle by scanning its rego certificate. The certificate is the
   closest thing a vehicle has to a birth certificate — plate, make, model,
   variant, year, VIN, engine number, weights, seating, expiry — and typing
   all of that off a photo is how a VIN gets a digit wrong. The reader fills
   the form; the person checks it against the paper and saves. Register tier,
   because adding vehicles is. */

export type ReadRegoResult =
  | ({ ok: true } & RegoCertificateRead)
  | { ok: false; reason: string };

export async function readRegoCertificate(
  fileBase64: string,
  mediaType: string,
): Promise<ReadRegoResult> {
  if (!(await can("assets_all"))) return { ok: false, reason: "Adding vehicles needs the register." };
  if (offline()) return { ok: false, reason: "no-key" };
  const isPdf = mediaType === "application/pdf";
  if (!isPdf && !RECEIPT_MEDIA.includes(mediaType as ReceiptMedia)) {
    return { ok: false, reason: "Unsupported file type." };
  }
  if (!fileBase64 || fileBase64.length > 14_000_000) {
    return { ok: false, reason: "That file is too large to read." };
  }

  try {
    const client = meteredClient("fleet-doc", { cheapFirst: true });
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 16000,
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: REGO_CERT_SCHEMA },
      },
      messages: [
        {
          role: "user",
          content: [
            documentBlock(fileBase64, mediaType, isPdf),
            { type: "text", text: REGO_CERT_PROMPT },
          ],
        },
      ],
    });
    if (response.stop_reason === "refusal") {
      return { ok: false, reason: "Tiff declined to read this document." };
    }
    const text = response.content.find((b) => b.type === "text")?.text ?? "";
    return { ok: true, ...parseRegoCertificate(JSON.parse(text)) };
  } catch (err) {
    return { ok: false, reason: reasonFor(err) };
  }
}

/** A PDF goes as a document block, a photo as an image block. */
function documentBlock(fileBase64: string, mediaType: string, isPdf: boolean) {
  return isPdf
    ? {
        type: "document" as const,
        source: { type: "base64" as const, media_type: "application/pdf" as const, data: fileBase64 },
      }
    : {
        type: "image" as const,
        source: { type: "base64" as const, media_type: mediaType as ReceiptMedia, data: fileBase64 },
      };
}

/* ---------------- the finance agreement (assets_all) ---------------- */

/* The contract behind the repayments. Same scan-then-confirm contract as the
   renewals: Tiff fills the form, the person checks it against the paper and
   saves. Register tier, because the vehicle's money is. */

export type ReadFinanceResult = ({ ok: true } & FinanceRead) | { ok: false; reason: string };

export async function readFinanceAgreement(fileBase64: string, mediaType: string): Promise<ReadFinanceResult> {
  if (!(await can("assets_all"))) return { ok: false, reason: "Reading finance agreements needs the register." };
  if (offline()) return { ok: false, reason: "no-key" };
  const isPdf = mediaType === "application/pdf";
  if (!isPdf && !RECEIPT_MEDIA.includes(mediaType as ReceiptMedia)) {
    return { ok: false, reason: "Unsupported file type." };
  }
  if (!fileBase64 || fileBase64.length > 14_000_000) {
    return { ok: false, reason: "That file is too large to read." };
  }

  try {
    const client = meteredClient("fleet-doc", { cheapFirst: true });
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 16000,
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: FINANCE_READ_SCHEMA },
      },
      messages: [
        {
          role: "user",
          content: [documentBlock(fileBase64, mediaType, isPdf), { type: "text", text: FINANCE_PROMPT }],
        },
      ],
    });
    if (response.stop_reason === "refusal") {
      return { ok: false, reason: "Tiff declined to read this document." };
    }
    const text = response.content.find((b) => b.type === "text")?.text ?? "";
    return { ok: true, ...parseFinanceRead(JSON.parse(text)) };
  } catch (err) {
    return { ok: false, reason: reasonFor(err) };
  }
}

/* ---------------- the service record (any signed-in member) ---------------- */

/* The mechanic's invoice behind a service log. Same tier as the fuel docket
   and for the same reason: logging a service is intrinsic — a driver who drops
   the van at the workshop is the one holding the invoice — and the paper is
   kept whether or not Tiff could read it. PDFs are accepted because a
   dealer's invoice usually arrives as one. What to ask for and what to
   believe live in lib/fleet/readers.ts; scan-then-confirm, like the rest. */

export type ReadServiceResult = ({ ok: true } & ServiceRecordRead) | { ok: false; reason: string };

export async function readServiceRecord(fileBase64: string, mediaType: string): Promise<ReadServiceResult> {
  if (!(await getDbRole())) return { ok: false, reason: "Sign in to scan service records." };
  if (offline()) return { ok: false, reason: "no-key" };
  const isPdf = mediaType === "application/pdf";
  if (!isPdf && !RECEIPT_MEDIA.includes(mediaType as ReceiptMedia)) {
    return { ok: false, reason: "Unsupported file type." };
  }
  if (!fileBase64 || fileBase64.length > 14_000_000) {
    return { ok: false, reason: "That file is too large to read." };
  }

  try {
    const client = meteredClient("fleet-doc", { cheapFirst: true });
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 16000,
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: SERVICE_READ_SCHEMA },
      },
      messages: [
        {
          role: "user",
          content: [documentBlock(fileBase64, mediaType, isPdf), { type: "text", text: SERVICE_PROMPT }],
        },
      ],
    });
    if (response.stop_reason === "refusal") {
      return { ok: false, reason: "Tiff declined to read this document." };
    }
    const text = response.content.find((b) => b.type === "text")?.text ?? "";
    return { ok: true, ...parseServiceRecord(JSON.parse(text)) };
  } catch (err) {
    return { ok: false, reason: reasonFor(err) };
  }
}
