import "server-only";

import { todayInAu } from "@/lib/au-dates";
import { fmtDay } from "@/lib/format/day";
import { orgBrand, orgExpiryWindow } from "@/lib/org/query";
import { companyName, phoneLicence, type PhoneLicence } from "@/lib/mobile/documents";
import { staffHolding } from "@/lib/mobile/holders";
import { pushToStaff } from "@/lib/mobile/push";
import type { MobileCtx } from "@/lib/mobile/auth";
import { fullNameOf, type NameParts } from "@/lib/staff/name";
import { getStaff, listStaffDirectory } from "@/lib/staff/query";
import type { StaffLicence } from "@/lib/staff/types";
import { supabaseAdmin } from "@/lib/supabase-server";
import { staffIdFor } from "@/lib/workboard/projects-query";
import { cardWord, holderLine, KIND_WORD, monthBox, monthWords, type CardInput, type CardKind, type CardWord } from "@/lib/wallet/cards";

/* THE WALLET ON THE PHONE (Isaac, 30 November 2026: "tiff wallet, this would
   hold your digital business card (qr to contact) etc. and licences + company
   cards", then "Own place in More" to
   https://claude.ai/artifact/L5Ae36rF31frs2bjCjv8CE).

   Three things, each read from where it already lives:
     MY CARD     your own staff card (name, role, mobile, email) and the
                 business's (name, website), as a business card to hold up;
                 the phone makes the QR from it.
     LICENCES    your own, the very list Documents and My profile show, in
                 Documents' words (phoneLicence), so nothing is kept twice.
     COMPANY     the business's fuel cards, payment cards and supplier
                 accounts (company_cards), the last four digits only.

   WHO SEES WHICH CARD. Whoever holds `assets_all` (the fleet and equipment
   register) sees every card and is the one who adds, edits and hands them
   over. Everyone else sees the cards they hold and the whole team's. A
   card's holder can report it lost, which tells the register's people at
   once, as a lost card is a call to the bank. */

export type WalletMe = {
  name: string;
  initials: string;
  title: string | null;
  company: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
};

export type WalletCard = {
  id: string;
  kind: CardKind;
  label: string;
  last4: string;
  /** "With Sam, for Van 2" */
  line: string;
  word: CardWord | null;
};

export type Wallet = {
  me: WalletMe | null;
  licences: PhoneLicence[];
  /** null when the cards couldn't be read (the table not there yet, or a failed read) */
  cards: WalletCard[] | null;
  canManage: boolean;
  /** who a card can be given to, for whoever adds them; null for everyone else */
  people: { id: string; name: string }[] | null;
};

export type WalletCardDetail = WalletCard & {
  usedFor: string | null;
  /** "August 2028" */
  expires: string | null;
  holder: { id: string; name: string } | null;
  status: "active" | "lost";
  /** you hold it, so you may report it lost */
  mine: boolean;
  history: { name: string; when: string }[];
  /** the boxes as they stand, for Edit (managers only) */
  edit: { kind: CardKind; label: string; last4: string; usedFor: string; expires: string; holder: string | null } | null;
  /** who it can go to (managers only) */
  people: { id: string; name: string }[] | null;
};

type CardRow = {
  id: string;
  kind: string;
  label: string;
  last4: string;
  used_for: string | null;
  expires_on: string | null;
  holder_staff_id: string | null;
  status: string;
};

const CARD_COLS = "id, kind, label, last4, used_for, expires_on, holder_staff_id, status";

const kindOf = (v: string): CardKind => (v === "fuel" || v === "account" ? v : "card");

/** First names behind some staff cards, in one workspace. */
async function namesOf(orgId: string, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const want = [...new Set(ids.filter(Boolean))];
  if (!want.length) return out;
  const { data } = await supabaseAdmin
    .from("staff_profiles")
    .select("id, first_name, last_name, full_name, preferred_name")
    .eq("org_id", orgId)
    .in("id", want);
  for (const r of (data ?? []) as (NameParts & { id: string })[]) out.set(String(r.id), fullNameOf(r) || "Someone");
  return out;
}

