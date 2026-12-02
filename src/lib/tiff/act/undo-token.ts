import { createHmac, timingSafeEqual } from "node:crypto";

/* WHAT UNDO NEEDS, SIGNED — so the phone can hold it and send it back.

   An approved card's Undo is what the write handed back (the booking's
   rows, the Schedule's change that puts it back, the skill's undo). It goes
   to the phone with the card and comes back on Undo; the signature, over
   the business, the person and the day it was made, is what lets the
   server take it as its own. A day later it's refused: Undo is for "that
   was wrong", straight away. */

export type ActUndo = { do: string; [k: string]: unknown };

const DAY_MS = 24 * 60 * 60 * 1000;

const sign = (body: string, secret: string) => createHmac("sha256", secret).update(body).digest("base64url");

export function undoToken(u: ActUndo, who: { orgId: string; userId: string }, secret: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ u, o: who.orgId, p: who.userId, t: now })).toString("base64url");
  return `${body}.${sign(body, secret)}`;
}

export function undoFrom(token: unknown, who: { orgId: string; userId: string }, secret: string, now = Date.now()): ActUndo | null {
  if (typeof token !== "string" || token.length > 8000 || !secret) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const want = Buffer.from(sign(body, secret));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString()) as { u?: ActUndo; o?: string; p?: string; t?: number };
    if (p.o !== who.orgId || p.p !== who.userId || typeof p.t !== "number" || now - p.t > DAY_MS || now < p.t - 60_000) return null;
    return p.u && typeof p.u.do === "string" ? p.u : null;
  } catch {
    return null;
  }
}
