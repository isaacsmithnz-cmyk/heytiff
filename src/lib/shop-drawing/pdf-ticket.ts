/* THE TICKET THAT LETS THE HEADLESS BROWSER PRINT ONE SHOP DRAWING — the quote's
   (lib/quotes/pdf-ticket.ts) with its own key, so no other ticket can print a
   drawing. Good for two minutes. Server-only (node:crypto). */

import { createHmac, timingSafeEqual } from "node:crypto";

const TTL_MS = 2 * 60_000;

export type ShopDrawingTicket = { orgId: string; jobUuid: string; drawingId: string };

function key(): Buffer {
  const secret = process.env.AUTH0_SECRET;
  if (!secret) throw new Error("AUTH0_SECRET is not set");
  return createHmac("sha256", secret).update("heytiff/shop-drawing-pdf/v1").digest();
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");

export function signShopDrawingTicket(t: ShopDrawingTicket, now: number = Date.now()): string {
  const body = b64(JSON.stringify({ orgId: t.orgId, jobUuid: t.jobUuid, drawingId: t.drawingId, exp: now + TTL_MS }));
  const sig = b64(createHmac("sha256", key()).update(body).digest());
  return `${body}.${sig}`;
}

/** The ticket's contents, or null when it is forged, altered or stale. */
export function readShopDrawingTicket(token: string | undefined, now: number = Date.now()): ShopDrawingTicket | null {
  if (!token || token.length > 2000) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const want = createHmac("sha256", key()).update(body).digest();
  const got = Buffer.from(sig, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  let p: { orgId?: unknown; jobUuid?: unknown; drawingId?: unknown; exp?: unknown };
  try {
    p = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof p.exp !== "number" || p.exp < now) return null;
  if (typeof p.orgId !== "string" || typeof p.jobUuid !== "string" || typeof p.drawingId !== "string") return null;
  return { orgId: p.orgId, jobUuid: p.jobUuid, drawingId: p.drawingId };
}