function toCard(r: CardRow, names: Map<string, string>, me: string | null, today: string): WalletCard {
  const holder = r.holder_staff_id ? (names.get(r.holder_staff_id) ?? "Someone") : null;
  return {
    id: r.id,
    kind: kindOf(r.kind),
    label: r.label,
    last4: r.last4,
    line: holderLine(holder, !!me && r.holder_staff_id === me, r.used_for),
    word: cardWord({ status: r.status, expiresOn: r.expires_on }, today),
  };
}

/** Lost first, so it's seen; then the ones you hold; then by name. */
const order = (me: string | null) => (a: CardRow, b: CardRow) =>
  Number(b.status === "lost") - Number(a.status === "lost") ||
  Number(b.holder_staff_id === me && !!me) - Number(a.holder_staff_id === me && !!me) ||
  a.label.localeCompare(b.label);

export const canManageCards = (ctx: MobileCtx) => ctx.caps.has("assets_all");

/** The cards this person may see, or null when they can't be read. */
async function visibleCards(ctx: MobileCtx, staffId: string | null): Promise<CardRow[] | null> {
  let q = supabaseAdmin.from("company_cards").select(CARD_COLS).eq("org_id", ctx.orgId);
  if (!canManageCards(ctx)) q = staffId ? q.or(`holder_staff_id.is.null,holder_staff_id.eq.${staffId}`) : q.is("holder_staff_id", null);
  const { data, error } = await q;
  if (error || !Array.isArray(data)) return null;
  return data as CardRow[];
}

export async function readWallet(ctx: MobileCtx): Promise<Wallet> {
  const today = todayInAu();
  const staffId = await staffIdFor(ctx.orgId, ctx.userId);
  const { warnDays } = await orgExpiryWindow(ctx.orgId);
  const manage = canManageCards(ctx);
  const [staff, brand, rows, { data: org }, people] = await Promise.all([
    staffId ? getStaff(ctx.orgId, staffId, { pay: false, notes: false }, warnDays) : Promise.resolve(null),
    orgBrand(ctx.orgId),
    visibleCards(ctx, staffId),
    supabaseAdmin.from("organizations").select("trading_name, legal_name, name").eq("id", ctx.orgId).maybeSingle(),
    manage ? listStaffDirectory(ctx.orgId) : Promise.resolve(null),
  ]);
  const names = await namesOf(ctx.orgId, (rows ?? []).map((r) => r.holder_staff_id ?? ""));
  const text = (k: string) => {
    const v = staff?.profile[k];
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };
  const licences = [...(staff?.licences ?? [])].sort(byExpiry).map((l) => phoneLicence(l, today, warnDays));
  return {
    me: staff
      ? {
          name: staff.row.name,
          initials: staff.row.initials,
          title: staff.row.role || null,
          company: companyName(org) ?? (brand.name || null),
          phone: text("phone"),
          email: staff.row.email || null,
          website: brand.website,
        }
      : null,
    licences,
    cards: rows ? [...rows].sort(order(staffId)).map((r) => toCard(r, names, staffId, today)) : null,
    canManage: manage,
    people: people ? people.map((p) => ({ id: p.id, name: p.name })) : null,
  };
}

/** Soonest to run out first, as Documents lists them. */
const byExpiry = (a: StaffLicence, b: StaffLicence) =>
  a.expiryDate === b.expiryDate
    ? a.typeName.localeCompare(b.typeName)
    : !a.expiryDate
      ? 1
      : !b.expiryDate
        ? -1
        : a.expiryDate.localeCompare(b.expiryDate);

type Found = { row: CardRow; staffId: string | null } | { error: string; status: number };

