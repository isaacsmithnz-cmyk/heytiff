"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, useTransition, type CSSProperties, type DragEvent, type MouseEvent } from "react";
import { Button, IconButton } from "@/components/parts/button";
import { Tray } from "@/components/parts/tabs";
import { SearchField } from "@/components/parts/search-field";
import { Chooser } from "@/components/parts/chooser";
import { Initials } from "@/components/parts/initials";
import { Dot, StateWord } from "@/components/parts/state";
import { Fade } from "@/components/parts/fade";
import { Icon } from "@/components/shell/icon";
import { WindowsContext } from "@/components/records/records-context";
import { jobPageHref } from "@/lib/shell/links";
import { mintPressId } from "@/lib/workboard/press-id";
import { wordsMatch } from "@/lib/workboard/work-search";
import { bookJobIn, readBookInContext, takeBackBooking } from "@/app/actions/booking-sm8";
import { loadSchedulePanel } from "@/app/actions/schedule-panel";
import type { TeamDay } from "@/lib/schedule/month-team";
import { Loading } from "@/components/parts/states";
import { BOOKING_LENGTHS_MIN } from "@/lib/integrations/sm8-booking-plan";
import { thrownWords } from "@/lib/stale-deploy";
import type { PanelJob, SchedulePage } from "@/lib/schedule/schedule-page-query";
import { RegularDaysOffForm } from "@/components/making/regular-days-off-form";
import { BlockDialog, BlockForm, OffCard, PileCard, offWhen } from "@/components/schedule/block-parts";
import { placeScheduleBlock, removeScheduleBlock, unplaceScheduleBlock } from "@/app/actions/schedule-blocks";
import type { PileBlock } from "@/lib/schedule/blocks";
import {
  DAY_JOB_MINUTES,
  MAX_DAYS,
  WORK_END,
  WORK_START,
  boardOf,
  clockWord,
  dayHead,
  dayLine,
  dayOrder,
  daysFit,
  firstNames,
  fitOf,
  isWeekend,
  fitWord,
  lengthWord,
  listDays,
  snap,
  spanWord,
  stackDay,
  stepDay,
  toHHMM,
  weekLine,
  weekdayWord,
  fillWord,
  workingDaysFrom,
  type DayAway,
  type DayBlock,
  type DayTeam,
  type Fit,
  type PersonRow,
  type ScheduleView,
} from "@/lib/schedule/board";

/* THE SCHEDULE (v2, step 5; 6-revisions.md, 18 October). A row per person,
   time across, for a day or a working week; Jobs on the right, as
   ServiceM8's dispatch board keeps them. You pick up a JOB (drag it, or
   click it) and its hours light up in each free person's row; dropping it
   on a row books that person through Book in's own engine, read first
   (readBookInContext), then booked (bookJobIn), with Undo on the toast
   (takeBackBooking). A clash or time off warns and never refuses, as Book
   in's does. */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthOf = (day: string) => MONTHS[Number(day.slice(5, 7)) - 1];
const dayNum = (day: string) => Number(day.slice(8, 10));
const longDay = (day: string) => `${weekdayWord(day)} ${dayNum(day)} ${monthOf(day)}`;
function weekLabel(days: readonly string[]): string {
  const a = days[0];
  const b = days[days.length - 1];
  return monthOf(a) === monthOf(b) ? `${dayNum(a)} to ${dayNum(b)} ${monthOf(b)}` : `${dayNum(a)} ${monthOf(a)} to ${dayNum(b)} ${monthOf(b)}`;
}

const jobName = (j: Pick<PanelJob, "number" | "client">) => (j.number ? `${j.number} ${j.client}` : j.client);

/** "Alex Lorenz" → "Alex L": the board's names, none cut off */
const shortName = (name: string) => {
  const w = name.trim().split(/\s+/);
  return w.length > 1 ? `${w[0]} ${w[w.length - 1]!.charAt(0)}` : name;
};

/* A BOOKING'S CARD (Isaac, 23 October 2026, E of "Schedule card colour":
   "the job number in a coloured box, a coloured hairline, the rest white").
   The job's number in a solid box of its colour on the left, the rest white
   inside a hairline of the same colour, three lines: the client; the suburb;
   the job's type, its start time, a person and how many are booked on it, and
   where it's up to. A done card's colour goes grey; one that clashes with
   another of the person's bookings wears an orange edge. */
const STATE_WORD = {
  onsite: { tone: "good", word: "On site" },
  done: { tone: "info", word: "Done" },
  stale: { tone: "look", word: "Marked complete" },
  unsuccessful: { tone: "wrong", word: "Didn't go ahead" },
} as const;

export function BookingCard({
  blk,
  crew,
  when,
  clash = false,
  className,
  style,
}: {
  blk: DayBlock;
  /** how many are booked on the job that day */
  crew: number;
  /** when it starts, "7 am", or "3 days, 7 am" in the week (Isaac, 23
      October: "install, start time then ppl number") */
  when: string;
  clash?: boolean;
  className: string;
  style: CSSProperties;
}) {
  const state = blk.state ? STATE_WORD[blk.state] : null;
  return (
    <Link
      href={jobPageHref(blk.jobUuid)}
      className={`${className} sc-card sc-card--${blk.state === "done" ? "grey" : blk.hue}${clash ? " sc-clash" : ""}`}
      style={style}
    >
      {blk.number ? <span className="sc-cn">{blk.number}</span> : null}
      <span className="sc-cb">
        <Fade className="sc-c1">{blk.client ?? "A job"}</Fade>
        {blk.suburb ? <Fade className="sc-c2">{blk.suburb}</Fade> : null}
        <span className="sc-c3">
          {blk.kind ? <b>{blk.kind}</b> : null}
          <span>{when}</span>
          <span className="sc-crew" aria-label={crew === 1 ? "1 person booked" : `${crew} people booked`}>
            <Icon name="user" size={12} />
            {crew}
          </span>
          {state ? (
            <StateWord tone={state.tone} className="sc-cs">
              {state.word}
            </StateWord>
          ) : null}
        </span>
      </span>
    </Link>
  );
}

/* A BOOKING ON THE DAY (Isaac, 27 November 2026, "Yes" to the Schedule
   mock, https://claude.ai/artifact/NzyufStjUFAzFpGpDYxKm7): its start time
   first, in bold, and where it's up to beside it, then the client, the
   suburb and the kind, each fading at the card's edge (rule 50). A card too
   narrow for its words carries its number in a band across the top instead
   of a box on the left (the card's own container query). */
