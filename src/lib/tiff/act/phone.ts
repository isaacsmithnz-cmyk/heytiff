import "server-only";
import { viewerForUser } from "@/lib/tiff/registry/viewer";
import { logUsage } from "@/lib/tiff/usage";
import { wallTime } from "@/lib/workboard/note-skills-file";
import { runActTurn, type ActHistoryTurn } from "./brain";
import { cardFrom, type Card, type Pick } from "./cards";
import { actDeps } from "./server";

/* THE NEW BRAIN'S TURN FROM THE PHONE — server only.

   For the people the switch names (switch.ts), what's said on the phone goes
   here instead of the note router: one turn of her new brain, which drafts
   cards and a pick list and writes nothing. The phone draws the cards
   (`act`), and Approve goes to /api/mobile/tiff/act. Her earlier turns come
   back with their cards, so "make it 9" changes the card she drafted. */

export type ActPhoneTurn = {
  kind: "act";
  say: string;
  cards: Card[];
  pick: Pick | null;
  /** Who a card's Change can choose from: the team, active first. */
  team: { id: string; name: string }[];
  failed: boolean;
};

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** What the phone sent as the talk so far, read as anything a caller could send. */
export function actHistoryOf(raw: unknown): ActHistoryTurn[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-12)
    .filter((t): t is Record<string, unknown> => !!t && typeof t === "object")
    .map((t) => {
      const who = t.who === "tiff" ? ("tiff" as const) : ("you" as const);
      const cards = who === "tiff" && Array.isArray(t.cards) ? t.cards.slice(0, 8).map((c) => cardFrom(c)).filter((c): c is Card => !!c) : [];
      const p = who === "tiff" && t.pick && typeof t.pick === "object" ? (t.pick as Record<string, unknown>) : null;
      const pick: Pick | null =
        p && Array.isArray(p.options)
          ? {
              question: str(p.question, 300),
              then: str(p.then, 300),
              newJob: p.newJob === true,
              options: p.options.slice(0, 8).flatMap((o) => {
                const r = (o && typeof o === "object" ? o : {}) as Record<string, unknown>;
                return typeof r.uuid === "string" ? [{ uuid: str(r.uuid, 80), number: str(r.number, 20) || null, label: str(r.label, 300), status: str(r.status, 40) || null }] : [];
              }),
            }
          : null;
      return { who, text: str(t.text, 4000), ...(cards.length ? { cards } : {}), ...(pick ? { pick } : {}) };
    })
    .filter((t) => t.text || t.cards || t.pick);
}

export async function actTurnForPhone(input: { orgId: string; userId: string; words: string; before: unknown; jobUuid: string | null; signal?: AbortSignal }): Promise<ActPhoneTurn> {
  const viewer = await viewerForUser(input.orgId, input.userId);
  const deps = actDeps(input.orgId);
  const nowTime = wallTime(new Date().toISOString(), viewer.tz ?? "Australia/Sydney");
  const turn = await runActTurn({
    viewer,
    said: input.words,
    history: actHistoryOf(input.before),
    nowTime,
    screenJobUuid: input.jobUuid,
    sectionsOn: null,
    deps,
    onUsage: (model, usage) => logUsage("tiff-act", model, usage),
    signal: input.signal,
  });
  const team = turn.cards.length
    ? (await deps.team().catch(() => []))
        .filter((m) => m.active)
        .slice(0, 60)
        .map((m) => ({ id: m.id, name: m.name }))
    : [];
  return { kind: "act", say: turn.say, cards: turn.cards, pick: turn.pick, team, failed: !!turn.error };
}
