/* HOW SOMEONE'S DAY WENT, for whoever approves their timesheet (Isaac, 28
   November 2026, "Yes, build it" to
   https://claude.ai/artifact/8yn1TWAa6Tna6DUZxXpSg9, board 4): when they
   clocked on, each stop at the office, each job with its times, where a job
   ran past its booking, and when they clocked off, in the order it happened.
   So a day with overtime says why without anyone having to ask.

   Every stamp is the account's wall clock, "YYYY-MM-DD HH:MM:SS". A pure
   plan: lib/mobile/approve-day reads. */

export type DayPiece =
  | { kind: "on"; at: string }
  | { kind: "off"; at: string }
  | { kind: "office"; from: string; until: string | null }
  | { kind: "job"; number: string | null; where: string; from: string; until: string | null; bookedTo: string | null };

export type DayLine = { title: string; sub: string; late: string | null };

/** "2026-11-17 15:00:00" → "3:00 pm" */
export function clockWords(stamp: string): string {
  const m = /\d{4}-\d{2}-\d{2}[ T](\d{2}):(\d{2})/.exec(stamp);
  if (!m) return "";
  const hh = Number(m[1]);
  return `${hh % 12 === 0 ? 12 : hh % 12}:${m[2]} ${hh < 12 ? "am" : "pm"}`;
}

/* a job that ran this far past its booking is said; a few minutes over isn't news */
const LATE_MINUTES = 15;
const minutesOf = (stamp: string) => {
  const m = /[ T](\d{2}):(\d{2})/.exec(stamp);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};

const startOf = (p: DayPiece) => (p.kind === "on" || p.kind === "off" ? p.at : p.from);
/* clocking on comes first and off last, whatever shares their minute */
const RANK: Record<DayPiece["kind"], number> = { on: 0, office: 1, job: 1, off: 2 };

export function dayLines(pieces: readonly DayPiece[]): DayLine[] {
  return [...pieces]
    .sort((a, b) => (startOf(a) === startOf(b) ? RANK[a.kind] - RANK[b.kind] : startOf(a) < startOf(b) ? -1 : 1))
    .map((p) => {
      if (p.kind === "on") return { title: "Clocked on", sub: clockWords(p.at), late: null };
      if (p.kind === "off") return { title: "Clocked off", sub: clockWords(p.at), late: null };
      const times = p.until ? `${clockWords(p.from)} to ${clockWords(p.until)}` : `From ${clockWords(p.from)}`;
      if (p.kind === "office") return { title: "At the office", sub: times, late: null };
      const late = p.bookedTo && p.until && p.until.slice(0, 10) === p.bookedTo.slice(0, 10) && minutesOf(p.until) - minutesOf(p.bookedTo) >= LATE_MINUTES ? `Booked to ${clockWords(p.bookedTo)}` : null;
      return { title: p.number ? `Job ${p.number}` : "A job", sub: [p.where, times].filter(Boolean).join(", "), late };
    });
}

/* WHAT WAS BOOKED ON THE DAY, for Home's timesheet review (Isaac, 11
   December 2026, "Build" to https://claude.ai/artifact/15zHb2otVwSo133xSYmigE:
   "you need to be able to look into it"): each booking of theirs that day,
   in order, with what went wrong with it said on it. A job they put no time
   on at all says No time logged; one whose time ran well past its booking
   says Ran over, the same 15 minutes the day's lines use. */

export type BookedPiece = { jobUuid: string; number: string | null; where: string; from: string; until: string | null };
export type WorkedPiece = { jobUuid: string; until: string | null };
export type BookedLine = { jobUuid: string; number: string | null; where: string; times: string; state: "Ran over" | "No time logged" | null };

export function bookedLines(booked: readonly BookedPiece[], worked: readonly WorkedPiece[]): BookedLine[] {
  const low = (s: string) => s.toLowerCase();
  const ends = new Map<string, (string | null)[]>();
  for (const w of worked) ends.set(low(w.jobUuid), [...(ends.get(low(w.jobUuid)) ?? []), w.until]);
  /* a job's last booking that day is the one its time is held to */
  const lastEnd = new Map<string, string>();
  for (const b of booked) if (b.until && (lastEnd.get(low(b.jobUuid)) ?? "") < b.until) lastEnd.set(low(b.jobUuid), b.until);
  return [...booked]
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
    .map((b) => {
      const k = low(b.jobUuid);
      const spans = ends.get(k);
      const to = lastEnd.get(k);
      const ranOver =
        !!spans && !!to && b.until === to && spans.some((u) => !!u && u.slice(0, 10) === to.slice(0, 10) && minutesOf(u) - minutesOf(to) >= LATE_MINUTES);
      const times = b.until && b.until.slice(0, 10) === b.from.slice(0, 10) ? `${clockWords(b.from)} to ${clockWords(b.until)}` : `From ${clockWords(b.from)}`;
      return { jobUuid: b.jobUuid, number: b.number, where: b.where, times, state: !spans ? "No time logged" : ranOver ? "Ran over" : null };
    });
}