export function DayCard({ blk, clash = false, style }: { blk: DayBlock; clash?: boolean; style: CSSProperties }) {
  const state = blk.state ? STATE_WORD[blk.state] : null;
  return (
    <Link
      href={jobPageHref(blk.jobUuid)}
      className={`sc-blk sc-card sc-dcard sc-card--${blk.state === "done" ? "grey" : blk.hue}${clash ? " sc-clash" : ""}`}
      style={style}
    >
      <span className="sc-ci">
        {blk.number ? <span className="sc-cn">{blk.number}</span> : null}
        <span className="sc-cb">
          <span className="sc-c0">
            <Fade className="sc-ct">{clockWord(blk.startMin, true)}</Fade>
            {state ? (
              <StateWord tone={state.tone} className="sc-cs">
                {state.word}
              </StateWord>
            ) : null}
          </span>
          <Fade className="sc-c1">{blk.client ?? "A job"}</Fade>
          {blk.suburb ? <Fade className="sc-c2">{blk.suburb}</Fade> : null}
          {blk.kind ? <Fade className="sc-c4">{blk.kind}</Fade> : null}
        </span>
      </span>
    </Link>
  );
}

/** A team's row, as tall as its card needs: the card spans the team's rows. */
export const TEAM_ROW = 76;

/* A TEAM'S BOOKING, drawn once across its people's rows (the same mock),
   read as a job page's Next visit: the hours at 20, the kind beside them
   and where it's up to; the client; the street and suburb, whole (an
   address never fades); a person, how many and who, by first name; then
   what the job is, two lines fading. It counts only the team: someone on
   the same job at other hours is drawn in their own row. */
export function TeamCard({ team, style }: { team: DayTeam; style: CSSProperties }) {
  const { blk } = team;
  const state = blk.state ? STATE_WORD[blk.state] : null;
  const n = team.staff.length;
  const where = [blk.street, blk.suburb].filter(Boolean).join(", ");
  return (
    <Link
      href={jobPageHref(blk.jobUuid)}
      className={`sc-blk sc-card sc-tcard sc-card--${blk.state === "done" ? "grey" : blk.hue}`}
      style={{ ...style, height: `calc(${n} * ${TEAM_ROW + 1}px - 17px)` }}
      data-span={n}
    >
      {blk.number ? <span className="sc-cn">{blk.number}</span> : null}
      <span className="sc-cb">
        <span className="sc-c0">
          <b className="sc-tw">
            {clockWord(blk.startMin, true)} to {clockWord(blk.endMin, true)}
          </b>
          {blk.kind ? <span className="sc-tk">{blk.kind}</span> : null}
          {state ? (
            <StateWord tone={state.tone} className="sc-cs">
              {state.word}
            </StateWord>
          ) : null}
        </span>
        <Fade className="sc-c1">{blk.client ?? "A job"}</Fade>
        {where ? <span className="sc-ta">{where}</span> : null}
        <span className="sc-tp" aria-label={`${n} people booked: ${firstNames(team.names)}`}>
          <Icon name="user" size={16} />
          <b>{n}</b>
          <span>{firstNames(team.names)}</span>
        </span>
        {blk.about ? (
          <Fade lines={2} className="sc-td">
            {blk.about}
          </Fade>
        ) : null}
      </span>
    </Link>
  );
}

/* THE JOBS PANEL IS READ ONCE AND KEPT (Isaac, 20 October: switching was
   slow, and three seconds of it was this list, which no switch changes). The
   board remounts with each day or week, so the jobs live here, outside it:
   shown at once from the last read, and read again behind. */
let panelKept: { jobs: PanelJob[]; blocks: PileBlock[] } | null = null;

function usePanelJobs(): { jobs: PanelJob[] | null; blocks: PileBlock[]; reload: () => void } {
  const [kept, setKept] = useState(panelKept);
  const reload = useCallback(() => {
    void loadSchedulePanel()
      .then((r) => {
        if (!r.ok) return;
        panelKept = { jobs: r.jobs, blocks: r.blocks };
        setKept(panelKept);
      })
      .catch(() => {});
  }, []);
  useEffect(() => reload(), [reload]);
  return { jobs: kept?.jobs ?? null, blocks: kept?.blocks ?? [], reload };
}

/* DISPLAY OUTLIVES THE BOARD (Isaac, 25 October 2026: on Open display,
   "when you try and switch between day, week, 4 weeks and month… it kicks
   you out"). The board remounts with each view and day, so display mode
   was its own state and went with it, and its cleanup left fullscreen.
   It lives here instead, with the frame's attribute and fullscreen kept by
   the two moves that change it; a board that leaves checks a beat later
   whether another took its place, and only when none did is display
   closed (a booking opened from the wall leaves the Schedule). */
let displayOn = false;
let boardsUp = 0;
const displayWatchers = new Set<() => void>();
function setDisplayOn(on: boolean) {
  if (on === displayOn) return;
  displayOn = on;
  const root = document.documentElement;
  if (on) root.setAttribute("data-wb-display", "on");
  else {
    root.removeAttribute("data-wb-display");
    if (document.fullscreenElement) void document.exitFullscreen?.()?.catch(() => {});
  }
  displayWatchers.forEach((fn) => fn());
}
const watchDisplay = (fn: () => void) => {
  displayWatchers.add(fn);
  return () => {
    displayWatchers.delete(fn);
  };
};

/** What's picked up in Jobs: a job to book, or a block out to put on someone (one or the other). */
type Held = { job: PanelJob | null; block: PileBlock | null; minutes: number; days: number };
type Slot = { day: string; start: number; minutes: number };

/** Book in's engine, as the Visit form drives it: read ServiceM8 for the
    days first, then book. A Quote booked stays a Quote: a quote visit. */
async function bookOnce(jobUuid: string, staffUuid: string, slots: readonly Slot[]): Promise<{ ok: true; rowIds: string[] } | { ok: false; error: string }> {
  try {
    const ctx = await readBookInContext({ jobUuid, days: [...new Set(slots.map((s) => s.day))] });
    if (!ctx.ok) return ctx;
    const r = await bookJobIn({
      jobUuid,
      pressId: mintPressId(),
      seen: { jobEditDate: ctx.job.editDate, readAt: ctx.readAt },
      makeWorkOrder: false,
      bookings: slots.map((s) => ({ staffUuid, day: s.day, start: toHHMM(s.start), minutes: s.minutes })),
    });
    return r.ok ? { ok: true, rowIds: r.rowIds } : { ok: false, error: r.error };
  } catch (e) {
    return { ok: false, error: thrownWords(e, "That didn't book. Try again.") };
  }
}
type Ask = { row: PersonRow; days: string[]; free: string[]; not: { day: string; why: string }[] };

const LENGTHS = BOOKING_LENGTHS_MIN.map((m) => ({ value: String(m), label: lengthWord(m) }));
const DAY_COUNTS = Array.from({ length: MAX_DAYS }, (_, i) => ({ value: String(i + 1), label: i === 0 ? "1 day" : `${i + 1} days` }));

