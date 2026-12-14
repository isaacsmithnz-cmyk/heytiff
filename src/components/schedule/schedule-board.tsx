"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition, type CSSProperties, type DragEvent, type MouseEvent } from "react";
import { Button, IconButton } from "@/components/parts/button";
import { Tray } from "@/components/parts/tabs";
import { SearchField } from "@/components/parts/search-field";
import { Chooser } from "@/components/parts/chooser";
import { Initials } from "@/components/parts/initials";
import { Menu } from "@/components/parts/menu";
import { Dot, StateWord } from "@/components/parts/state";
import { Fade } from "@/components/parts/fade";
import { Icon } from "@/components/shell/icon";
import { WindowsContext } from "@/components/records/records-context";
import { jobPageHref } from "@/lib/shell/links";
import { mintPressId } from "@/lib/workboard/press-id";
import { wordsMatch } from "@/lib/workboard/work-search";
import { bookJobIn, readBookInContext, takeBackBooking } from "@/app/actions/booking-sm8";
import { loadSchedulePanel } from "@/app/actions/schedule-panel";
import { starJob } from "@/app/actions/job-stars";
import type { TeamDay } from "@/lib/schedule/month-team";
import { Loading } from "@/components/parts/states";
import { BOOKING_LENGTHS_MIN } from "@/lib/integrations/sm8-booking-plan";
import { thrownWords } from "@/lib/stale-deploy";
import type { PanelJob, SchedulePage } from "@/lib/schedule/schedule-page-query";
import { RegularDaysOffForm } from "@/components/making/regular-days-off-form";
import { NewJobForm } from "@/components/making/new-job-form";
import { BlockDialog, BlockForm, OffCard, PileCard, carryNoGhost, offWhen } from "@/components/schedule/block-parts";
import { makeScheduleBlock, placeScheduleBlock, removeScheduleBlock, unplaceScheduleBlock } from "@/app/actions/schedule-blocks";
import { cancelBookings, moveBookings, undoCancelBookings, undoMoveBookings, type BookingMove } from "@/app/actions/schedule-move";
import type { PileBlock } from "@/lib/schedule/blocks";
import {
  DAY_JOB_MINUTES,
  MAX_DAYS,
  WORK_START,
  boardOf,
  clockWord,
  dayHead,
  dayLine,
  daysFit,
  firstNames,
  fitOf,
  fitWord,
  freeOn,
  isWeekend,
  lengthWord,
  listDays,
  sameDays,
  snap,
  spanWord,
  stackDay,
  stepDay,
  toHHMM,
  weekdayWord,
  fillWord,
  workingDaysFrom,
  type BoardGroup,
  type DayAway,
  type DayBlock,
  type Fit,
  type PersonRow,
  type ScheduleView,
} from "@/lib/schedule/board";

/* THE SCHEDULE (v2, step 5; 6-revisions.md, 18 October; a calendar since
   29 November 2026, Isaac's "Yes, build both" to
   https://claude.ai/artifact/M7zszqUKfcaHDYK9PFCS4v). The Day is a column
   per person with the hours down it; the Week a row per person with a
   column per day. Jobs is always there, down the right. You pick up a
   JOB (drag it, or click it) and its card goes with your hand, saying who
   and when; its hours light up in each free person's column, and dropping
   it books that person through Book in's own engine, read first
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

/** An hour on the Day, in px: a booking is drawn to scale down its column. */
export const HOUR = 66;
const px = (minutes: number) => (minutes / 60) * HOUR;

/* WHAT A BOOKING HAS ROOM TO SAY (Isaac, 29 November 2026: "less long info
   on the card, more sharp info"), by how tall its hours draw it: half an
   hour or less is one line, the number then the client; under an hour the
   band, with the start time in it, and the client; an hour adds the job's
   type under the client; an hour and a half the suburb; more than that
   where it's up to, and from two hours a client's name may take a second
   line. */
const ROOMS = ["line", "name", "time", "place", "state", "tall"] as const;
export type BookingRoom = (typeof ROOMS)[number];
export function bookingRoom(minutes: number): BookingRoom {
  const h = px(minutes) - 3;
  return h < 40 ? "line" : h < 60 ? "name" : h < 84 ? "time" : h < 100 ? "place" : h < 124 ? "state" : "tall";
}

/** Done, as a green disc with a white tick (Isaac, 29 November 2026: "Tick in the band"). */
function DoneTick() {
  return (
    <span className="sc-tick" role="img" aria-label="Done">
      <Icon name="check" size={12} />
    </span>
  );
}

const hueOf = (blk: DayBlock) => (blk.state === "done" ? "grey" : blk.hue);
const blockName = (blk: DayBlock) => `${blk.number ? `${blk.number} ` : ""}${blk.client ?? "A job"}`;
const hoursWords = (blk: DayBlock) => `${clockWord(blk.startMin, true)} to ${clockWord(blk.endMin, true)}`;

/* A BOOKING ON THE DAY (the same mock; "job number should stretch across
   top"): the job's number in a band of its colour across the top, and
   under it the client in bold, the job's type, the suburb and where it's up
   to, as far as its hours give it room (bookingRoom). THE TYPE HAS ITS OWN
   LINE AND THE START TIME SITS IN THE BAND (Isaac, 29 November 2026: "show
   job type on card", then "Yes, build it" to the type under the client
   with the time moved up beside the number): in a column a person wide
   "Service call" is cut off beside the number and beside the time, and an
   hour-long card holds two lines under its band, not three. A done
   booking's band goes grey and carries the tick where the time was; one
   that clashes with another of the person's wears an orange edge. Pressed,
   it opens what it doesn't say (BookingPop). */