/** One card, if this person may see it. */
async function findCard(ctx: MobileCtx, id: string): Promise<Found> {
  const staffId = await staffIdFor(ctx.orgId, ctx.userId);
  const { data, error } = await supabaseAdmin.from("company_cards").select(CARD_COLS).eq("org_id", ctx.orgId).eq("id", id).maybeSingle();
  if (error) return { error: "Company cards can't be read right now.", status: 503 };
  const row = data as CardRow | null;
  const sees = row && (canManageCards(ctx) || row.holder_staff_id === null || (!!staffId && row.holder_staff_id === staffId));
  if (!row || !sees) return { error: "That card isn't in the Wallet any more.", status: 404 };
  return { row, staffId };
}

export async function readCard(ctx: MobileCtx, id: string): Promise<WalletCardDetail | { error: string; status: number }> {
  const found = await findCard(ctx, id);
  if ("error" in found) return found;
  const { row, staffId } = found;
  const today = todayInAu();
  const manage = canManageCards(ctx);
  const { data: holds } = await supabaseAdmin
    .from("company_card_holds")
    .select("staff_id, from_at, to_at")
    .eq("org_id", ctx.orgId)
    .eq("card_id", row.id)
    .order("from_at", { ascending: false })
    .limit(12);
  const holdRows = (holds ?? []) as { staff_id: string | null; from_at: string; to_at: string | null }[];
  const [names, people] = await Promise.all([
    namesOf(ctx.orgId, [row.holder_staff_id ?? "", ...holdRows.map((h) => h.staff_id ?? "")]),
    manage ? listStaffDirectory(ctx.orgId) : Promise.resolve(null),
  ]);
  const day = (iso: string) => fmtDay(iso);
  return {
    ...toCard(row, names, staffId, today),
    usedFor: row.used_for,
    expires: row.expires_on ? monthWords(row.expires_on) : null,
    holder: row.holder_staff_id ? { id: row.holder_staff_id, name: names.get(row.holder_staff_id) ?? "Someone" } : null,
    status: row.status === "lost" ? "lost" : "active",
    mine: !!staffId && row.holder_staff_id === staffId,
    history: holdRows.map((h) => ({
      name: h.staff_id ? (names.get(h.staff_id) ?? "Someone") : "The whole team",
      when: h.to_at ? `${day(h.from_at)} to ${day(h.to_at)}` : `Since ${day(h.from_at)}`,
    })),
    edit: manage
      ? { kind: kindOf(row.kind), label: row.label, last4: row.last4, usedFor: row.used_for ?? "", expires: monthBox(row.expires_on), holder: row.holder_staff_id }
      : null,
    people: people ? people.map((p) => ({ id: p.id, name: p.name })) : null,
  };
}

/** A holder must be one of this workspace's own staff cards. */
async function holderIsOurs(orgId: string, holder: string | null): Promise<boolean> {
  if (!holder) return true;
  const { data } = await supabaseAdmin.from("staff_profiles").select("id").eq("org_id", orgId).eq("id", holder).maybeSingle();
  return !!data;
}

type Done = { ok: true; id: string } | { ok: false; error: string; status: number; field?: string };

export async function createCard(ctx: MobileCtx, input: CardInput): Promise<Done> {
  if (!canManageCards(ctx)) return { ok: false, error: "Only whoever looks after the vehicles and equipment can add a company card.", status: 403 };
  if (!(await holderIsOurs(ctx.orgId, input.holder))) return { ok: false, error: "Pick someone on the team.", status: 400, field: "holder" };
  const { data, error } = await supabaseAdmin
    .from("company_cards")
    .insert({
      org_id: ctx.orgId,
      kind: input.kind,
      label: input.label,
      last4: input.last4,
      used_for: input.usedFor,
      expires_on: input.expiresOn,
      holder_staff_id: input.holder,
      created_by_user_id: ctx.userId,
    })
    .select("id")
    .maybeSingle();
  if (error || !data) return { ok: false, error: "Couldn't add that card. Try again.", status: 500 };
  const id = String((data as { id: string }).id);
  await supabaseAdmin.from("company_card_holds").insert({ org_id: ctx.orgId, card_id: id, staff_id: input.holder, by_user_id: ctx.userId });
  return { ok: true, id };
}