export function ScheduleBoard({ data }: { data: SchedulePage }) {
  const router = useRouter();
  const panel = usePanelJobs();
  const host = useContext(WindowsContext);
  /* the shell's own toast, as the forms raise theirs (rule 37) */
  const toast = ({ text, undo }: { text: string; undo?: () => void }) => host?.toast(text, undo);
  const board = useMemo(() => boardOf(data.payloads), [data.payloads]);
  const [held, setHeld] = useState<Held | null>(null);
  /** where the held job would start: a minute on the day, or a day in the week */
  const [at, setAt] = useState<{ staff: string; min: number; day: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [daysOff, setDaysOff] = useState<{ profile: string; name: string } | null>(null);
  const [blockForm, setBlockForm] = useState(false);
  /** a placed block, pressed */
  const [blockOpen, setBlockOpen] = useState<{ away: DayAway; who: string; day: string } | null>(null);
  /* the month's filter and the day whose panel is open beside it */
  const [monthFilter, setMonthFilter] = useState<MonthFilter>("all");
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  /** a person's name opens their regular days off, where they're linked and you look after the team */
  const openDaysOff = (row: PersonRow) => {
    const profile = data.canTeam ? data.profiles[row.staffUuid.toLowerCase()] : undefined;
    return profile ? () => setDaysOff({ profile, name: row.name }) : undefined;
  };

  /* DISPLAY: the Workboard's display mode, on the Schedule (overview-screen
     says why it is the document that goes fullscreen, the frame hidden by an
     attribute on <html>): for the wall, refreshed every minute, left with
     Close display or the browser's own Esc. It is kept outside the board
     (`setDisplayOn`), so a change of view keeps it. */
  const display = useSyncExternalStore(watchDisplay, () => displayOn, () => false);
  const setDisplay = setDisplayOn;
  useEffect(() => {
    boardsUp += 1;
    const onChange = () => {
      if (!document.fullscreenElement) setDisplayOn(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      boardsUp -= 1;
      document.removeEventListener("fullscreenchange", onChange);
      /* the next view's board mounts in the same commit; none means the
         Schedule was left */
      setTimeout(() => {
        if (boardsUp === 0) setDisplayOn(false);
      }, 0);
    };
  }, []);
  useEffect(() => {
    if (!display) return;
    const t = setInterval(() => router.refresh(), 60_000);
    return () => clearInterval(t);
  }, [display, router]);
  const toDisplay = () => {
    setDisplay(true);
    /* a refused request backs the mode out: chromeless in a window is a trap */
    void document.documentElement.requestFullscreen?.()?.catch(() => setDisplay(false));
  };

  /* SWITCHING SAYS SO AT ONCE (Isaac, 20 October: "The week switcher is very
     slow. Month switcher, that takes quite a while"): the tray takes the
     press now and the board fades while the next one is read, and the
     periods either side, and the other views, are fetched ahead. */
  const [switching, startSwitch] = useTransition();
  const [aim, setAim] = useState<ScheduleView | null>(null);
  const hrefOf = (view: ScheduleView, day: string) => `/dashboard/schedule?view=${view}&day=${day}`;
  const go = (view: ScheduleView, day: string) => {
    setAim(view);
    startSwitch(() => router.push(hrefOf(view, day)));
  };
  useEffect(() => {
    const ahead = [
      hrefOf(data.view, stepDay(data.view, data.day, -1)),
      hrefOf(data.view, stepDay(data.view, data.day, 1)),
      ...(["day", "week", "weeks", "month"] as const).filter((v) => v !== data.view).map((v) => hrefOf(v, data.day)),
    ];
    for (const href of ahead) router.prefetch(href);
  }, [router, data.view, data.day]);
  const week = data.view === "week";
  const month = data.view === "month";
  const weeks = data.view === "weeks" || month;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setHeld(null);
        setAt(null);
        setAsk(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pick = (job: PanelJob) => {
    setAsk(null);
    setHeld((h) => (h?.job?.uuid === job.uuid ? null : { job, block: null, minutes: h?.job ? h.minutes : 120, days: h?.job ? h.days : 1 }));
  };
  const pickBlock = (block: PileBlock) => {
    setAsk(null);
    setHeld((h) => (h?.block?.id === block.id ? null : { job: null, block, minutes: block.minutes, days: 1 }));
  };

  /** A block out from Jobs, onto a person's day, with Undo. */
  const placeOn = (row: PersonRow, day: string, start: number) => {
    const block = held?.block;
    if (!block || busy) return;
    setBusy(row.staffUuid);
    void placeScheduleBlock(block.id, { staffUuid: row.staffUuid, day, startMin: start })
      .then((r) => {
        setBusy(null);
        if (!r.ok) {
          toast({ text: r.error });
          return;
        }
        const text = `${block.what} on ${row.name}'s day, ${weekdayWord(day)}, ${spanWord(start, start + block.minutes)}`;
        toast({
          text: r.note ? `${text}. ${r.note}` : text,
          undo: () => {
            void unplaceScheduleBlock(block.id).then(() => {
              router.refresh();
              panel.reload();
            });
          },
        });
        setHeld(null);
        setAt(null);
        router.refresh();
        panel.reload();
      })
      .catch((e) => {
        setBusy(null);
        toast({ text: thrownWords(e, "That didn't go on. Try again.") });
      });
  };

  /** A placed block, back into Jobs, or off altogether. */
  const blockBack = (away: DayAway, remove: boolean) => {
    if (!away.blockId) return;
    setBlockOpen(null);
    void (remove ? removeScheduleBlock(away.blockId) : unplaceScheduleBlock(away.blockId))
      .then((r) => {
        toast({ text: r.ok ? (remove ? `${away.word} taken off` : `${away.word} back in Jobs`) : r.error });
        router.refresh();
        panel.reload();
      })
      .catch((e) => toast({ text: thrownWords(e, "That didn't change. Try again.") }));
  };
  const openOff = data.canBlock
    ? (row: PersonRow, away: DayAway, day: string) => (away.blockId ? () => setBlockOpen({ away, who: row.name, day: longDay(day) }) : undefined)
    : () => undefined;

  /** Book one person on the held job, and say so with Undo. */
  const book = (row: PersonRow, slots: Slot[]) => {
    if (!held?.job || busy) return;
    /* picking up and dropping still show who's free; only the booking is off */
    if (!data.canBook) {
      toast({ text: "Booking from here is off for you." });
      return;
    }
    const job = held.job;
    setBusy(row.staffUuid);
    setAsk(null);
    void bookOnce(job.uuid, row.staffUuid, slots).then((r) => {
      setBusy(null);
      if (!r.ok) {
        toast({ text: r.error });
        return;
      }
      const when =
        slots.length === 1
          ? `${weekdayWord(slots[0].day)}, ${spanWord(slots[0].start, slots[0].start + slots[0].minutes)}`
          : listDays(slots.map((s) => s.day));
      toast({
        text: `${row.name} booked on ${jobName(job)}, ${when}`,
        undo: () => {
          void Promise.all(r.rowIds.map((rowId) => takeBackBooking({ jobUuid: job.uuid, rowId }))).then(() => {
            router.refresh();
            panel.reload();
          });
        },
      });
      setHeld(null);
      setAt(null);
      router.refresh();
      panel.reload();
    });
  };

  /** A drop (or a click) on a person's row. */
  const dropOn = (row: PersonRow, place: { min: number; day: string }) => {
    if (!held) return;
    if (held.block) {
      placeOn(row, place.day, week ? WORK_START : Math.min(place.min, board.stripEnd - held.minutes));
      return;
    }
    if (!week) {
      const start = Math.min(place.min, board.stripEnd - held.minutes);
      book(row, [{ day: place.day, start, minutes: held.minutes }]);
      return;
    }
    const days = workingDaysFrom(place.day, held.days);
    const fit = daysFit(row, days);
    if (fit.not.length === 0) {
      book(row, days.map((day) => ({ day, start: WORK_START, minutes: DAY_JOB_MINUTES })));
      return;
    }
    setAsk({ row, days, ...fit });
  };

  /* a public holiday, or another day the business is shut, by name, day by
     day (Isaac, 24 October 2026: the Schedule shows them on every view) */
  const shut = useMemo(() => {
    const named = new Map<string, string>();
    for (const p of data.payloads) {
      const c = p.closed?.[0];
      if (c) named.set(p.dayISO, c.kind === "holiday" ? c.name || "Public holiday" : c.name || "Closed");
    }
    return named;
  }, [data.payloads]);
  const booked = data.capacity.reduce((n, d) => n + d.bookedMinutes, 0);
  const crew = data.capacity.reduce((n, d) => n + d.capacityMinutes, 0);
  /* beside the title, only what the pager under it doesn't already say
     (Isaac, 24 October 2026: "things are marked down twice"): how booked
     the 4 weeks or the month are; the day and the week say nothing more */
  const fact = weeks && crew > 0 ? `${Math.round((booked / crew) * 100)}% booked` : null;
  return (
    <div className="wrap sc">
      <header className="sc-head">
        <h1 className="sc-h1">Schedule</h1>
        {fact ? <span className="sc-fact">{fact}</span> : null}
        <span className="sc-headacts">
          {display ? (
            <Button kind="second" size={36} icon="x" onClick={() => setDisplay(false)}>
              Close display
            </Button>
          ) : (
            <Button kind="second" size={36} icon="maximize" onClick={toDisplay}>
              Open display
            </Button>
          )}
        </span>
      </header>
      <div className="sc-bar">
        <Tray
          ariaLabel="View"
          options={[
            { value: "day", label: "Day" },
            { value: "week", label: "Week" },
            { value: "weeks", label: "4 weeks" },
            { value: "month", label: "Month" },
          ]}
          value={switching && aim ? aim : data.view}
          onChange={(v) => go(v, data.day)}
        />
        <div className="sc-pager">
          <IconButton glyph="earlier" label="Earlier" size={32} onClick={() => go(data.view, stepDay(data.view, data.day, -1))} />
          <b>{month ? `${monthOf(data.days[0])} ${data.days[0].slice(0, 4)}` : weeks ? weekLabel(data.days) : week ? weekLabel(board.days) : longDay(data.day)}</b>
          <IconButton glyph="later" label="Later" size={32} onClick={() => go(data.view, stepDay(data.view, data.day, 1))} />
        </div>
        <Button kind="second" size={32} onClick={() => go(data.view, data.today)}>
          Today
        </Button>
        {weeks ? (
          <span className="sc-filter">
            <Tray
              ariaLabel="Show"
              options={[
                { value: "all", label: "All" },
                { value: "jobs", label: "Jobs" },
                { value: "team", label: "Team" },
              ]}
              value={monthFilter}
              onChange={setMonthFilter}
            />
          </span>
        ) : null}
      </div>

      <div className="sc-body">
        <div className={`sc-board${held ? " sc-holding" : ""}${switching ? " sc-switching" : ""}`} aria-busy={switching || undefined}>
          {weeks ? (
            <WeeksGrid data={data} filter={monthFilter} picked={pickedDay} pick={(d) => setPickedDay((p) => (p === d ? null : d))} />
          ) : week ? (
            <WeekRows board={board} held={held} at={at} busy={busy} setAt={setAt} dropOn={dropOn} nameDoor={openDaysOff} shut={shut} offDoor={openOff} />
          ) : (
            <DayRows board={board} held={held} at={at} busy={busy} setAt={setAt} dropOn={dropOn} nameDoor={openDaysOff} shut={shut} offDoor={openOff} />
          )}
          {ask ? (
            <div className="sc-ask" role="alertdialog" aria-label="Some of those days">
              <p>
                <b>
                  {ask.row.name} is {ask.not.map((n) => `${n.why} on ${weekdayWord(n.day)}`).join(", ")}.
                </b>{" "}
                {ask.free.length > 0 ? `Book ${listDays(ask.free)}?` : "Book them anyway?"}
              </p>
              <div className="sc-askacts">
                <Button kind="second" size={32} onClick={() => setAsk(null)}>
                  Cancel
                </Button>
                {ask.free.length > 0 ? (
                  <Button kind="second" size={32} onClick={() => book(ask.row, ask.days.map((day) => ({ day, start: WORK_START, minutes: DAY_JOB_MINUTES })))}>
                    All {ask.days.length} days
                  </Button>
                ) : null}
                <Button
                  kind="main"
                  size={32}
                  onClick={() =>
                    book(
                      ask.row,
                      (ask.free.length > 0 ? ask.free : ask.days).map((day) => ({ day, start: WORK_START, minutes: DAY_JOB_MINUTES })),
                    )
                  }
                >
                  {ask.free.length > 0 ? (ask.free.length === 1 ? `Just ${weekdayWord(ask.free[0])}` : `${ask.free.length} days`) : "Book anyway"}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
        {weeks ? (
          pickedDay && data.days.includes(pickedDay) ? (
            <MonthDayPanel
              key={pickedDay}
              day={pickedDay}
              cap={data.capacity.find((c) => c.dayISO === pickedDay)}
              team={data.team.find((t) => t.dayISO === pickedDay)}
              onOpen={() => go("day", pickedDay)}
              onClose={() => setPickedDay(null)}
            />
          ) : null
        ) : (
          <JobsPanel
            jobs={panel.jobs}
            blocks={panel.blocks}
            canBook={data.canBook}
            canBlock={data.canBlock}
            held={held}
            week={week}
            pick={pick}
            pickBlock={pickBlock}
            setHeld={setHeld}
            newBlock={() => setBlockForm(true)}
            removeHeld={() => {
              const b = held?.block;
              if (!b) return;
              setHeld(null);
              void removeScheduleBlock(b.id)
                .then((r) => {
                  toast({ text: r.ok ? `${b.what} taken off` : r.error });
                  panel.reload();
                })
                .catch((e) => toast({ text: thrownWords(e, "That didn't change. Try again.") }));
            }}
          />
        )}
      </div>
      {daysOff ? <RegularDaysOffForm staffProfileId={daysOff.profile} name={daysOff.name} today={data.today} onClose={() => setDaysOff(null)} /> : null}
      {blockForm ? <BlockForm onClose={() => setBlockForm(false)} onMade={() => panel.reload()} /> : null}
      {blockOpen ? (
        <BlockDialog
          away={blockOpen.away}
          who={blockOpen.who}
          day={blockOpen.day}
          onClose={() => setBlockOpen(null)}
          onBack={() => blockBack(blockOpen.away, false)}
          onRemove={() => blockBack(blockOpen.away, true)}
        />
      ) : null}
    </div>
  );
}

/* ── the rows ── */

/** A person's name: a door to their regular days off where there is one. */
function Who({ row, line, door, clash = false }: { row: PersonRow; line: string; door?: () => void; clash?: boolean }) {
  const body = (
    <>
      <Initials name={row.name} beside size={32} />
      <span className="sc-pn">
        <Fade className="sc-name">{shortName(row.name)}</Fade>
        {/* state is a word in its colour (rule 17): two at once needs a look, free time is good */}
        {clash ? (
          <StateWord tone="look">Two at once</StateWord>
        ) : line.startsWith("Free") ? (
          <StateWord tone="good">{line}</StateWord>
        ) : line ? (
          <em>{line}</em>
        ) : null}
      </span>
    </>
  );
  return door ? (
    <button type="button" className="sc-who sc-whob" onClick={door} aria-label={`${row.name}, regular days off`}>
      {body}
    </button>
  ) : (
    <div className="sc-who">{body}</div>
  );
}

type RowsProps = {
  board: ReturnType<typeof boardOf>;
  held: Held | null;
  at: { staff: string; min: number; day: string } | null;
  busy: string | null;
  setAt: (a: { staff: string; min: number; day: string } | null) => void;
  dropOn: (row: PersonRow, place: { min: number; day: string }) => void;
  nameDoor: (row: PersonRow) => (() => void) | undefined;
  /** the days the business is shut, by name */
  shut: ReadonlyMap<string, string>;
  /** a block out on a row opens what it offers, where the viewer may change it */
  offDoor: (row: PersonRow, away: DayAway, day: string) => (() => void) | undefined;
};

const pct = (min: number, a: number, b: number) => ((min - a) / (b - a)) * 100;

function DayRows({ board, held, at, busy, setAt, dropOn, nameDoor, shut, offDoor }: RowsProps) {
  const { stripStart: a, stripEnd: b } = board;
  const day = board.days[0];
  const weekend = isWeekend(day);
  const hours: number[] = [];
  for (let h = a; h < b; h += 60) hours.push(h);
  const start = held ? Math.min(at?.min ?? WORK_START, b - held.minutes) : 0;
  const end = held ? start + held.minutes : 0;

  const minuteAt = (e: DragEvent<HTMLElement> | MouseEvent<HTMLElement>, track: HTMLElement) => {
    const r = track.getBoundingClientRect();
    const x = Math.min(Math.max(e.clientX - r.left, 0), r.width);
    return Math.max(a, snap(a + (x / r.width) * (b - a)));
  };

  const closed = shut.get(day);
  const { rows, teamOf } = dayOrder(board.people);
  return (
    <div className={`sc-day${closed ? " sc-shutday" : ""}`}>
      {/* the board's head, as a job page's At a glance: the hours in white on the quiet grey */}
      <div className="sc-dhead">
        {closed ? <p className="sc-shutname">{closed}</p> : null}
        <div className="sc-axis" aria-hidden="true">
          {hours.map((h) => (
            <span key={h} style={{ left: `${pct(h, a, b)}%` }}>
              {clockWord(h, h === a)}
            </span>
          ))}
        </div>
      </div>
      <div className="sc-rows">
      {rows.map((row) => {
        const d = row.days[0];
        const team = teamOf.get(row.staffUuid);
        const teamFirst = !!team && team.staff[0] === row.staffUuid;
        const hot = !!held && at?.staff === row.staffUuid;
        /* a Saturday or Sunday is bookable but outside standard hours: no
           row says it's free, and only the row under the hand lights */
        const fit: Fit | null = held && (!weekend || hot) ? fitOf(d, start, end) : null;
        const dim = !!fit && (fit.kind === "busy" || fit.kind === "away");
        /* time off takes a line of the lane as a booking does, so nothing is
           drawn over anything; only bookings over bookings are two at once */
        const stack = stackDay([...d.blocks, ...d.away]);
        const clash = stackDay(d.blocks).clash;
        const free = d.blocks.length === 0 && d.away.length === 0;
        return (
          <div
            key={row.staffUuid}
            className={`sc-row${team ? (teamFirst ? " sc-trow sc-tfirst" : " sc-trow") : ""}${free ? " sc-freerow" : ""}${dim ? " sc-dim" : ""}${hot ? " sc-hot" : ""}`}
            /* a line a booking, where two are at once (the row's own first line is in the sheet) */
            style={stack.lines > 1 ? { minHeight: `calc(8px + ${stack.lines} * 84px)` } : undefined}
          >
            <Who row={row} line={busy === row.staffUuid ? "Booking" : weekend ? (d.away.find((x) => x.whole)?.word ?? "") : dayLine(d)} door={nameDoor(row)} clash={clash.size > 0 && busy !== row.staffUuid} />
            <div
              className="sc-track"
              onDragOver={(e) => {
                if (!held) return;
                e.preventDefault();
                setAt({ staff: row.staffUuid, min: minuteAt(e, e.currentTarget), day });
              }}
              onDrop={(e) => {
                if (!held) return;
                e.preventDefault();
                dropOn(row, { min: minuteAt(e, e.currentTarget), day });
              }}
              onMouseMove={(e) => {
                if (held) setAt({ staff: row.staffUuid, min: minuteAt(e, e.currentTarget), day });
              }}
              onClick={(e) => {
                if (held) dropOn(row, { min: minuteAt(e, e.currentTarget), day });
              }}
            >
              {hours.slice(1).map((h) => (
                <i key={h} className="sc-vl" style={{ left: `${pct(h, a, b)}%` }} />
              ))}
              <i className="sc-after" style={{ left: `${pct(WORK_END, a, b)}%` }} />
              {d.away.map((x) => (
                <OffCard
                  key={x.key}
                  away={x}
                  who={row.name}
                  when={offWhen(x)}
                  className="sc-blk sc-dcard"
                  onOpen={offDoor(row, x, day)}
                  style={{
                    left: `${pct(Math.max(x.startMin, a), a, b)}%`,
                    width: `${pct(Math.min(x.endMin, b), a, b) - pct(Math.max(x.startMin, a), a, b)}%`,
                    top: `calc(8px + ${stack.line.get(x.key) ?? 0} * 84px)`,
                  }}
                />
              ))}
              {d.blocks.map((blk) => {
                const place = {
                  left: `${pct(blk.startMin, a, b)}%`,
                  width: `${pct(blk.endMin, a, b) - pct(blk.startMin, a, b)}%`,
                  top: `calc(8px + ${stack.line.get(blk.key) ?? 0} * 84px)`,
                };
                /* the team's booking is drawn once, from its first person's row */
                if (team && blk.key === team.blk.key) return teamFirst ? <TeamCard key={blk.key} team={team} style={{ ...place, top: "8px" }} /> : null;
                if (team && `${blk.jobUuid.toLowerCase()}|${blk.startMin}|${blk.endMin}` === team.key) return null;
                return <DayCard key={blk.key} blk={blk} clash={clash.has(blk.key)} style={place} />;
              })}
              {fit && (fit.kind === "free" || fit.kind === "part") ? (
                <div
                  className={`sc-fit${fit.kind === "free" ? " sc-ok" : " sc-part"}`}
                  style={{
                    left: `${pct(fit.kind === "free" ? start : fit.from, a, b)}%`,
                    width: `${pct(fit.kind === "free" ? end : fit.to, a, b) - pct(fit.kind === "free" ? start : fit.from, a, b)}%`,
                  }}
                >
                  <Fade>
                    {hot && fit.kind === "free" ? `Drop to ${held?.block ? "block out" : "book"} ${row.name.split(" ")[0]}, ${spanWord(start, end)}` : fitWord(fit, start, end)}
                  </Fade>
                </div>
              ) : null}
            </div>
          </div>
        );
      })}
      </div>
    </div>
  );
}

/** A person's week as bars: the same job on days side by side is one bar. */
function weekBars(row: PersonRow): { key: string; first: number; last: number; blk: DayBlock }[] {
  const out: { key: string; first: number; last: number; blk: DayBlock }[] = [];
  row.days.forEach((d, i) => {
    for (const blk of d.blocks) {
      const prev = out.find((o) => o.blk.jobUuid === blk.jobUuid && o.last === i - 1);
      if (prev) prev.last = i;
      else out.push({ key: blk.key, first: i, last: i, blk });
    }
  });
  return out;
}

function WeekRows({ board, held, at, busy, setAt, dropOn, nameDoor, shut, offDoor }: RowsProps) {
  const days = board.days;
  const col = at && held ? days.indexOf(at.day) : -1;
  const span = held && col >= 0 ? workingDaysFrom(days[col], held.days) : [];
  const shown = span.filter((d) => days.includes(d));
  return (
    <div className="sc-week">
      <div className="sc-wh">
        <div />
        {days.map((d) => (
          <b key={d}>
            {dayHead(d)}
            {shut.get(d) ? <em className="sc-shutname">{shut.get(d)}</em> : null}
          </b>
        ))}
      </div>
      <div className="sc-rows">
      {board.people.map((row) => {
        const fit = held && span.length ? daysFit(row, span) : null;
        const hot = !!held && at?.staff === row.staffUuid;
        const dim = !!fit && fit.free.length === 0;
        return (
          <div key={row.staffUuid} className={`sc-wrow${dim ? " sc-dim" : ""}${hot ? " sc-hot" : ""}`}>
            <Who row={row} line={busy === row.staffUuid ? "Booking" : weekLine(row)} door={nameDoor(row)} />
            <div className="sc-cells">
              {days.map((d, i) => (
                <div
                  key={d}
                  className={`sc-cell${shut.has(d) ? " sc-cellshut" : ""}`}
                  style={{ gridColumn: `${i + 1}`, gridRow: "1 / -1" }}
                  onDragOver={(e) => {
                    if (!held) return;
                    e.preventDefault();
                    setAt({ staff: row.staffUuid, min: WORK_START, day: d });
                  }}
                  onDrop={(e) => {
                    if (!held) return;
                    e.preventDefault();
                    dropOn(row, { min: WORK_START, day: d });
                  }}
                  onMouseEnter={() => held && setAt({ staff: row.staffUuid, min: WORK_START, day: d })}
                  onClick={() => held && dropOn(row, { min: WORK_START, day: d })}
                />
              ))}
              {weekBars(row).map((w) => (
                <BookingCard
                  key={w.key}
                  blk={w.blk}
                  crew={w.blk.with.length + 1}
                  when={`${w.last > w.first ? `${w.last - w.first + 1} days, ` : ""}${clockWord(w.blk.startMin, true)}`}
                  className="sc-wbar"
                  style={{ gridColumn: `${w.first + 1} / ${w.last + 2}` }}
                />
              ))}
              {row.days.map((d, i) =>
                d.away.map((x) => (
                  <OffCard key={x.key} away={x} who={row.name} when={offWhen(x)} className="sc-wbar" onOpen={offDoor(row, x, d.day)} style={{ gridColumn: `${i + 1}` }} />
                )),
              )}
              {fit && fit.free.length > 0 && shown.length > 0 ? (
                <div
                  className={`sc-wbar sc-fitw${fit.not.length === 0 ? " sc-ok" : " sc-part"}`}
                  style={{ gridColumn: `${days.indexOf(shown[0]) + 1} / ${days.indexOf(shown[shown.length - 1]) + 2}` }}
                >
                  <Fade>
                    {fit.not.length === 0
                      ? hot
                        ? `Drop to ${held?.block ? "block out" : "book"} ${row.name.split(" ")[0]}, ${listDays(fit.free)}`
                        : `Free ${listDays(fit.free)}`
                      : `Free ${listDays(fit.free)}`}
                  </Fade>
                </div>
              ) : null}
            </div>
          </div>
        );
      })}
      </div>
    </div>
  );
}

/* ── 4 weeks and Month: how full each weekday is, and who's off ── */

const FILL_TONE = { Room: "good", Full: "look", Over: "wrong" } as const;

/* THE MONTH, ALL TOGETHER (Isaac, 24 October 2026: "You need to be able to
   see both combined. For the month view, don't have the hours on there. Just
   have the capacity"). A weekday's tile says how full the crew is (Room,
   Full or Over, and the percentage, the crew's hours less whoever is off),
   the public holiday by name, the day's events, and who's off and why. Jobs
   narrows it to the capacity, Team to who's off, holidays and events.
   Pressing a day opens its panel beside the month ("so you can quickly
   check each day"). */
export type MonthFilter = "all" | "jobs" | "team";

function WeeksGrid({
  data,
  filter,
  picked,
  pick,
}: {
  data: SchedulePage;
  filter: MonthFilter;
  picked: string | null;
  pick: (day: string) => void;
}) {
  const byDay = new Map(data.capacity.map((d) => [d.dayISO, d]));
  const teamBy = new Map(data.team.map((t) => [t.dayISO, t]));
  const fits = filter === "team" ? 4 : 3;
  /* the month's five rows and 4 weeks' four share the same height, so the
     month says who's off as their initials alone, in a row, and the day's
     panel says why (Isaac, 25 October 2026: "when you get to the month,
     everything seems to get bigger… doesn't quite fit") */
  const month = data.view === "month";
  const discs = 5;
  return (
    <div className="sc-weeks">
      <div className="sc-wkh">
        {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].map((w) => (
          <b key={w}>{w}</b>
        ))}
      </div>
      <div className="sc-wkgrid">
        {/* a month starts on its first weekday's column */}
        {Array.from({ length: (new Date(`${data.days[0]}T00:00:00Z`).getUTCDay() + 6) % 7 }, (_, i) => (
          <span key={`lead${i}`} aria-hidden="true" />
        ))}
        {data.days.map((d, i) => {
          const c = byDay.get(d);
          const t = teamBy.get(d);
          const newMonth = i === 0 || monthOf(d) !== monthOf(data.days[i - 1]);
          const word = c ? fillWord(c.fillPct, c.over) : null;
          const off = filter === "jobs" ? [] : (t?.off ?? []);
          const events = filter === "jobs" ? [] : (t?.events ?? []);
          return (
            <button
              key={d}
              type="button"
              className={`sc-wk${d === data.today ? " sc-wktoday" : ""}${t?.holiday ? " sc-wkshut" : ""}`}
              aria-pressed={picked === d}
              onClick={() => pick(d)}
              aria-label={`${longDay(d)}${t?.holiday ? `, ${t.holiday}` : ""}`}
            >
              <span className="sc-wkd">
                {dayNum(d)}
                {newMonth ? ` ${monthOf(d).slice(0, 3)}` : ""}
              </span>
              {t?.holiday ? <span className="sc-wkhol">{t.holiday}</span> : null}
              {filter !== "team" && c && c.fillPct !== null && word ? (
                <span className="sc-wkcap">
                  <span className="sc-wkbar" aria-hidden="true">
                    <i className={`sc-wkfill sc-wk--${word.toLowerCase()}`} style={{ width: `${Math.min(c.fillPct, 100)}%` }} />
                  </span>
                  <StateWord tone={FILL_TONE[word]}>{word}</StateWord>
                  <span className="sc-wkpc">{c.fillPct}%</span>
                </span>
              ) : filter !== "team" && !t?.holiday ? (
                <span className="sc-wkj">No crew hours</span>
              ) : null}
              {events.map((e) => (
                <span key={e.id} className="sc-wkev">
                  <Icon name="calendar" size={12} />
                  <Fade>{[e.title, e.when].filter(Boolean).join(", ")}</Fade>
                </span>
              ))}
              {month ? (
                off.length > 0 ? (
                  <span className="sc-wkoffs" aria-label={`Off: ${off.map((o) => o.name).join(", ")}`}>
                    {off.slice(0, discs).map((o) => (
                      <Initials key={o.staffUuid} name={o.name} size={24} />
                    ))}
                    {off.length > discs ? <span className="sc-wkj">{off.length - discs} more</span> : null}
                  </span>
                ) : null
              ) : (
                <>
                  {off.slice(0, fits).map((o) => (
                    <span key={o.staffUuid} className="sc-wkoff">
                      <Initials name={o.name} size={24} />
                      <span>
                        <b>{shortName(o.name)}</b>
                        <em>{[o.why ?? "Off", o.part].filter(Boolean).join(", ")}</em>
                      </span>
                    </span>
                  ))}
                  {off.length > fits ? <span className="sc-wkj">{off.length - fits} more off</span> : null}
                </>
              )}
              {filter === "team" && off.length === 0 && events.length === 0 && !t?.holiday ? <span className="sc-wkj">Everyone in</span> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* the day's read, loaded when a panel first opens: the board's own screens
   never need the Workboard's actions until then. Outside the component, where
   the compiler doesn't have to lower an import. */
const readDay = (day: string) => import("@/app/actions/workboard").then((a) => a.scheduleDay(day));

/** One day of the month, beside it: how full it is, its holiday and events,
    who's off and why, and its jobs as the board's cards, read when it opens;
    Open the day goes to its Day view to book. */
function MonthDayPanel({
  day,
  cap,
  team,
  onOpen,
  onClose,
}: {
  day: string;
  cap: SchedulePage["capacity"][number] | undefined;
  team: TeamDay | undefined;
  onOpen: () => void;
  onClose: () => void;
}) {
  const [jobs, setJobs] = useState<{ day: string; list: { blk: DayBlock; crew: number }[] } | null>(null);
  useEffect(() => {
    let live = true;
    void readDay(day)
      .then((payload) => {
        if (!live) return;
        const seen = new Map<string, { blk: DayBlock; crew: number }>();
        for (const row of boardOf([payload]).people)
          for (const blk of row.days[0]?.blocks ?? []) {
            const had = seen.get(blk.jobUuid);
            if (!had) seen.set(blk.jobUuid, { blk, crew: blk.with.length + 1 });
            else if (blk.startMin < had.blk.startMin) seen.set(blk.jobUuid, { ...had, blk });
          }
        setJobs({ day, list: [...seen.values()].sort((a, b) => a.blk.startMin - b.blk.startMin) });
      })
      .catch(() => live && setJobs({ day, list: [] }));
    return () => {
      live = false;
    };
  }, [day]);
  const word = cap ? fillWord(cap.fillPct, cap.over) : null;
  const shown = jobs && jobs.day === day ? jobs.list : null;
  return (
    <aside className="sc-panel sc-mpanel" aria-label={longDay(day)}>
      <div className="sc-mphead">
        <h2 className="sc-h2">{longDay(day)}</h2>
        <IconButton glyph="clear" label="Close the day" size={32} onClick={onClose} />
      </div>
      {team?.holiday ? <p className="sc-wkhol">{team.holiday}</p> : null}
      {cap && cap.fillPct !== null && word ? (
        <span className="sc-wkcap">
          <span className="sc-wkbar" aria-hidden="true">
            <i className={`sc-wkfill sc-wk--${word.toLowerCase()}`} style={{ width: `${Math.min(cap.fillPct, 100)}%` }} />
          </span>
          <StateWord tone={FILL_TONE[word]}>{word}</StateWord>
          <span className="sc-wkpc">{cap.fillPct}%</span>
        </span>
      ) : null}
      <Button kind="main" size={36} onClick={onOpen}>
        Open the day
      </Button>
      {team && team.events.length > 0 ? (
        <section className="sc-mpsect" aria-label="Events">
          <h3>Events</h3>
          {team.events.map((e) => (
            <span key={e.id} className="sc-wkev">
              <Icon name="calendar" size={12} />
              <span>
                <b>{e.title}</b>
                {e.when || e.where ? <em>{[e.when, e.where].filter(Boolean).join(", ")}</em> : null}
              </span>
            </span>
          ))}
        </section>
      ) : null}
      <section className="sc-mpsect" aria-label="Who's off">
        <h3>Who&apos;s off</h3>
        {team && team.off.length > 0 ? (
          team.off.map((o) => (
            <span key={o.staffUuid} className="sc-wkoff">
              <Initials name={o.name} size={24} />
              <span>
                <b>{o.name}</b>
                <em>{[o.why ?? "Off", o.part ?? "all day"].join(", ")}</em>
              </span>
            </span>
          ))
        ) : (
          <p className="sc-off">Everyone in.</p>
        )}
      </section>
      <section className="sc-mpsect" aria-label="Jobs">
        <h3>{shown ? (shown.length === 1 ? "Jobs, 1" : `Jobs, ${shown.length}`) : "Jobs"}</h3>
        {shown === null ? (
          <p className="sc-off">Reading the day&apos;s jobs</p>
        ) : shown.length === 0 ? (
          <p className="sc-off">Nothing booked.</p>
        ) : (
          shown.map(({ blk, crew }) => (
            <BookingCard key={blk.jobUuid} blk={blk} crew={crew} when={clockWord(blk.startMin, true)} className="sc-pjob" style={{}} />
          ))
        )}
      </section>
    </aside>
  );
}

/* ── Jobs, on the right ── */

type Tab = "book" | "recent" | "all";
const SHOWN = 40;

function JobsPanel({
  jobs,
  blocks,
  canBook,
  canBlock,
  held,
  week,
  pick,
  pickBlock,
  setHeld,
  newBlock,
  removeHeld,
}: {
  /** null until the first read lands */
  jobs: PanelJob[] | null;
  /** the blocks out waiting to go on someone's day */
  blocks: PileBlock[];
  canBook: boolean;
  canBlock: boolean;
  held: Held | null;
  week: boolean;
  pick: (j: PanelJob) => void;
  pickBlock: (b: PileBlock) => void;
  setHeld: (h: Held | null) => void;
  newBlock: () => void;
  /** the held block out, taken away */
  removeHeld: () => void;
}) {
  const host = useContext(WindowsContext);
  const [tab, setTab] = useState<Tab>("book");
  const [q, setQ] = useState("");

  const all = useMemo(() => jobs ?? [], [jobs]);
  const byUuid = useMemo(() => new Map(all.map((j) => [j.uuid.toLowerCase(), j])), [all]);
  const list = useMemo(() => {
    const words = q.trim();
    let base: PanelJob[];
    if (tab === "recent") {
      base = (host?.recent ?? [])
        .filter((r) => r.ref.kind === "job")
        .map((r) => byUuid.get(r.ref.id.toLowerCase()))
        .filter((j): j is PanelJob => !!j);
    } else base = tab === "book" ? all.filter((j) => j.toBook) : all;
    return (words ? base.filter((j) => wordsMatch(j.words, words)) : base).slice(0, SHOWN);
  }, [tab, q, all, host?.recent, byUuid]);

  return (
    <aside className="sc-panel" aria-label="Jobs">
      {/* JOBS IS A CARD WITH A FILLED HEAD (Isaac, 27 November 2026, the
          Schedule mock): the title and its tabs in white on the quiet grey,
          as a job page's Activity feed holds its tabs; the search and Block
          out time at the top of the white body, which curls into the head */}
      <div className="sc-panelhead">
        <h2 className="sc-h2">Jobs</h2>
        <Tray
          ariaLabel="Which jobs"
          options={[
            { value: "book", label: "To book" },
            { value: "recent", label: "Recent" },
            { value: "all", label: "All" },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>
      <div className="sc-pbody">
      {/* BLOCKS OUT, in their own group at the top of Jobs, above the search,
          which never hides them (Isaac, 6 November 2026: "should it sit
          under jobs?", then "Sweet"); each leaves once it's on a day */}
      {canBlock && blocks.length > 0 ? (
        <ul className="sc-jobs sc-offs" aria-label="Blocked out">
          {blocks.map((b) => (
            <li key={b.id}>
              <PileCard block={b} picked={held?.block?.id === b.id} onPick={() => pickBlock(b)} />
            </li>
          ))}
        </ul>
      ) : null}
      <div className="sc-pbar">
        <SearchField label="Find a job, client or site" value={q} onChange={setQ} />
        {canBlock ? (
          <Button kind="second" size={32} icon="plus" onClick={newBlock}>
            Block out time
          </Button>
        ) : null}
      </div>
      {held?.block ? (
        <div className="sc-held">
          <span className="sc-heldn">
            <Fade>
              {held.block.what}, {lengthWord(held.block.minutes)}
            </Fade>
          </span>
          <Button kind="quiet" size={32} onClick={() => setHeld(null)}>
            Put it down
          </Button>
          <Button kind="quiet" size={32} onClick={removeHeld}>
            Take it off
          </Button>
        </div>
      ) : held?.job ? (
        <div className="sc-held">
          <span className="sc-heldn">
            <Dot hue={held.job.hue} />
            <Fade>{jobName(held.job)}</Fade>
          </span>
          {week ? (
            <Chooser aria-label="How many days" size={32} options={DAY_COUNTS} value={String(held.days)} onChange={(v) => setHeld({ ...held, days: Number(v) })} />
          ) : (
            <Chooser aria-label="How long" size={32} options={LENGTHS} value={String(held.minutes)} onChange={(v) => setHeld({ ...held, minutes: Number(v) })} />
          )}
          <Button kind="quiet" size={32} onClick={() => setHeld(null)}>
            Put it down
          </Button>
        </div>
      ) : null}
      {!canBook ? <p className="sc-off">Booking from here is off for you.</p> : null}
      {jobs === null ? (
        <Loading what="Reading the jobs" />
      ) : list.length === 0 ? (
        <p className="sc-off">{tab === "recent" ? "No jobs opened lately." : q ? "No job matches that." : "Nothing to book."}</p>
      ) : (
        <ul className="sc-jobs">
          {list.map((j) => (
            <li key={j.uuid}>
              {/* drawn as the board draws a booking (Isaac, 25 October 2026:
                  the cards to drag "don't match the job cards on the
                  schedule. They should"): the number in a solid box of the
                  job's colour, a hairline of it, the rest white */}
              <button
                type="button"
                className={`sc-job sc-card sc-card--${j.hue}${held?.job?.uuid === j.uuid ? " sc-picked" : ""}`}
                draggable
                aria-pressed={held?.job?.uuid === j.uuid}
                aria-label={jobName(j)}
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/plain", j.uuid);
                  e.dataTransfer.effectAllowed = "copy";
                  if (held?.job?.uuid !== j.uuid) pick(j);
                }}
                onClick={() => pick(j)}
              >
                {j.number ? <span className="sc-cn">{j.number}</span> : null}
                <span className="sc-cb">
                  <Fade className="sc-c1">{j.client}</Fade>
                  {/* the suburb and the kind on one line, as the Jobs list draws a job */}
                  <span className="sc-c3">
                    <Fade className="sc-c2">{[j.site, j.kind].filter(Boolean).join(", ")}</Fade>
                    {/* every job on To book is waiting for a day: the tab says it once */}
                    {j.state && tab !== "book" ? (
                      <StateWord tone={j.tone} className="sc-cs">
                        {j.state}
                      </StateWord>
                    ) : null}
                  </span>
                  {/* what the job is, two lines fading, as ServiceM8's list says it */}
                  {j.about ? (
                    <Fade lines={2} className="sc-jd">
                      {j.about}
                    </Fade>
                  ) : null}
                </span>
                {/* the grip says it can be dragged (Isaac, 20 October) */}
                <span className="sc-grip" aria-hidden="true">
                  <Icon name="grip" size={16} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      </div>
    </aside>
  );
}