export function DayBooking({
  blk,
  clash = false,
  open = false,
  onOpen,
  style,
  onPick,
  moving = false,
  sizedTo,
  onSize,
  across = false,
}: {
  blk: DayBlock;
  /** on the Day's rows: as long as its hours draw it along, so it says the
      number and the client, and from two hours the type, and no time */
  across?: boolean;
  clash?: boolean;
  open?: boolean;
  onOpen: () => void;
  style: CSSProperties;
  /** given where the booking may be moved: it can be dragged, and picked up */
  onPick?: () => void;
  /** it's in the hand: what's left here is where it was */
  moving?: boolean;
  /** while its bottom edge is being pulled, the end it would have */
  sizedTo?: number;
  /** given where it may be made longer or shorter: the press on its bottom edge */
  onSize?: (e: MouseEvent<HTMLElement>) => void;
}) {
  const done = blk.state === "done";
  const state = blk.state && !done ? STATE_WORD[blk.state] : null;
  const minutes = (sizedTo ?? blk.endMin) - blk.startMin;
  const room = across ? "across" : bookingRoom(minutes);
  const rank = across ? -1 : ROOMS.indexOf(room as BookingRoom);
  return (
    <button
      type="button"
      className={`sc-bk sc-bk--${room} sc-card--${hueOf(blk)}${done ? " sc-bkdone" : ""}${clash ? " sc-clash" : ""}${open ? " sc-bkopen" : ""}${moving ? " sc-bkmoving" : ""}${sizedTo !== undefined ? " sc-bksizing" : ""}`}
      style={style}
      aria-label={`${blockName(blk)}, ${hoursWords(blk)}${done ? ", done" : state ? `, ${state.word.toLowerCase()}` : ""}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      draggable={onPick ? true : undefined}
      onDragStart={
        onPick
          ? (e) => {
              e.dataTransfer.setData("text/plain", blk.key);
              e.dataTransfer.effectAllowed = "move";
              carryNoGhost(e);
              /* picked up a beat later: the drag has begun before the board changes under it */
              if (!moving) window.setTimeout(onPick, 0);
            }
          : undefined
      }
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
    >
      <span className="sc-band">
        <b>{blk.number ?? ""}</b>
        {room === "line" ? null : done ? <DoneTick /> : across ? null : <span className="sc-bkt">{clockWord(blk.startMin, true)}</span>}
      </span>
      <span className="sc-bkb">
        <Fade lines={room === "tall" ? 2 : 1} className="sc-bkc">
          {blk.client ?? "A job"}
        </Fade>
        {across && minutes >= KIND_FROM && blk.kind ? <Fade className="sc-bkk">{blk.kind}</Fade> : null}
        {rank >= 2 && blk.kind ? <Fade className="sc-bkk">{blk.kind}</Fade> : null}
        {rank >= 3 && blk.suburb ? <Fade className="sc-bks">{blk.suburb}</Fade> : null}
        {rank >= 4 && state ? (
          <StateWord tone={state.tone} className="sc-bkst">
            {state.word}
          </StateWord>
        ) : null}
        {done && room === "line" ? <DoneTick /> : null}
      </span>
      {sizedTo !== undefined ? <span className="sc-sizeto">{`${clockWord(blk.startMin, blk.startMin < 720 !== sizedTo < 720)} to ${clockWord(sizedTo, true)}`}</span> : null}
      {/* the bottom edge, or on the Day's rows the right, pulled to make it longer or shorter */}
      {onSize && room !== "line" ? <span className={`sc-edge${across ? " sc-edge--x" : ""}`} aria-hidden="true" draggable={false} onMouseDown={onSize} /> : null}
    </button>
  );
}

/* WHAT A BOOKING DOESN'T SAY, beside it when it's pressed (the mock's "A
   booking clicked"): the job's number in its colour and the client, the
   kind and the suburb; the hours and where it's up to; who's on it; the
   street; what the job is; the way into the job; and Move, where it may
   be moved, and Cancel booking. And your star on the job, as the job page's Actions has it
   (bug 154, Isaac, 30 November 2026: "put star optin on job card pop up
   when you click it"): read as it opens, Star or Starred, a press turning
   it over, and back as it was if that didn't take, the shell's toast saying
   so as the job page's does. */
function BookingPop({
  blk,
  who,
  side,
  left,
  onClose,
  onMove,
  onCancel,
}: {
  blk: DayBlock;
  who: string;
  /** under the booking's row, or over it for the rows low on the board */
  side: "below" | "above";
  /** where along the row it starts, from the booking's start; none for one late in the day, held to the right */
  left?: string;
  onClose: () => void;
  onMove?: () => void;
  onCancel?: () => void;
}) {
  const state = blk.state ? STATE_WORD[blk.state] : null;
  const [starred, setStarred] = useState<boolean | null>(null);
  const host = useContext(WindowsContext);
  useEffect(() => {
    let live = true;
    /* read with a plain request, not a server action, so it never waits behind one (lib: api/jobs/starred) */
    void fetch(`/api/jobs/starred?job=${encodeURIComponent(blk.jobUuid)}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ starred: boolean }>) : { starred: false }))
      .then((r) => live && setStarred(r.starred === true), () => live && setStarred(false));
    return () => {
      live = false;
    };
  }, [blk.jobUuid]);
  /* pressable from the start: before the read lands it stars, which is the same for a job already starred */
  const star = async () => {
    const on = !starred;
    setStarred(on);
    const r = await starJob(blk.jobUuid, on).catch(() => ({ ok: false as const, error: on ? "That didn't star. Try it again." : "That didn't unstar. Try it again." }));
    if (!r.ok) {
      setStarred(!on);
      host?.toast(r.error);
    } else host?.toast(on ? "Added to Starred" : "Removed from Starred");
  };
  const where = [blk.street, blk.suburb].filter(Boolean).join(", ");
  const kind = [blk.kind, blk.suburb].filter(Boolean).join(", ");
  return (
    <div className={`sc-pop sc-pop--${side} sc-card--${hueOf(blk)}`} role="dialog" aria-label={blockName(blk)} style={left === undefined ? { right: 8 } : { left }} onClick={(e) => e.stopPropagation()}>
      <div className="sc-pophead">
        {blk.number ? <span className="sc-popn">{blk.number}</span> : null}
        <span className="sc-popname">
          <b>{blk.client ?? "A job"}</b>
          {kind ? <span>{kind}</span> : null}
        </span>
        <IconButton glyph="close" label="Close" size={32} onClick={onClose} />
      </div>
      <p className="sc-popwhen">
        <b>{hoursWords(blk)}</b>
        {state ? <StateWord tone={state.tone}>{state.word}</StateWord> : null}
      </p>
      <p className="sc-popline">{who}</p>
      {where ? <p className="sc-popline">{where}</p> : null}
      {blk.about ? (
        <Fade lines={3} className="sc-popabout">
          {blk.about}
        </Fade>
      ) : null}
      <div className="sc-popacts">
        <Button kind="main" size={32} href={jobPageHref(blk.jobUuid)}>
          Open job
        </Button>
        {/* parked at the top of the list, to be put down on any day */}
        {onMove ? (
          <Button kind="second" size={32} onClick={onMove}>
            Move
          </Button>
        ) : null}
        <Button kind="second" size={32} icon="star" aria-pressed={!!starred} onClick={() => void star()}>
          {starred ? "Starred" : "Star"}
        </Button>
        {/* off at once, as ServiceM8's Cancel booking takes it, with Undo */}
        {onCancel ? (
          <Button kind="delete" size={32} onClick={onCancel}>
            Cancel booking
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/* A BOOKING IN THE WEEK (the mock's "The week"): one line, the number in
   its colour, the start time, the client; a job over days is one bar with
   its suburb; a person and how many where more than one is on it; the tick
   when it's done. It opens the job, and one day's booking can be dragged
   to another day or person, keeping its hours. */
export function WeekLine({
  blk,
  days,
  clash = false,
  style,
  onPick,
  moving = false,
}: {
  blk: DayBlock;
  days: number;
  clash?: boolean;
  style: CSSProperties;
  /** given where the booking may be moved: it can be dragged to another day or person */
  onPick?: () => void;
  moving?: boolean;
}) {
  const crew = blk.with.length + 1;
  const done = blk.state === "done";
  return (
    <Link
      href={jobPageHref(blk.jobUuid)}
      className={`sc-wbar sc-wl sc-card--${hueOf(blk)}${done ? " sc-bkdone" : ""}${clash ? " sc-clash" : ""}${moving ? " sc-bkmoving" : ""}`}
      style={style}
      draggable={onPick ? true : false}
      onDragStart={
        onPick
          ? (e) => {
              e.dataTransfer.setData("text/plain", blk.key);
              e.dataTransfer.effectAllowed = "move";
              carryNoGhost(e);
              if (!moving) window.setTimeout(onPick, 0);
            }
          : undefined
      }
      aria-label={`${blockName(blk)}, ${days > 1 ? `${days} days, ` : ""}${clockWord(blk.startMin, true)}${crew > 1 ? `, ${crew} people` : ""}${done ? ", done" : ""}`}
    >
      {blk.number ? <span className="sc-wln">{blk.number}</span> : null}
      <span className="sc-wlb">
        <span className="sc-wlt">{clockWord(blk.startMin, true)}</span>
        <Fade className="sc-wlc">{blk.client ?? "A job"}</Fade>
        {days > 1 && blk.suburb ? <Fade className="sc-wls">{blk.suburb}</Fade> : null}
        {crew > 1 ? (
          <span className="sc-crew">
            <Icon name="user" size={12} />
            {crew}
          </span>
        ) : null}
        {done ? <DoneTick /> : null}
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

/** A booking picked up off the board, to go somewhere else: the column or
    row it came from, its day, and each person's own booking of it (a team's
    column holds one each, and they move together). */
type Moving = { blk: DayBlock; from: string; day: string; acts: { activity: string; staffUuid: string }[]; who?: string };

/** A team's booking lands only where all of its people are: their column, on any day. */
const takesTeam = (group: BoardGroup, move: Moving) =>
  move.acts.length <= 1 || move.acts.every((x) => group.rows.some((r) => r.staffUuid.toLowerCase() === x.staffUuid.toLowerCase()));

/* MOVE PARKS THE BOOKING (Isaac, 1 December 2026: "move should park the job
   card to top of job list so you can scroll trhough sched then place", then
   "Yes, build both"): Move on a booking's card puts it at the top of the
   list, under Moving, where it stays while the days and views change (the
   board remounts with each, so it lives here, outside it); it's picked up
   from there as a job is, and put down on anyone on any day, or Put it back
   leaves it where it was. */
let parkedKept: Moving | null = null;
const parkWatchers = new Set<() => void>();
function setParked(m: Moving | null) {
  parkedKept = m;
  parkWatchers.forEach((fn) => fn());
}
/** Moving emptied: for a fresh start, as the tests make one. */
export const clearParked = () => setParked(null);
const watchParked = (fn: () => void) => {
  parkWatchers.add(fn);
  return () => {
    parkWatchers.delete(fn);
  };
};
const useParked = () =>
  useSyncExternalStore(
    watchParked,
    () => parkedKept,
    () => null,
  );
/** What's picked up: a job to book or a block out to put on someone, from
    Jobs; or a booking off the board, to move (one of the three). */
type Held = { job: PanelJob | null; block: PileBlock | null; move: Moving | null; minutes: number; days: number };
type Slot = { day: string; start: number; minutes: number };

/** Book in's engine, as the Visit form drives it: read ServiceM8 for the
    days first, then book. A Quote booked stays a Quote: a quote visit. */
async function bookOnce(jobUuid: string, staffUuids: readonly string[], slots: readonly Slot[]): Promise<{ ok: true; rowIds: string[] } | { ok: false; error: string }> {
  try {
    const ctx = await readBookInContext({ jobUuid, days: [...new Set(slots.map((s) => s.day))] });
    if (!ctx.ok) return ctx;
    const r = await bookJobIn({
      jobUuid,
      pressId: mintPressId(),
      seen: { jobEditDate: ctx.job.editDate, readAt: ctx.readAt },
      makeWorkOrder: false,
      /* a time already gone today, or a day gone, books as ServiceM8 would */
      anyTime: true,
      bookings: staffUuids.flatMap((staffUuid) => slots.map((s) => ({ staffUuid, day: s.day, start: toHHMM(s.start), minutes: s.minutes }))),
    });
    return r.ok ? { ok: true, rowIds: r.rowIds } : { ok: false, error: r.error };
  } catch (e) {
    return { ok: false, error: thrownWords(e, "That didn't book. Try again.") };
  }
}
type Ask = { rows: PersonRow[]; days: string[]; free: string[]; not: { day: string; why: string }[] };
/** A drop on a team's column or row: who of them is it for? */
type WhoAsk = { group: BoardGroup; place: { min: number; day: string } };
/** An empty spot pressed on the calendar: whose, when, where the pointer was
    on the board (x, y, in its width), and which question it's on. */
type Spot = { group: BoardGroup; place: { min: number; day: string }; x: number; y: number; width: number; height: number; step: "what" | "job" };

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
  /* LET GO, IT'S BOOKED (Isaac, 2 December 2026: "doesnt release when you
     let go of mouse", then "just have it so it works immediatley. the toast
     will tell you its booked in sm8"): a drop that books, moves or places a
     block is on the board at once, as the booking it makes, and the hand is
     free for the next; ServiceM8 is told behind it, the toast says when it
     has it, and a refusal takes it off again and says why */
  const [pending, setPending] = useState<Pending[]>([]);
  /** where the last drop (or press) put what was held */
  const dropped = useRef<{ staff: string; min: number; day: string } | null>(null);
  const nextPending = useRef(0);
  /** What's held, onto the board as it's sent; the id takes it off once ServiceM8 answers. */
  const putDown = (made?: { held: Held; at: { staff: string; min: number; day: string } }) => {
    const id = ++nextPending.current;
    const h = made ? made.held : held;
    const at = made ? made.at : dropped.current;
    if (h && at) setPending((ps) => [...ps, { id, held: h, at }]);
    setHeld(null);
    setAt(null);
    return id;
  };
  const settle = (id: number) => setPending((ps) => ps.filter((p) => p.id !== id));
  const [ask, setAsk] = useState<Ask | null>(null);
  const [who, setWho] = useState<WhoAsk | null>(null);
  const [daysOff, setDaysOff] = useState<{ profile: string; name: string } | null>(null);
  /* Block out time's form: from Time blocks' Add, or for a spot pressed on the calendar */
  const [makingJob, setMakingJob] = useState(false);
  const [blockForm, setBlockForm] = useState<{ spot: Spot | null } | null>(null);
  /* A PRESS ON AN EMPTY SPOT asks what goes there (Isaac, 1 December 2026:
     "abilty to click on the calendar to create booking, pop up says time
     block or job", then "Yes, build it"): a job, found and booked there, or
     a time block, made and put there. */
  const [spot, setSpot] = useState<Spot | null>(null);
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

  /* WHAT'S HELD GOES WITH THE HAND (Isaac, 29 November 2026: "get the drag
     to sched working well. current one is broken and gives you a nghosut
     instead ogf cradf"): the browser's own drag picture is switched off
     (carryNoGhost) and the job's real card follows the pointer, dragged or
     carried after a click, saying who it's over and when. It is moved
     straight on the element, not through state, so a drag draws nothing
     else again. */
  const wrapRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const placeCard = useCallback(() => {
    const el = cardRef.current;
    const wrap = wrapRef.current;
    const at = pointer.current;
    if (!el || !wrap) return;
    if (!at) {
      el.style.visibility = "hidden";
      return;
    }
    const r = wrap.getBoundingClientRect();
    const w = el.offsetWidth;
    /* to the right of the hand and under it; to its left where the screen ends */
    const x = at.x + 16 + w > window.innerWidth ? at.x - 16 - w : at.x + 16;
    el.style.visibility = "visible";
    el.style.transform = `translate(${Math.round(x - r.left)}px, ${Math.round(at.y + 16 - r.top)}px)`;
  }, []);
  useEffect(() => {
    const move = (e: globalThis.MouseEvent) => {
      /* a drag's last event reports 0, 0 */
      if (e.clientX === 0 && e.clientY === 0) return;
      pointer.current = { x: e.clientX, y: e.clientY };
      placeCard();
    };
    document.addEventListener("mousemove", move);
    document.addEventListener("mousedown", move);
    document.addEventListener("dragover", move);
    return () => {
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mousedown", move);
      document.removeEventListener("dragover", move);
    };
  }, [placeCard]);
  /* LET GO OFF THE CALENDAR, IT GOES BACK (Isaac, 30 November 2026: "drag
     to book is broken. releasing card should send it back to list if not
     placed on the calendar"): a drag that ends anywhere but a column or a
     day puts what it carried down, so a job goes back to Jobs and a booking
     stays where it was, instead of staying on the hand. A drop that lands
     says so (dropOn), and every drag starts unlanded. */
  const landed = useRef(false);
  /** where the dragged card came from, to fly back to */
  const origin = useRef<DOMRect | null>(null);
  /* LET GO, IT FLIES HOME (Isaac, 2 December 2026: "releasing card should
     fly back to postion as a ghost then slow down as it arrives inplace"):
     the card in the hand, faint, goes from where it was let go to where it
     was picked up from, fast then slowing as it gets there */
  const flyBack = useCallback(() => {
    const card = cardRef.current;
    const to = origin.current;
    const host = card?.parentElement;
    if (!card || !to || !host || typeof card.animate !== "function" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const seen = card.style.visibility === "visible";
    const from = seen ? card.getBoundingClientRect() : null;
    const at = pointer.current;
    if (!from && !at) return;
    const start = from ? { x: from.left, y: from.top } : { x: at!.x + 16, y: at!.y + 16 };
    const h = host.getBoundingClientRect();
    const ghost = card.cloneNode(true) as HTMLElement;
    ghost.classList.add("sc-flyback");
    ghost.removeAttribute("style");
    ghost.style.left = `${to.left - h.left}px`;
    ghost.style.top = `${to.top - h.top}px`;
    host.appendChild(ghost);
    const sx = to.width / Math.max(ghost.offsetWidth, 1);
    const sy = to.height / Math.max(ghost.offsetHeight, 1);
    const flight = ghost.animate(
      [
        { transform: `translate(${start.x - to.left}px, ${start.y - to.top}px)`, opacity: 0.85 },
        { transform: `scale(${sx}, ${sy})`, opacity: 0.25 },
      ],
      { duration: 520, easing: "cubic-bezier(.16, 1, .3, 1)" },
    );
    flight.onfinish = () => ghost.remove();
    flight.oncancel = () => ghost.remove();
  }, []);
  useEffect(() => {
    const began = (e: globalThis.DragEvent) => {
      landed.current = false;
      origin.current = e.target instanceof Element ? e.target.getBoundingClientRect() : null;
    };
    const ended = () => {
      if (landed.current) return;
      flyBack();
      /* after the pick a drag queues as it starts, however short the drag */
      window.setTimeout(() => {
        setHeld(null);
        setAt(null);
        setAsk(null);
        setWho(null);
      }, 0);
    };
    document.addEventListener("dragstart", began);
    document.addEventListener("dragend", ended);
    return () => {
      document.removeEventListener("dragstart", began);
      document.removeEventListener("dragend", ended);
    };
  }, [flyBack]);
  const setCard = useCallback(
    (el: HTMLDivElement | null) => {
      cardRef.current = el;
      placeCard();
    },
    [placeCard],
  );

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
        setWho(null);
        setSpot(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pick = (job: PanelJob) => {
    setAsk(null);
    setWho(null);
    setHeld((h) => (h?.job?.uuid === job.uuid ? null : { job, block: null, move: null, minutes: h?.job ? h.minutes : 120, days: h?.job ? h.days : 1 }));
  };
  const pickBlock = (block: PileBlock) => {
    setAsk(null);
    setWho(null);
    setHeld((h) => (h?.block?.id === block.id ? null : { job: null, block, move: null, minutes: block.minutes, days: 1 }));
  };

  /* A BOOKING IS PICKED UP AND PUT DOWN SOMEWHERE ELSE (Isaac, 29 November
     2026: "also drag jobs to change timing"): dragged, or by Move on its
     details, it goes with the hand as a job from Jobs does and lands at a
     new time, on another day of the week, or on someone else. It moves
     through the phone's own engine (moveBookings: the new booking first,
     the old one off, whoever was moved told on their phone), with Undo on
     the toast. One that's done, under way or on a job that's closed stays
     where it is. A team's booking is one each, and they move together, in
     time only. */
  const canMove = (blk: DayBlock) => data.canBook && blk.state === null;
  const actsOf = (group: BoardGroup, blk: DayBlock, day: string) =>
    group.rows.flatMap((r) => {
      const mine = r.days.find((d) => d.day === day)?.blocks.find((b) => b.jobUuid === blk.jobUuid && b.startMin === blk.startMin && b.endMin === blk.endMin);
      return mine ? [{ activity: mine.key, staffUuid: r.staffUuid }] : [];
    });
  const pickBooking = (group: BoardGroup, blk: DayBlock, day: string) => {
    setAsk(null);
    setWho(null);
    setHeld((h) => (h?.move?.blk.key === blk.key ? null : { job: null, block: null, move: { blk, from: group.key, day, acts: actsOf(group, blk, day) }, minutes: blk.endMin - blk.startMin, days: 1 }));
  };
  const parked = useParked();
  /** Move on a booking's card: parked under Moving, kept across days and views. */
  const parkBooking = (group: BoardGroup, blk: DayBlock, day: string) => {
    setAsk(null);
    setWho(null);
    setHeld(null);
    const acts = actsOf(group, blk, day);
    const who = firstNames(group.rows.filter((r) => acts.some((x) => x.staffUuid.toLowerCase() === r.staffUuid.toLowerCase())).map((r) => r.name));
    setParked({ blk, from: group.key, day, acts, who });
  };
  /** The parked booking, picked up from Moving as a job is from Jobs; a second press puts it down. */
  const pickParked = () => {
    if (!parked) return;
    setAsk(null);
    setWho(null);
    setHeld((h) => (h?.move?.blk.key === parked.blk.key ? null : { job: null, block: null, move: parked, minutes: parked.blk.endMin - parked.blk.startMin, days: 1 }));
  };
  const unpark = () => {
    if (held?.move && parked && held.move.blk.key === parked.blk.key) {
      setHeld(null);
      setAt(null);
    }
    setParked(null);
  };
  /** Cancel booking: off at once for everyone on it, said with Undo. */
  const cancelBooking = (group: BoardGroup, blk: DayBlock, day: string) => {
    const acts = actsOf(group, blk, day);
    if (acts.length === 0) return;
    const who = firstNames(group.rows.filter((r) => acts.some((x) => x.staffUuid.toLowerCase() === r.staffUuid.toLowerCase())).map((r) => r.name));
    void cancelBookings({ activities: acts.map((x) => x.activity) })
      .then((r) => {
        if (!r.ok) {
          toast({ text: r.error });
          router.refresh();
          return;
        }
        const said = `${blockName(blk)} taken off ${who}, ${weekdayWord(day)} ${clockWord(blk.startMin)} to ${clockWord(blk.endMin, true)}`;
        const undo = r.undo;
        toast({
          text: r.state === "trial" ? `${said}. Trial run: nothing went to ServiceM8.` : said,
          undo: undo.length
            ? () => {
                void undoCancelBookings({ undo })
                  .then((u) => {
                    if (!u.ok) toast({ text: u.error });
                    router.refresh();
                  })
                  .catch((e) => toast({ text: thrownWords(e, "That didn't go back. Try again.") }));
              }
            : undefined,
        });
        if (parked?.blk.key === blk.key) setParked(null);
        router.refresh();
      })
      .catch((e) => {
        toast({ text: thrownWords(e, "That didn't come off. Try again.") });
      });
  };
  const stamp = (day: string, min: number) => `${day} ${toHHMM(min)}:00`;
  const sendMove = (bookings: BookingMove[]) => {
    if (bookings.length === 0) return;
    setWho(null);
    const id = putDown();
    void moveBookings({ bookings })
      .then((r) => {
        settle(id);
        if (!r.ok) {
          toast({ text: r.error });
          return;
        }
        const undo = r.undo;
        toast({
          text: r.state === "trial" ? `${r.said}. Trial run: nothing went to ServiceM8.` : r.said,
          undo: undo
            ? () => {
                void undoMoveBookings({ undo })
                  .then((u) => {
                    if (!u.ok) toast({ text: u.error });
                    router.refresh();
                  })
                  .catch((e) => toast({ text: thrownWords(e, "That didn't go back. Try again.") }));
              }
            : undefined,
        });
        /* the parked booking, put down: Moving empties */
        if (parkedKept && bookings.some((b) => parkedKept!.acts.some((x) => x.activity === b.activity))) setParked(null);
        router.refresh();
      })
      .catch((e) => {
        settle(id);
        toast({ text: thrownWords(e, "That didn't move. Try again.") });
      });
  };
  /** The held booking, put down on a person: at this time on the Day, on this day in the Week. */
  const moveTo = (row: PersonRow, group: BoardGroup, place: { min: number; day: string }) => {
    const m = held?.move;
    if (!m || !held) return;
    const team = m.acts.length > 1;
    if (!takesTeam(group, m)) {
      toast({ text: "A team's booking moves in time. Open the job to change who's on it." });
      return;
    }
    const start = week ? m.blk.startMin : Math.min(place.min, board.stripEnd - held.minutes);
    const end = start + held.minutes;
    /* put down where it was: nothing to move */
    if (group.key === m.from && place.day === m.day && start === m.blk.startMin && end === m.blk.endMin) {
      setHeld(null);
      setAt(null);
      return;
    }
    sendMove(
      m.acts.map((a) => ({
        activity: a.activity,
        ...(team || a.staffUuid.toLowerCase() === row.staffUuid.toLowerCase() ? {} : { to: row.staffUuid }),
        start: stamp(place.day, start),
        end: stamp(place.day, end),
      })),
    );
  };
  /** A booking's bottom edge, let go at a new end: longer or shorter, for everyone on it. */
  const resizeBooking = (group: BoardGroup, blk: DayBlock, day: string, end: number) => {
    if (end === blk.endMin || !canMove(blk)) return;
    sendMove(
      actsOf(group, blk, day).map((a) => ({ activity: a.activity, start: stamp(day, blk.startMin), end: stamp(day, end) })),
    );
  };

  /** A time block, held or just made, onto a person's day, with Undo. */
  const placeOn = (row: PersonRow, day: string, start: number, made?: PileBlock) => {
    const block = made ?? (held ? held.block : null);
    if (!block) return;
    /* made from a spot: on the board at once too */
    const id = putDown(made ? { held: { job: null, block: made, move: null, minutes: made.minutes, days: 1 }, at: { staff: row.staffUuid, min: start, day } } : undefined);
    void placeScheduleBlock(block.id, { staffUuid: row.staffUuid, day, startMin: start })
      .then((r) => {
        settle(id);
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
        router.refresh();
        panel.reload();
      })
      .catch((e) => {
        settle(id);
        toast({ text: thrownWords(e, "That didn't go on. Try again.") });
      });
  };

  /** A placed block, back into Jobs, or off altogether. */
  const blockBack = (away: DayAway, remove: boolean) => {
    if (!away.blockId) return;
    setBlockOpen(null);
    void (remove ? removeScheduleBlock(away.blockId) : unplaceScheduleBlock(away.blockId))
      .then((r) => {
        toast({ text: r.ok ? (remove ? `${away.word} taken off` : `${away.word} back in Time blocks`) : r.error });
        router.refresh();
        panel.reload();
      })
      .catch((e) => toast({ text: thrownWords(e, "That didn't change. Try again.") }));
  };
  const openOff = data.canBlock
    ? (row: PersonRow, away: DayAway, day: string) => (away.blockId ? () => setBlockOpen({ away, who: row.name, day: longDay(day) }) : undefined)
    : () => undefined;

  /** Book a person, or a team's people, on the held job, and say so with Undo. */
  const book = (rows: PersonRow[], slots: Slot[], found?: PanelJob) => {
    const job = found ?? (held ? held.job : null);
    if (!job || rows.length === 0) return;
    /* picking up and dropping still show who's free; only the booking is off */
    if (!data.canBook) {
      toast({ text: "Booking from here is off for you." });
      return;
    }
    const names = rows.length === 1 ? rows[0].name : firstNames(rows.map((r) => r.name));
    setAsk(null);
    setWho(null);
    const id = putDown(
      found ? { held: { job: found, block: null, move: null, minutes: slots[0].minutes, days: slots.length }, at: { staff: rows[0].staffUuid, min: slots[0].start, day: slots[0].day } } : undefined,
    );
    void bookOnce(
      job.uuid,
      rows.map((r) => r.staffUuid),
      slots,
    ).then((r) => {
      settle(id);
      if (!r.ok) {
        toast({ text: r.error });
        return;
      }
      const when =
        slots.length === 1
          ? `${weekdayWord(slots[0].day)}, ${spanWord(slots[0].start, slots[0].start + slots[0].minutes)}`
          : listDays(slots.map((s) => s.day));
      toast({
        text: `${names} booked on ${jobName(job)}, ${when}`,
        undo: () => {
          void Promise.all(r.rowIds.map((rowId) => takeBackBooking({ jobUuid: job.uuid, rowId }))).then(() => {
            router.refresh();
            panel.reload();
          });
        },
      });
      router.refresh();
      panel.reload();
    });
  };

  /** A spot pressed on the calendar, kept where the pointer was. */
  const openSpot = (group: BoardGroup, place: { min: number; day: string }, e: MouseEvent<HTMLElement>) => {
    if (!data.canBook && !data.canBlock) return;
    const r = wrapRef.current?.getBoundingClientRect();
    if (!r) return;
    setAsk(null);
    setWho(null);
    setSpot({ group, place, x: e.clientX - r.left, y: e.clientY - r.top, width: r.width, height: r.height, step: "what" });
  };
  /** The spot's start: on the Day where it was pressed, as long as it is; in the Week the working day's. */
  const spotStart = (s: Spot, minutes: number) => (week ? WORK_START : Math.min(s.place.min, board.stripEnd - minutes));
  /** A job found from the spot, booked there; a team's asks who of them. */
  const spotJob = (s: Spot, job: PanelJob) => {
    setSpot(null);
    const h: Held = { job, block: null, move: null, minutes: 120, days: 1 };
    if (s.group.rows.length > 1) {
      setHeld(h);
      setWho({ group: s.group, place: s.place });
      return;
    }
    book(s.group.rows, [{ day: s.place.day, start: spotStart(s, h.minutes), minutes: week ? DAY_JOB_MINUTES : h.minutes }], job);
  };
  /** A time block made from the spot, put there; a team's asks who of them. */
  const spotBlock = (s: Spot, block: PileBlock) => {
    panel.reload();
    if (s.group.rows.length > 1) {
      setHeld({ job: null, block, move: null, minutes: block.minutes, days: 1 });
      setWho({ group: s.group, place: s.place });
      return;
    }
    placeOn(s.group.rows[0], s.place.day, spotStart(s, block.minutes), block);
  };
  const spotWho = (s: Spot) => {
    const name = s.group.rows.length > 1 ? `${s.group.rows.length} people` : shortName(s.group.rows[0].name);
    return week ? `${name}, ${weekdayWord(s.place.day)}` : `${name}, ${clockWord(s.place.min, true)}`;
  };

  /** What's held, onto these people at this place. */
  const dropRows = (rows: PersonRow[], place: { min: number; day: string }) => {
    if (!held || rows.length === 0 || held.move) return;
    setWho(null);
    if (held.block) {
      placeOn(rows[0], place.day, week ? WORK_START : Math.min(place.min, board.stripEnd - held.minutes));
      return;
    }
    if (!week) {
      const start = Math.min(place.min, board.stripEnd - held.minutes);
      book(rows, [{ day: place.day, start, minutes: held.minutes }]);
      return;
    }
    const days = workingDaysFrom(place.day, held.days);
    /* a team's days are the same, so its first person answers for it */
    const fit = daysFit(rows[0], days);
    if (fit.not.length === 0) {
      book(rows, days.map((day) => ({ day, start: WORK_START, minutes: DAY_JOB_MINUTES })));
      return;
    }
    setAsk({ rows, days, ...fit });
  };

  /** A drop (or a click) on a column or a row: a person's books them; a
      team's asks who of them it's for. */
  const dropOn = (group: BoardGroup, place: { min: number; day: string }) => {
    if (!held) return;
    landed.current = true;
    dropped.current = { staff: group.key, ...place };
    if (held.move) {
      /* one person's booking onto a team: which of them takes it */
      if (group.rows.length > 1 && held.move.acts.length === 1 && group.key !== held.move.from) {
        setAsk(null);
        setWho({ group, place });
        return;
      }
      moveTo(group.rows[0], group, place);
      return;
    }
    if (group.rows.length > 1) {
      setAsk(null);
      setWho({ group, place });
      return;
    }
    dropRows(group.rows, place);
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
  /* people whose board is the same share a column or a row */
  const cols = useMemo(() => sameDays(board.people), [board.people]);
  /* who the held card is over, and when: said on the card itself */
  let over: string | null = null;
  /* a team's booking over someone else's column lands nowhere: the card stays on the hand to say so */
  let stays = false;
  if (held && at) {
    const group = cols.find((g) => g.key === at.staff);
    const name = group ? (group.rows.length > 1 ? `${group.rows.length} people` : shortName(group.rows[0].name)) : null;
    if (group && held.move && !takesTeam(group, held.move)) {
      over = "Stays with its team";
      stays = true;
    } else if (group && week) {
      const days = held.block || held.move ? [at.day] : workingDaysFrom(at.day, held.days);
      over = `${name}, ${listDays(days)}`;
    } else if (group) {
      const start = Math.min(at.min, board.stripEnd - held.minutes);
      const fit = fitOf(dayWithout(group.rows[0].days[0], held.move), start, start + held.minutes);
      const when = `${clockWord(start)} to ${clockWord(start + held.minutes, true)}`;
      over = fit.kind === "away" ? `${name}, ${fit.word}` : fit.kind === "busy" ? `${name}, ${fitWord(fit, start, start + held.minutes).toLowerCase()}` : `${name}, ${when}`;
    }
  }
  /** A time block in the list, deleted, with Undo to make it again. */
  const deleteBlock = (b: PileBlock) => {
    if (held?.block?.id === b.id) setHeld(null);
    void removeScheduleBlock(b.id)
      .then((r) => {
        panel.reload();
        if (!r.ok) {
          toast({ text: r.error });
          return;
        }
        toast({
          text: `${b.what} deleted`,
          undo: () => {
            void makeScheduleBlock({ what: b.what, where: b.where ?? "", minutes: b.minutes })
              .then((u) => {
                if (!u.ok) toast({ text: u.error });
                panel.reload();
              })
              .catch((e) => toast({ text: thrownWords(e, "That didn't come back. Try again.") }));
          },
        });
      })
      .catch((e) => toast({ text: thrownWords(e, "That didn't change. Try again.") }));
  };
  const removeHeld = () => {
    if (held?.block) deleteBlock(held.block);
  };
  return (
    <div className="wrap sc" ref={wrapRef}>
      {/* ONE ROW (the calendar mock): the title, Today, Earlier and Later
          and the date they move; then, at the right, what's held or the
          door to Jobs, Open display, and the view */}
      <header className="sc-head">
        <h1 className="sc-h1">Schedule</h1>
        <Button kind="second" size={32} onClick={() => go(data.view, data.today)}>
          Today
        </Button>
        <div className="sc-pager">
          <IconButton glyph="earlier" label="Earlier" size={32} onClick={() => go(data.view, stepDay(data.view, data.day, -1))} />
          <IconButton glyph="later" label="Later" size={32} onClick={() => go(data.view, stepDay(data.view, data.day, 1))} />
          <b>{month ? `${monthOf(data.days[0])} ${data.days[0].slice(0, 4)}` : weeks ? weekLabel(data.days) : week ? weekLabel(board.days) : longDay(data.day)}</b>
        </div>
        {fact ? <span className="sc-fact">{fact}</span> : null}
        <span className="sc-headacts">
          {held?.block ? (
            <span className="sc-held">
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
            </span>
          ) : held?.move ? (
            <span className="sc-held">
              <span className="sc-heldn">
                <Dot hue={hueOf(held.move.blk)} />
                <Fade>{blockName(held.move.blk)}</Fade>
              </span>
              {week ? null : (
                <Chooser aria-label="How long" size={32} options={lengthsWith(held.minutes)} value={String(held.minutes)} onChange={(v) => setHeld({ ...held, minutes: Number(v) })} />
              )}
              <Button kind="quiet" size={32} onClick={() => setHeld(null)}>
                Put it down
              </Button>
            </span>
          ) : held?.job ? (
            <span className="sc-held">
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
            </span>
          ) : null}
          {weeks ? (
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
          ) : null}
          {/* NEW JOB ON THE SCHEDULE (Isaac, 4 December 2026, "Yes, build it"
              to the dispatch board): made here, it waits in To book */}
          {data.newJob && !display && !held ? (
            <Button kind="main" size={32} icon="plus" onClick={() => setMakingJob(true)}>
              New job
            </Button>
          ) : null}
          {display ? (
            <Button kind="second" size={32} icon="x" onClick={() => setDisplay(false)}>
              Close display
            </Button>
          ) : (
            <Button kind="second" size={32} icon="maximize" onClick={toDisplay}>
              Open display
            </Button>
          )}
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
        </span>
      </header>

      <div className="sc-body">
        <div className={`sc-board${held ? " sc-holding" : ""}${switching ? " sc-switching" : ""}`} aria-busy={switching || undefined}>
          {weeks ? (
            <WeeksGrid data={data} filter={monthFilter} picked={pickedDay} pick={(d) => setPickedDay((p) => (p === d ? null : d))} />
          ) : week ? (
            <WeekRows board={board} cols={cols} held={held} at={at} pending={pending} setAt={setAt} dropOn={dropOn} onSpot={openSpot} spot={spot} nameDoor={openDaysOff} shut={shut} offDoor={openOff} canMove={canMove} pickBooking={pickBooking} park={parkBooking} cancel={cancelBooking} parked={parked} resize={resizeBooking} />
          ) : (
            <DayCols board={board} cols={cols} held={held} at={at} pending={pending} setAt={setAt} dropOn={dropOn} onSpot={openSpot} spot={spot} nameDoor={openDaysOff} shut={shut} offDoor={openOff} canMove={canMove} pickBooking={pickBooking} park={parkBooking} cancel={cancelBooking} parked={parked} resize={resizeBooking} />
          )}
          {ask ? (
            <div className="sc-ask" role="alertdialog" aria-label="Some of those days">
              <p>
                <b>
                  {ask.rows.length === 1 ? `${ask.rows[0].name} is` : `${firstNames(ask.rows.map((r) => r.name))} are`} {ask.not.map((n) => `${n.why} on ${weekdayWord(n.day)}`).join(", ")}.
                </b>{" "}
                {ask.free.length > 0 ? `Book ${listDays(ask.free)}?` : "Book them anyway?"}
              </p>
              <div className="sc-askacts">
                <Button kind="second" size={32} onClick={() => setAsk(null)}>
                  Cancel
                </Button>
                {ask.free.length > 0 ? (
                  <Button kind="second" size={32} onClick={() => book(ask.rows, ask.days.map((day) => ({ day, start: WORK_START, minutes: DAY_JOB_MINUTES })))}>
                    All {ask.days.length} days
                  </Button>
                ) : null}
                <Button
                  kind="main"
                  size={32}
                  onClick={() =>
                    book(
                      ask.rows,
                      (ask.free.length > 0 ? ask.free : ask.days).map((day) => ({ day, start: WORK_START, minutes: DAY_JOB_MINUTES })),
                    )
                  }
                >
                  {ask.free.length > 0 ? (ask.free.length === 1 ? `Just ${weekdayWord(ask.free[0])}` : `${ask.free.length} days`) : "Book anyway"}
                </Button>
              </div>
            </div>
          ) : null}
          {/* A DROP ON A TEAM asks who of them it's for: one of them, or, for a
              job, all of them (a block out is one person's) */}
          {who && held ? (
            <div className="sc-ask" role="alertdialog" aria-label="Who it's for">
              <p>
                <b>{held.move ? `Who takes ${blockName(held.move.blk)}?` : held.job ? `Who goes on ${jobName(held.job)}?` : `Who is ${held.block?.what ?? "this"} for?`}</b>
              </p>
              <div className="sc-askacts">
                <Button kind="second" size={32} onClick={() => setWho(null)}>
                  Cancel
                </Button>
                {who.group.rows.map((r) => (
                  <Button key={r.staffUuid} kind="second" size={32} onClick={() => (held.move ? moveTo(r, who.group, who.place) : dropRows([r], who.place))}>
                    {shortName(r.name)}
                  </Button>
                ))}
                {held.job ? (
                  <Button kind="main" size={32} onClick={() => dropRows(who.group.rows, who.place)}>
                    All {who.group.rows.length}
                  </Button>
                ) : null}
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
        ) : !display ? (
          /* JOBS IS ALWAYS THERE, DOWN THE RIGHT (Isaac, 29 November 2026, on
             the calendar as it went live: "missing ability to drag from job
             bar like service m8", then "job list should be on right side
             vertical"): beside the board, never over it, so nothing has to
             open before a job is dragged and every column stays in reach.
             The wall's display leaves it off. */
          <JobsPanel
            /* what was let go leaves the list at once, as it's on the board */
            jobs={panel.jobs ? panel.jobs.filter((j) => !pending.some((p) => p.held.job?.uuid === j.uuid)) : null}
            blocks={panel.blocks.filter((x) => !pending.some((p) => p.held.block?.id === x.id))}
            canBook={data.canBook}
            canBlock={data.canBlock}
            held={held}
            pick={pick}
            pickBlock={pickBlock}
            newBlock={() => setBlockForm({ spot: null })}
            parked={parked && !pending.some((p) => p.held.move?.blk.key === parked.blk.key) ? parked : null}
            pickParked={pickParked}
            deleteBlock={deleteBlock}
            unpark={unpark}
          />
        ) : null}
      </div>
      {/* over the board, what's held is drawn where it would land; off it, it goes with the hand */}
      {spot ? (
        <SpotPop
          spot={spot}
          who={spotWho(spot)}
          jobs={panel.jobs}
          canBook={data.canBook}
          canBlock={data.canBlock}
          onClose={() => setSpot(null)}
          onJobs={() => setSpot({ ...spot, step: "job" })}
          onBlock={() => {
            setSpot(null);
            setBlockForm({ spot });
          }}
          onPick={(j) => spotJob(spot, j)}
        />
      ) : null}
      {held && (!at || stays) ? <HeldCard held={held} over={over} ref={setCard} /> : null}
      {makingJob ? <NewJobForm onClose={() => setMakingJob(false)} onMade={() => panel.reload()} /> : null}
      {daysOff ? <RegularDaysOffForm staffProfileId={daysOff.profile} name={daysOff.name} today={data.today} onClose={() => setDaysOff(null)} /> : null}
      {blockForm ? (
        <BlockForm
          at={blockForm.spot ? spotWho(blockForm.spot) : undefined}
          onClose={() => setBlockForm(null)}
          onMade={(b) => {
            const s = blockForm.spot;
            if (s) spotBlock(s, b);
            else panel.reload();
          }}
        />
      ) : null}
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

/* ── the Day's columns and the Week's rows ── */

/** Who a column or a row is: a person's name, a door to their regular days
    off where there is one; or, for people whose board is the same, the first
    of them and how many more, the people symbol opening the list of them
    (Isaac, 2 December 2026: "if there are groups, it will show Alex + 2ppl
    symbol", then "remove initial, just clicking the 5ppl symbol shows
    dropdown"); each name there opens their regular days off. */
function Who({ group, doorOf }: { group: BoardGroup; doorOf: (row: PersonRow) => (() => void) | undefined }) {
  const row = group.rows[0];
  const [open, setOpen] = useState(false);
  const plus = useRef<HTMLButtonElement>(null);
  if (group.rows.length > 1) {
    return (
      <span className="sc-cteam">
        <Fade className="sc-cname">{shortName(row.name)}</Fade>
        <button
          ref={plus}
          type="button"
          className="sc-cplus"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={`${group.rows.length} people: ${firstNames(group.rows.map((r) => r.name))}`}
          onClick={() => setOpen((o) => !o)}
        >
          <Icon name="users" size={16} />
          <b>+{group.rows.length - 1}</b>
        </button>
        <Menu
          open={open}
          anchor={plus}
          label="Who's on it"
          onClose={() => setOpen(false)}
          items={group.rows.map((r) => ({ key: r.staffUuid, label: r.name }))}
          onSelect={(key) => {
            setOpen(false);
            const r = group.rows.find((x) => x.staffUuid === key);
            if (r) doorOf(r)?.();
          }}
        />
      </span>
    );
  }
  const door = doorOf(row);
  return door ? (
    <button type="button" className="sc-cname sc-cnameb" onClick={door} aria-label={`${row.name}, regular days off`}>
      <Fade>{shortName(row.name)}</Fade>
    </button>
  ) : (
    <Fade className="sc-cname">{shortName(row.name)}</Fade>
  );
}

/** What was let go on the board, there as the booking it makes while ServiceM8 is told. */
type Pending = { id: number; held: Held; at: { staff: string; min: number; day: string } };

type RowsProps = {
  board: ReturnType<typeof boardOf>;
  /** the board's people, grouped where their days are the same */
  cols: BoardGroup[];
  held: Held | null;
  at: { staff: string; min: number; day: string } | null;
  /** what was let go and is being sent: drawn where it was put */
  pending: Pending[];
  setAt: (a: { staff: string; min: number; day: string } | null) => void;
  dropOn: (group: BoardGroup, place: { min: number; day: string }) => void;
  /** a press on an empty spot, with nothing held: what goes there? */
  onSpot: (group: BoardGroup, place: { min: number; day: string }, e: MouseEvent<HTMLElement>) => void;
  /** the spot asked about, drawn as the place it would fill */
  spot: Spot | null;
  nameDoor: (row: PersonRow) => (() => void) | undefined;
  /** the days the business is shut, by name */
  shut: ReadonlyMap<string, string>;
  /** a block out on a row opens what it offers, where the viewer may change it */
  offDoor: (row: PersonRow, away: DayAway, day: string) => (() => void) | undefined;
  /** whether a booking may be picked up and moved: not one that's done, under way or closed */
  canMove: (blk: DayBlock) => boolean;
  pickBooking: (group: BoardGroup, blk: DayBlock, day: string) => void;
  /** Move on a booking's card: parked at the top of the list */
  park: (group: BoardGroup, blk: DayBlock, day: string) => void;
  /** Cancel booking on a booking's card: off at once, with Undo */
  cancel: (group: BoardGroup, blk: DayBlock, day: string) => void;
  /** the booking parked under Moving, faint where it is */
  parked: Moving | null;
  /** a booking's bottom edge let go at a new end */
  resize: (group: BoardGroup, blk: DayBlock, day: string, end: number) => void;
};

/** A person's day without the booking that's in the hand: where it came from is free to it. */
const dayWithout = <D extends { blocks: DayBlock[]; away: DayAway[] }>(d: D, move: Moving | null | undefined): D =>
  move && d.blocks.some((b) => b.key === move.blk.key) ? { ...d, blocks: d.blocks.filter((b) => b.key !== move.blk.key) } : d;

/** The lengths a booking is offered, and the one it has, where that's its own. */
const lengthsWith = (minutes: number) => (LENGTHS.some((l) => l.value === String(minutes)) ? LENGTHS : [...LENGTHS, { value: String(minutes), label: lengthWord(minutes) }].sort((a, b) => Number(a.value) - Number(b.value)));

/** The shortest a booking's edge can be pulled to. */
const SHORTEST = 30;

/** A Day row's name column, and the narrowest an hour is drawn; past that the board scrolls sideways. */
const NAME_W = 132;
const HOUR_MIN = 64;
/** A lane's height on a Day row: a card, and the gap under it. */
const LANE = 56;
const LANE_GAP = 4;
const laneTop = (lane: number) => LANE_GAP + lane * (LANE + LANE_GAP);
/** The hours a booking needs on the Day to say its job's type beside the client. */
const KIND_FROM = 120;

/* THE DAY IS A DISPATCH BOARD (Isaac, 4 December 2026, on the mock of the
   Day as rows beside the calendar: "Yes, build it", after "Is it better to
   have a dispatch page style?" and "All in one"): a row per person, the
   hours across from 7 am, each booking drawn to scale along its row, so the
   whole team fits on a laptop's screen without scrolling sideways, as
   ServiceM8's dispatch board does. People booked on the same jobs for the
   same hours share one row, headed by a person and how many. Someone with
   two things at once gets a row twice as tall, a lane each; someone with
   nothing on, a row that says Free. The card says the job's number, the
   client and, from two hours, its type: where it sits says when. A late
   booking makes the day longer, not the hours narrower: the board scrolls. */
function DayCols({ board, cols, held, at, pending, setAt, dropOn, onSpot, spot, nameDoor, shut, offDoor, canMove, pickBooking, park, cancel, parked, resize }: RowsProps) {
  const { stripStart: a, stripEnd: b } = board;
  const day = board.days[0];
  const gone = movedOff(pending);
  const weekend = isWeekend(day);
  const hours: number[] = [];
  for (let h = a; h < b; h += 60) hours.push(h);
  const span = b - a;
  const pct = (m: number) => `${((Math.min(Math.max(m, a), b) - a) / span) * 100}%`;
  const wide = (from: number, till: number) => `${((Math.min(till, b) - Math.max(from, a)) / span) * 100}%`;
  const start = held ? Math.min(at?.min ?? WORK_START, b - held.minutes) : 0;
  const end = held ? start + held.minutes : 0;
  const [open, setOpen] = useState<string | null>(null);
  /* the press that shuts a booking's card isn't a press on the spot under it */
  const shutting = useRef(false);
  useEffect(() => {
    if (!open) return;
    const press = (e: Event) => {
      if ((e.target as Element | null)?.closest?.(".sc-pop, .sc-bkopen")) return;
      shutting.current = true;
      setOpen(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
    };
    document.addEventListener("mousedown", press);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", press);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const minuteAt = (e: DragEvent<HTMLElement> | MouseEvent<HTMLElement>, track: HTMLElement) => {
    const r = track.getBoundingClientRect();
    const x = Math.min(Math.max(e.clientX - r.left, 0), r.width);
    return Math.max(a, snap(a + (r.width > 0 ? x / r.width : 0) * span));
  };

  /* A BOOKING'S RIGHT EDGE IS PULLED to make it longer or shorter, a quarter
     of an hour at a time, the card growing under the hand and saying its
     hours; let go, it's sent as a move is. The press that ends a pull isn't
     a press on the card. */
  const [size, setSize] = useState<{ key: string; end: number } | null>(null);
  const pulled = useRef(false);
  const startSize = (e: MouseEvent<HTMLElement>, group: BoardGroup, blk: DayBlock) => {
    e.preventDefault();
    e.stopPropagation();
    const track = e.currentTarget.closest<HTMLElement>(".sc-col");
    if (!track) return;
    const endAt = (x: number) => {
      const r = track.getBoundingClientRect();
      const m = snap(a + (r.width > 0 ? (x - r.left) / r.width : 0) * span);
      return Math.min(Math.max(m, blk.startMin + SHORTEST), b);
    };
    let end = blk.endMin;
    setSize({ key: blk.key, end });
    setOpen(null);
    const move = (ev: globalThis.MouseEvent) => {
      end = endAt(ev.clientX);
      setSize({ key: blk.key, end });
    };
    const up = () => {
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
      setSize(null);
      pulled.current = true;
      window.setTimeout(() => {
        pulled.current = false;
      }, 0);
      if (end !== blk.endMin) resize(group, blk, day, end);
    };
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", up);
  };

  const closed = shut.get(day);
  const laid = cols.map((group) => {
    const d = group.rows[0].days[0];
    /* time off takes a lane as a booking does, so nothing is drawn over
       anything; only bookings over bookings are two at once */
    const stack = stackDay([...d.blocks, ...d.away]);
    return { group, d, stack, clash: stackDay(d.blocks).clash, lanes: Math.max(1, stack.lines) };
  });
  return (
    <div className={`sc-cal sc-dayrows${closed ? " sc-shutday" : ""}`}>
      {closed ? <p className="sc-shutname">{closed}</p> : null}
      <div className="sc-calin" style={{ minWidth: NAME_W + (span / 60) * HOUR_MIN }}>
        <div className="sc-rhead" aria-hidden="true">
          <div className="sc-rgut" />
          <div className="sc-rhours">
            {hours.map((h) => (
              <span key={h} style={{ left: pct(h) }}>
                {clockWord(h, true)}
              </span>
            ))}
          </div>
        </div>
        <div className="sc-rbody" onMouseLeave={() => setAt(null)} onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setAt(null)}>
          {laid.map(({ group, d, stack, clash, lanes }, i) => {
            const row = group.rows[0];
            const line = weekend ? (d.away.find((x) => x.whole)?.word ?? "") : dayLine(d);
            const hot = !!held && at?.staff === group.key;
            /* a team's booking moves in time only: no other row takes it */
            const notHere = !!held?.move && !takesTeam(group, held.move);
            /* AS SERVICEM8 DRAWS IT (Isaac, 1 December 2026: "yes make ours
               like sm8"): only the row under the hand changes, and what it
               draws is the booking itself, at the time it would land and as
               long as it is, ticked where it's free. */
            const fit: Fit | null = held && hot && !notHere ? fitOf(dayWithout(d, held.move), start, end) : null;
            const place = (x: { key: string; startMin: number; endMin: number }): CSSProperties => {
              const lane = stack.line.get(x.key) ?? 0;
              const till = size?.key === x.key ? size.end : x.endMin;
              return { top: laneTop(lane), height: LANE, left: `calc(${pct(x.startMin)} + 2px)`, width: `calc(${wide(x.startMin, till)} - 4px)` };
            };
            const whole = (from: number, minutes: number): CSSProperties => ({ top: LANE_GAP, bottom: LANE_GAP, left: `calc(${pct(from)} + 2px)`, width: `calc(${wide(from, from + minutes)} - 4px)` });
            const opened = d.blocks.find((blk) => blk.key === open);
            const below = i < laid.length / 2 || i === 0;
            return (
              <div key={group.key} className="sc-rrow" style={{ height: laneTop(lanes) }}>
                <div className="sc-chdin sc-rwho">
                  <Who group={group} doorOf={nameDoor} />
                  {/* state is a word in its colour (rule 17): two at once needs a look, free time is good */}
                  <span className="sc-cline">
                    {clash.size > 0 ? <StateWord tone="look">Two at once</StateWord> : line.startsWith("Free") ? <StateWord tone="good">{line}</StateWord> : line ? <em>{line}</em> : null}
                  </span>
                </div>
                <div
                  className={`sc-col${notHere ? " sc-dim" : ""}${hot ? " sc-hot" : ""}`}
                  /* entering says it's a place to drop, as being over it does: a
                     hand that crosses straight in and lets go still lands */
                  onDragEnter={(e) => {
                    if (!held) return;
                    e.preventDefault();
                    setAt({ staff: group.key, min: minuteAt(e, e.currentTarget), day });
                  }}
                  onDragOver={(e) => {
                    if (!held) return;
                    e.preventDefault();
                    setAt({ staff: group.key, min: minuteAt(e, e.currentTarget), day });
                  }}
                  onDrop={(e) => {
                    if (!held) return;
                    e.preventDefault();
                    dropOn(group, { min: minuteAt(e, e.currentTarget), day });
                  }}
                  onMouseMove={(e) => {
                    if (held) setAt({ staff: group.key, min: minuteAt(e, e.currentTarget), day });
                  }}
                  onClick={(e) => {
                    if (held) {
                      dropOn(group, { min: minuteAt(e, e.currentTarget), day });
                      return;
                    }
                    if (shutting.current) {
                      shutting.current = false;
                      return;
                    }
                    /* an empty spot, not a card on it */
                    if ((e.target as Element).closest(".sc-bk, .sc-card, .sc-pop")) return;
                    onSpot(group, { min: minuteAt(e, e.currentTarget), day }, e);
                  }}
                >
                  {hours.map((h) => (
                    <i key={h} className="sc-vl" style={{ left: pct(h) }} />
                  ))}
                  {d.away.map((x) => (
                    <OffCard key={x.key} away={x} who={row.name} when={offWhen(x)} className="sc-bk sc-bkoff" onOpen={offDoor(row, x, day)} style={place(x)} />
                  ))}
                  {d.blocks.map((blk) => {
                    if (gone.has(blk.key)) return null;
                    const mine = canMove(blk);
                    return (
                      <DayBooking
                        key={blk.key}
                        blk={blk}
                        across
                        clash={clash.has(blk.key)}
                        open={open === blk.key}
                        onOpen={() => {
                          if (!pulled.current) setOpen((o) => (o === blk.key ? null : blk.key));
                        }}
                        style={place(blk)}
                        onPick={mine ? () => pickBooking(group, blk, day) : undefined}
                        moving={held?.move?.blk.key === blk.key || parked?.blk.key === blk.key}
                        sizedTo={size?.key === blk.key ? size.end : undefined}
                        onSize={mine && !held ? (e) => startSize(e, group, blk) : undefined}
                      />
                    );
                  })}
                  {spot && !held && spot.group.key === group.key && spot.place.day === day ? (
                    <div className="sc-bk sc-land sc-card--off" aria-hidden="true" style={whole(Math.min(spot.place.min, b - 120), 120)}>
                      <span className="sc-band">
                        <b />
                        <span className="sc-bkt">{clockWord(Math.min(spot.place.min, b - 120), true)}</span>
                      </span>
                      <span className="sc-bkb">
                        <span className="sc-bkc">New booking</span>
                      </span>
                    </div>
                  ) : null}
                  {pending
                    .filter((p) => p.at.staff === group.key && p.at.day === day)
                    .map((p) => {
                      const from = Math.min(p.at.min, b - p.held.minutes);
                      return <Landing key={p.id} held={p.held} from={from} free={false} placed style={whole(from, p.held.minutes)} />;
                    })}
                  {held && fit ? <Landing held={held} from={start} free={fit.kind === "free"} style={whole(start, end - start)} /> : null}
                  {opened && !held ? (
                    <BookingPop
                      blk={opened}
                      who={firstNames([...new Set([...group.rows.map((r) => r.name), ...opened.with])])}
                      side={below ? "below" : "above"}
                      left={(Math.max(opened.startMin, a) - a) / span > 0.6 ? undefined : pct(opened.startMin)}
                      onClose={() => setOpen(null)}
                      onMove={
                        canMove(opened)
                          ? () => {
                              setOpen(null);
                              park(group, opened, day);
                            }
                          : undefined
                      }
                      onCancel={
                        canMove(opened)
                          ? () => {
                              setOpen(null);
                              cancel(group, opened, day);
                            }
                          : undefined
                      }
                    />
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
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

/* THE WEEK (the mock's "The week"): a row per person, a column per day.
   Each booking is one line (WeekLine), a job over days one bar; people
   whose whole week is the same share a row, headed as a team is on the
   Day; a day with nothing on says Free, and each day's head counts who's
   free. */
function WeekRows({ board, cols, held, at, pending, setAt, dropOn, onSpot, nameDoor, shut, offDoor, canMove, pickBooking, parked }: RowsProps) {
  const days = board.days;
  const col = at && held ? days.indexOf(at.day) : -1;
  const span = held && col >= 0 ? workingDaysFrom(days[col], held.days) : [];
  const shown = span.filter((d) => days.includes(d));
  return (
    <div className="sc-week">
      <div className="sc-wh">
        <div />
        {days.map((d, i) => {
          const free = freeOn(board.people, i);
          return (
            <div key={d} className="sc-wd">
              <b>{dayHead(d)}</b>
              {shut.get(d) ? <em className="sc-shutname">{shut.get(d)}</em> : free > 0 ? <StateWord tone="good">{free} free</StateWord> : <em>None free</em>}
            </div>
          );
        })}
      </div>
      <div className="sc-rows" onMouseLeave={() => setAt(null)} onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setAt(null)}>
        {cols.map((group) => {
          const row = group.rows[0];
          const move = held?.move ?? null;
          const gone = movedOff(pending);
          /* a team's booking moves in time only: no other row takes it */
          const notHere = !!move && !takesTeam(group, move);
          /* a booking that's moving keeps its hours: the day it's over is judged on those */
          const moveFit = () => {
            const d = row.days.find((x) => x.day === span[0]);
            const f = d ? fitOf(dayWithout(d, move), move!.blk.startMin, move!.blk.endMin) : ({ kind: "free" } as Fit);
            return f.kind === "free" || f.kind === "part" ? { free: [span[0]], not: [] } : { free: [], not: [{ day: span[0], why: "" }] };
          };
          const hot = !!held && at?.staff === group.key;
          /* only the row under the hand draws where it would land (as on the Day) */
          const fit = !held || !hot || !span.length || notHere ? null : move ? moveFit() : daysFit(row, span);
          const dim = notHere;
          /* the jobs that are two at once, day by day */
          const clash = row.days.map((d) => {
            const keys = stackDay(d.blocks).clash;
            return new Set(d.blocks.filter((blk) => keys.has(blk.key)).map((blk) => blk.jobUuid));
          });
          return (
            <div key={group.key} className={`sc-wrow${dim ? " sc-dim" : ""}${hot ? " sc-hot" : ""}`}>
              <div className="sc-wwho">
                <Who group={group} doorOf={nameDoor} />
              </div>
              <div className="sc-cells">
                {days.map((d, i) => (
                  <div
                    key={d}
                    className={`sc-cell${shut.has(d) ? " sc-cellshut" : ""}`}
                    /* under the bars, not among them: a cell is the day's ground, and where a job is dropped */
                    style={{ left: `${(i / days.length) * 100}%`, width: `${100 / days.length}%` }}
                    onDragEnter={(e) => {
                      if (!held) return;
                      e.preventDefault();
                      setAt({ staff: group.key, min: WORK_START, day: d });
                    }}
                    onDragOver={(e) => {
                      if (!held) return;
                      e.preventDefault();
                      setAt({ staff: group.key, min: WORK_START, day: d });
                    }}
                    onDrop={(e) => {
                      if (!held) return;
                      e.preventDefault();
                      dropOn(group, { min: WORK_START, day: d });
                    }}
                    onMouseEnter={() => held && setAt({ staff: group.key, min: WORK_START, day: d })}
                    onClick={(e) => (held ? dropOn(group, { min: WORK_START, day: d }) : onSpot(group, { min: WORK_START, day: d }, e))}
                  >
                    {row.days[i].blocks.length === 0 && row.days[i].away.length === 0 && !shut.has(d) ? <StateWord tone="good">Free</StateWord> : null}
                  </div>
                ))}
                {weekBars(row).filter((w) => !gone.has(w.blk.key)).map((w) => (
                  <WeekLine
                    key={w.key}
                    blk={w.blk}
                    days={w.last - w.first + 1}
                    clash={clash.slice(w.first, w.last + 1).some((c) => c.has(w.blk.jobUuid))}
                    style={{ gridColumn: `${w.first + 1} / ${w.last + 2}` }}
                    /* one day's booking moves; a job over days is each day's own booking, moved on the Day */
                    onPick={w.first === w.last && canMove(w.blk) ? () => pickBooking(group, w.blk, days[w.first]) : undefined}
                    moving={held?.move?.blk.key === w.blk.key || parked?.blk.key === w.blk.key}
                  />
                ))}
                {row.days.map((d, i) =>
                  d.away.map((x) => (
                    <OffCard key={x.key} away={x} who={row.name} when={offWhen(x)} className="sc-wbar sc-wloff" onOpen={offDoor(row, x, d.day)} style={{ gridColumn: `${i + 1}` }} />
                  )),
                )}
                {pending
                    .filter((p) => p.at.staff === group.key)
                    .map((p) => {
                      const on = (p.held.job ? workingDaysFrom(p.at.day, p.held.days) : [p.at.day]).filter((x) => days.includes(x));
                      return on.length > 0 ? (
                        <Landing
                          key={p.id}
                          held={p.held}
                          from={p.held.move ? p.held.move.blk.startMin : WORK_START}
                          free={false}
                          placed
                          week
                          style={{ gridColumn: `${days.indexOf(on[0]) + 1} / ${days.indexOf(on[on.length - 1]) + 2}` }}
                        />
                      ) : null;
                    })}
                {held && fit && shown.length > 0 ? (
                  <Landing
                    held={held}
                    from={move ? move.blk.startMin : WORK_START}
                    free={fit.not.length === 0}
                    week
                    style={{ gridColumn: `${days.indexOf(shown[0]) + 1} / ${days.indexOf(shown[shown.length - 1]) + 2}` }}
                  />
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

/* ── Jobs, down the right of the board ── */

type Tab = "book" | "recent" | "all";
const SHOWN = 40;

/* A JOB TO BOOK, drawn as the board draws a booking (Isaac, 25 October
   2026: the cards to drag "don't match the job cards on the schedule. They
   should"): the number in a band of the job's colour across the top, then
   the client in bold, the kind and the suburb, and what the job is. The
   same face is the card that goes with the hand. */
function JobFace({ job, state = false }: { job: PanelJob; state?: boolean }) {
  return (
    <>
      <span className="sc-band">
        <b>{job.number ?? ""}</b>
      </span>
      <span className="sc-bkb">
        <Fade className="sc-bkc">{job.client}</Fade>
        <Fade className="sc-bks">{[job.kind, job.site].filter(Boolean).join(", ")}</Fade>
        {state && job.state ? (
          <StateWord tone={job.tone} className="sc-bkst">
            {job.state}
          </StateWord>
        ) : null}
        {job.about ? <Fade className="sc-bka">{job.about}</Fade> : null}
      </span>
    </>
  );
}

/** What goes in a spot pressed on the calendar: a job or a time block; a
    job is found here, the jobs waiting for a day first, and booked there. */
function SpotPop({
  spot,
  who,
  jobs,
  canBook,
  canBlock,
  onClose,
  onJobs,
  onBlock,
  onPick,
}: {
  spot: Spot;
  who: string;
  jobs: PanelJob[] | null;
  canBook: boolean;
  canBlock: boolean;
  onClose: () => void;
  onJobs: () => void;
  onBlock: () => void;
  onPick: (job: PanelJob) => void;
}) {
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const press = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", press);
    return () => document.removeEventListener("mousedown", press);
  }, [onClose]);
  /* beside the spot, and kept on the board however low the press: it rises to fit */
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) el.style.top = `${Math.max(0, Math.min(spot.y - 24, spot.height - el.offsetHeight - 16))}px`;
  });
  /* Job goes straight to finding one */
  useEffect(() => {
    if (spot.step === "job") ref.current?.querySelector("input")?.focus();
  }, [spot.step]);
  const words = q.trim().toLowerCase();
  const found = (jobs ?? []).filter((j) => (words ? j.words.includes(words) : j.toBook)).slice(0, 12);
  /* beside the pointer, to its left where the board ends */
  const left = spot.x + 16 + 320 > spot.width ? Math.max(0, spot.x - 16 - 320) : spot.x + 16;
  return (
    <div className="sc-pop sc-spot" role="dialog" aria-label={`What goes here, ${who}`} style={{ left }} ref={ref}>
      <div className="sc-pophead">
        <span className="sc-popname">
          <b>{who}</b>
          <span>{longDay(spot.place.day)}</span>
        </span>
        <IconButton glyph="close" label="Close" size={32} onClick={onClose} />
      </div>
      {spot.step === "what" ? (
        <>
          <p className="sc-popline">What goes here?</p>
          <div className="sc-popacts">
            {canBook ? (
              <Button kind="main" size={32} onClick={onJobs}>
                Job
              </Button>
            ) : null}
            {canBlock ? (
              <Button kind="second" size={32} onClick={onBlock}>
                Time block
              </Button>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <SearchField label="Find a job, client or site" value={q} onChange={setQ} />
          {jobs === null ? (
            <Loading what="Reading the jobs" />
          ) : found.length === 0 ? (
            <p className="sc-off">{words ? "No job matches that." : "Nothing to book."}</p>
          ) : (
            <ul className="sc-jobs sc-spotjobs" aria-label="Jobs">
              {found.map((j) => (
                <li key={j.uuid}>
                  <button type="button" className={`sc-job sc-jobc sc-card--${j.hue}`} aria-label={jobName(j)} onClick={() => onPick(j)}>
                    <JobFace job={j} state={!j.toBook} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/** Where what's held would land, drawn as the booking it would make: its
    number in its colour, the time, the client, ticked where it's free. */
/** The bookings on their way to another place: drawn there, not here. */
const movedOff = (pending: readonly Pending[]) => new Set(pending.flatMap((p) => (p.held.move ? [p.held.move.blk.key] : [])));

/** Where a held card would land, dashed; or, placed, what was let go, drawn as the booking while it's sent. */
function Landing({ held, from, free, placed = false, week = false, style }: { held: Held; from: number; free: boolean; placed?: boolean; week?: boolean; style: CSSProperties }) {
  const hue = held.job ? held.job.hue : held.move ? hueOf(held.move.blk) : "off";
  const number = held.job ? held.job.number : held.move ? held.move.blk.number : null;
  const client = held.job ? held.job.client : held.move ? (held.move.blk.client ?? "A job") : (held.block?.what ?? "");
  const tick = free ? (
    <span className="sc-tick">
      <Icon name="check" size={12} />
    </span>
  ) : null;
  if (week)
    return (
      <div className={`sc-wbar sc-wl ${placed ? "sc-placed" : "sc-land"} sc-card--${hue}`} style={style} aria-hidden="true">
        {number ? <span className="sc-wln">{number}</span> : null}
        <span className="sc-wlb">
          <span className="sc-wlt">{clockWord(from, true)}</span>
          <Fade className="sc-wlc">{client}</Fade>
        </span>
        {tick}
      </div>
    );
  return (
    <div className={`sc-bk ${placed ? "sc-placed" : "sc-land"} sc-card--${hue}`} style={style} aria-hidden="true">
      <span className="sc-band">
        {number ? <b>{number}</b> : held.block ? <Icon name="clock" size={12} /> : <b />}
        <span className="sc-bkt">{clockWord(from, true)}</span>
      </span>
      <span className="sc-bkb">
        <Fade className="sc-bkc">{client}</Fade>
      </span>
      {tick}
    </div>
  );
}

function HeldCard({ held, over, ref }: { held: Held; over: string | null; ref: (el: HTMLDivElement | null) => void }) {
  return (
    <div className={`sc-heldcard sc-card--${held.job ? held.job.hue : held.move ? hueOf(held.move.blk) : "off"}`} ref={ref} aria-hidden="true">
      {held.job ? (
        <JobFace job={held.job} />
      ) : held.move ? (
        <>
          <span className="sc-band">
            <b>{held.move.blk.number ?? ""}</b>
          </span>
          <span className="sc-bkb">
            <Fade className="sc-bkc">{held.move.blk.client ?? "A job"}</Fade>
            <Fade className="sc-bks">{[held.move.blk.kind, held.move.blk.suburb].filter(Boolean).join(", ")}</Fade>
          </span>
        </>
      ) : held.block ? (
        <>
          <span className="sc-band">
            <Icon name="clock" size={12} />
          </span>
          <span className="sc-bkb">
            <span className="sc-bkc">{held.block.what}</span>
            <span className="sc-bks">{lengthWord(held.block.minutes)}</span>
          </span>
        </>
      ) : null}
      {over ? <span className="sc-heldto">{over}</span> : null}
    </div>
  );
}

function JobsPanel({
  jobs,
  blocks,
  canBook,
  canBlock,
  held,
  pick,
  pickBlock,
  newBlock,
  parked,
  pickParked,
  unpark,
  deleteBlock,
}: {
  /** null until the first read lands */
  jobs: PanelJob[] | null;
  /** the blocks out waiting to go on someone's day */
  blocks: PileBlock[];
  canBook: boolean;
  canBlock: boolean;
  held: Held | null;
  pick: (j: PanelJob) => void;
  pickBlock: (b: PileBlock) => void;
  newBlock: () => void;
  /** the booking parked by Move, waiting to be put down */
  parked: Moving | null;
  pickParked: () => void;
  unpark: () => void;
  /** Delete on a time block's card */
  deleteBlock: (b: PileBlock) => void;
}) {
  const host = useContext(WindowsContext);
  const [tab, setTab] = useState<Tab>("book");
  const [q, setQ] = useState("");

  const all = useMemo(() => jobs ?? [], [jobs]);
  const waiting = jobs ? jobs.filter((j) => j.toBook).length : null;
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
  /* the time blocks waiting for a day, on All and To book, found by their words too */
  const piled = !canBlock || tab === "recent" ? [] : q.trim() ? blocks.filter((b) => wordsMatch(`${b.what} ${b.where ?? ""}`.toLowerCase(), q.trim())) : blocks;

  return (
    <aside className="sc-jobsp" aria-label="Time blocks and jobs">
      {parked ? (
        <section className="sc-psect" aria-label="Moving">
          <div className="sc-psh">
            <h3>Moving</h3>
            <Button kind="second" size={32} onClick={unpark}>
              Put it back
            </Button>
          </div>
          <ul className="sc-jobs sc-offs">
            <li>
              <button
                type="button"
                className={`sc-job sc-jobc sc-card--${hueOf(parked.blk)}${held?.move?.blk.key === parked.blk.key ? " sc-picked" : ""}`}
                draggable
                aria-pressed={held?.move?.blk.key === parked.blk.key}
                aria-label={`Moving, ${blockName(parked.blk)}`}
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/plain", parked.blk.key);
                  e.dataTransfer.effectAllowed = "move";
                  carryNoGhost(e);
                  /* picked up a beat later: the drag has begun before the list changes */
                  if (held?.move?.blk.key !== parked.blk.key) window.setTimeout(pickParked, 0);
                }}
                onClick={pickParked}
              >
                <span className="sc-band">
                  <b>{parked.blk.number ?? ""}</b>
                </span>
                <span className="sc-bkb">
                  <Fade className="sc-bkc">{parked.blk.client ?? "A job"}</Fade>
                  <Fade className="sc-bks">{[parked.blk.kind, parked.blk.suburb].filter(Boolean).join(", ")}</Fade>
                  <Fade className="sc-bka">{`${parked.who ? `${parked.who}, ` : ""}${longDay(parked.day)}, ${clockWord(parked.blk.startMin)} to ${clockWord(parked.blk.endMin, true)}`}</Fade>
                </span>
              </button>
            </li>
          </ul>
        </section>
      ) : null}
      {/* ONE LIST (Isaac, 4 December 2026, "Yes, build it" to the Day as a
          dispatch board): a time block waiting for a day sits at the top of
          the jobs waiting for one, and is made from the head, where Time
          blocks had its own section and its own Add */}
      <div className="sc-psh">
        <h3>Jobs</h3>
        {canBlock ? (
          <Button kind="second" size={32} icon="plus" onClick={newBlock}>
            Time block
          </Button>
        ) : null}
      </div>
      <div className="sc-panelhead">
        <Tray
          ariaLabel="Which jobs"
          options={[
            /* All, then Recent, then To book (Isaac, 2 December 2026: "it should say all first, the recent then to book"); how many are waiting for a day, said on their own tab */
            { value: "all", label: "All" },
            { value: "recent", label: "Recent" },
            { value: "book", label: waiting === null ? "To book" : `To book ${waiting}` },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>
      <div className="sc-pbody">
        <div className="sc-pbar">
          <SearchField label="Find a job, client or site" value={q} onChange={setQ} />
        </div>
        {!canBook ? <p className="sc-off">Booking from here is off for you.</p> : null}
        {jobs === null ? (
          <Loading what="Reading the jobs" />
        ) : list.length === 0 && piled.length === 0 ? (
          <p className="sc-off">{tab === "recent" ? "No jobs opened lately." : q ? "No job matches that." : "Nothing to book."}</p>
        ) : (
          <ul className="sc-jobs" aria-label="Jobs">
            {piled.map((b) => (
              <li key={b.id}>
                <PileCard block={b} picked={held?.block?.id === b.id} onPick={() => pickBlock(b)} onDelete={() => deleteBlock(b)} />
              </li>
            ))}
            {list.map((j) => (
              <li key={j.uuid}>
                <button
                  type="button"
                  className={`sc-job sc-jobc sc-card--${j.hue}${held?.job?.uuid === j.uuid ? " sc-picked" : ""}`}
                  draggable
                  aria-pressed={held?.job?.uuid === j.uuid}
                  aria-label={jobName(j)}
                  onDragStart={(e) => {
                    e.dataTransfer.setData("text/plain", j.uuid);
                    e.dataTransfer.effectAllowed = "copy";
                    carryNoGhost(e);
                    /* picked up a beat later: the drag has begun before the list steps away */
                    if (held?.job?.uuid !== j.uuid) window.setTimeout(() => pick(j), 0);
                  }}
                  onClick={() => pick(j)}
                >
                  {/* every job on To book is waiting for a day: the tab says it once */}
                  <JobFace job={j} state={tab !== "book"} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