export async function updateCard(ctx: MobileCtx, id: string, input: CardInput): Promise<Done> {
  if (!canManageCards(ctx)) return { ok: false, error: "Only whoever looks after the vehicles and equipment can change a company card.", status: 403 };
  const found = await findCard(ctx, id);
  if ("error" in found) return { ok: false, error: found.error, status: found.status };
  if (!(await holderIsOurs(ctx.orgId, input.holder))) return { ok: false, error: "Pick someone on the team.", status: 400, field: "holder" };
  const now = new Date().toISOString();
  const { error } = await supabaseAdmin
    .from("company_cards")
    .update({ kind: input.kind, label: input.label, last4: input.last4, used_for: input.usedFor, expires_on: input.expiresOn, holder_staff_id: input.holder, updated_at: now })
    .eq("org_id", ctx.orgId)
    .eq("id", id);
  if (error) return { ok: false, error: "Couldn't save that. Try again.", status: 500 };
  if ((found.row.holder_staff_id ?? null) !== (input.holder ?? null)) {
    await supabaseAdmin.from("company_card_holds").update({ to_at: now }).eq("org_id", ctx.orgId).eq("card_id", id).is("to_at", null);
    await supabaseAdmin.from("company_card_holds").insert({ org_id: ctx.orgId, card_id: id, staff_id: input.holder, from_at: now, by_user_id: ctx.userId });
  }
  return { ok: true, id };
}

/** Lost: by its holder or the register's people, who are told at once. Found: the register's people put it back. */
export async function markCard(ctx: MobileCtx, id: string, what: "lost" | "found"): Promise<Done> {
  const found = await findCard(ctx, id);
  if ("error" in found) return { ok: false, error: found.error, status: found.status };
  const { row, staffId } = found;
  const manage = canManageCards(ctx);
  const mine = !!staffId && row.holder_staff_id === staffId;
  if (what === "found" && !manage) return { ok: false, error: "Ask whoever looks after the vehicles and equipment to put it back.", status: 403 };
  if (what === "lost" && !manage && !mine) return { ok: false, error: "Only whoever has the card can report it lost.", status: 403 };
  const now = new Date().toISOString();
  const { error } = await supabaseAdmin
    .from("company_cards")
    .update(what === "lost" ? { status: "lost", lost_at: now, lost_by_user_id: ctx.userId, updated_at: now } : { status: "active", lost_at: null, lost_by_user_id: null, updated_at: now })
    .eq("org_id", ctx.orgId)
    .eq("id", id);
  if (error) return { ok: false, error: "Couldn't save that. Try again.", status: 500 };
  if (what === "lost" && row.status !== "lost") {
    const told = await staffHolding(ctx.orgId, "assets_all", staffId);
    const who = staffId ? (await namesOf(ctx.orgId, [staffId])).get(staffId) : null;
    const name = row.label || KIND_WORD[kindOf(row.kind)];
    await pushToStaff(ctx.orgId, told, {
      title: `${name} •• ${row.last4} is lost`,
      body: `${who ? `${who.split(" ")[0]} reported it.` : "It was reported lost."} Cancel it with the bank or supplier.`,
      path: `/company-card?id=${row.id}`,
    }).catch(() => 0);
  }
  return { ok: true, id };
}

export async function removeCard(ctx: MobileCtx, id: string): Promise<Done> {
  if (!canManageCards(ctx)) return { ok: false, error: "Only whoever looks after the vehicles and equipment can remove a company card.", status: 403 };
  const found = await findCard(ctx, id);
  if ("error" in found) return { ok: false, error: found.error, status: found.status };
  const { error } = await supabaseAdmin.from("company_cards").delete().eq("org_id", ctx.orgId).eq("id", id);
  if (error) return { ok: false, error: "Couldn't remove that card. Try again.", status: 500 };
  return { ok: true, id };
}
