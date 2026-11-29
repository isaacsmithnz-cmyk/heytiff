"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition, type CSSProperties, type DragEvent, type MouseEvent } from "react";
import { Button, IconButton, buttonClass } from "@/components/parts/button";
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
import { BlockDialog, BlockForm, OffCard, PileCard, carryNoGhost, offWhen } from "@/components/schedule/block-parts";
import { placeScheduleBlock, removeScheduleBlock, unplaceScheduleBlock } from "@/app/actions/schedule-blocks";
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
   column per day. Jobs opens over the board from To book. You pick up a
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
   band and the client; an hour adds the start time under the band; an hour
   and a half the suburb; more than that where it's up to, and from two
   hours a client's name may take a second line. */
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
   top", then "move time ynder the coloured head"): the job's number in a
   band of its colour across the top, and under it the start time, the
   client in bold, the suburb and where it's up to, as far as its hours give
   it room (bookingRoom). A done booking's band goes grey and carries the
   tick; one that clashes with another of the person's wears an orange
   edge. Pressed, it opens what it doesn't say (BookingPop). */
export function DayBooking({
  blk,
  clash = false,
  open = false,
  onOpen,
  style,
}: {
  blk: DayBlock;
  clash?: boolean;
  open?: boolean;
  onOpen: () => void;
  style: CSSProperties;
}) {
  const done = blk.state === "done";
  const state = blk.state && !done ? STATE_WORD[blk.state] : null;
  const room = bookingRoom(blk.endMin - blk.startMin);
  const rank = ROOMS.indexOf(room);
  return (
    <button
      type="button"
      className={`sc-bk sc-bk--${room} sc-card--${hueOf(blk)}${done ? " sc-bkdone" : ""}${clash ? " sc-clash" : ""}${open ? " sc-bkopen" : ""}`}
      style={style}
      aria-label={`${blockName(blk)}, ${hoursWords(blk)}${done ? ", done" : state ? `, ${state.word.toLowerCase()}` : ""}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
    >
      <span className="sc-band">
        <b>{blk.number ?? ""}</b>
        {done && room !== "line" ? <DoneTick /> : null}
      </span>
      <span className="sc-bkb">
        {rank >= 2 ? <span className="sc-bkt">{clockWord(blk.startMin, true)}</span> : null}
        <Fade lines={room === "tall" ? 2 : 1} className="sc-bkc">
          {blk.client ?? "A job"}
        </Fade>
        {rank >= 3 && blk.suburb ? <Fade className="sc-bks">{blk.suburb}</Fade> : null}
        {rank >= 4 && state ? (
          <StateWord tone={state.tone} className="sc-bkst">
            {state.word}
          </StateWord>
        ) : null}
        {done && room === "line" ? <DoneTick /> : null}
      </span>
    </button>
  );
}

/* WHAT A BOOKING DOESN'T SAY, beside it when it's pressed (the mock's "A
   booking clicked"): the job's number in its colour and the client, the
   kind and the suburb; the hours and where it's up to; who's on it; the
   street; what the job is; and the way into the job. */
function BookingPop({ blk, who, side, top, onClose }: { blk: DayBlock; who: string; side: "left" | "right"; top: number; onClose: () => void }) {
  const state = blk.state ? STATE_WORD[blk.state] : null;
  const where = [blk.street, blk.suburb].filter(Boolean).join(", ");
  const kind = [blk.kind, blk.suburb].filter(Boolean).join(", ");
  return (
    <div className={`sc-pop sc-pop--${side} sc-card--${hueOf(blk)}`} role="dialog" aria-label={blockName(blk)} style={{ top }} onClick={(e) => e.stopPropagation()}>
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
      </div>
    </div>
  );
}

/* A BOOKING IN THE WEEK (the mock's "The week"): one line, the number in
   its colour, the start time, the client; a job over days is one bar with
   its suburb; a person and how many where more than one is on it; the tick
   when it's done. It opens the job. */
export function WeekLine({ blk, days, clash = false, style }: { blk: DayBlock; days: number; clash?: boolean; style: CSSProperties }) {
  const crew = blk.with.length + 1;
  const done = blk.state === "done";
  return (
    <Link
      href={jobPageHref(blk.jobUuid)}
      className={`sc-wbar sc-wl sc-card--${hueOf(blk)}${done ? " sc-bkdone" : ""}${clash ? " sc-clash" : ""}`}
      style={style}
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

/* JOBS STAYS OPEN OR SHUT through a change of day or view, as its list is
   kept: the board remounts, so the choice lives here. */
let jobsOpenKept = false;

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
async function bookOnce(jobUuid: string, staffUuids: readonly string[], slots: readonly Slot[]): Promise<{ ok: true; rowIds: string[] } | { ok: false; error: string }> {
  try {
    const ctx = await readBookInContext({ jobUuid, days: [...new Set(slots.map((s) => s.day))] });
    if (!ctx.ok) return ctx;
    const r = await bookJobIn({
      jobUuid,
      pressId: mintPressId(),
      seen: { jobEditDate: ctx.job.editDate, readAt: ctx.readAt },
      makeWorkOrder: false,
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
  const [jobsOpen, setJobsOpenState] = useState(jobsOpenKept);
  const setJobsOpen = (open: boolean) => {
    jobsOpenKept = open;
    setJobsOpenState(open);
  };
  /** where the held job would start: a minute on the day, or a day in the week */
  const [at, setAt] = useState<{ staff: string; min: number; day: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [who, setWho] = useState<WhoAsk | null>(null);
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
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pick = (job: PanelJob) => {
    setAsk(null);
    setWho(null);
    setHeld((h) => (h?.job?.uuid === job.uuid ? null : { job, block: null, minutes: h?.job ? h.minutes : 120, days: h?.job ? h.days : 1 }));
  };
  const pickBlock = (block: PileBlock) => {
    setAsk(null);
    setWho(null);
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

  /** Book a person, or a team's people, on the held job, and say so with Undo. */
  const book = (rows: PersonRow[], slots: Slot[]) => {
    if (!held?.job || busy || rows.length === 0) return;
    /* picking up and dropping still show who's free; only the booking is off */
    if (!data.canBook) {
      toast({ text: "Booking from here is off for you." });
      return;
    }
    const job = held.job;
    const names = rows.length === 1 ? rows[0].name : firstNames(rows.map((r) => r.name));
    setBusy(rows[0].staffUuid);
    setAsk(null);
    setWho(null);
    void bookOnce(
      job.uuid,
      rows.map((r) => r.staffUuid),
      slots,
    ).then((r) => {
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
        text: `${names} booked on ${jobName(job)}, ${when}`,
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

  /** What's held, onto these people at this place. */
  const dropRows = (rows: PersonRow[], place: { min: number; day: string }) => {
    if (!held || rows.length === 0) return;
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
  const toBook = panel.jobs ? panel.jobs.filter((j) => j.toBook).length : null;
  /* who the held card is over, and when: said on the card itself */
  let over: string | null = null;
  if (held && at) {
    const group = cols.find((g) => g.key === at.staff);
    const name = group ? (group.rows.length > 1 ? `${group.rows.length} people` : shortName(group.rows[0].name)) : null;
    if (group && week) {
      const days = held.block ? [at.day] : workingDaysFrom(at.day, held.days);
      over = `${name}, ${listDays(days)}`;
    } else if (group) {
      const start = Math.min(at.min, board.stripEnd - held.minutes);
      const fit = fitOf(group.rows[0].days[0], start, start + held.minutes);
      const when = `${clockWord(start)} to ${clockWord(start + held.minutes, true)}`;
      over = fit.kind === "away" ? `${name}, ${fit.word}` : fit.kind === "busy" ? `${name}, ${fitWord(fit, start, start + held.minutes).toLowerCase()}` : `${name}, ${when}`;
    }
  }
  const removeHeld = () => {
    const b = held?.block;
    if (!b) return;
    setHeld(null);
    void removeScheduleBlock(b.id)
      .then((r) => {
        toast({ text: r.ok ? `${b.what} taken off` : r.error });
        panel.reload();
      })
      .catch((e) => toast({ text: thrownWords(e, "That didn't change. Try again.") }));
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
          ) : !weeks ? (
            <button type="button" className={buttonClass("second", 32, "sc-tobook")} aria-pressed={jobsOpen} onClick={() => setJobsOpen(!jobsOpen)}>
              To book
              {toBook !== null ? <span className="sc-tobookn">{toBook}</span> : null}
            </button>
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
            <WeekRows board={board} cols={cols} held={held} at={at} busy={busy} setAt={setAt} dropOn={dropOn} nameDoor={openDaysOff} shut={shut} offDoor={openOff} />
          ) : (
            <DayCols board={board} cols={cols} held={held} at={at} busy={busy} setAt={setAt} dropOn={dropOn} nameDoor={openDaysOff} shut={shut} offDoor={openOff} />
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
                <b>{held.job ? `Who goes on ${jobName(held.job)}?` : `Who is ${held.block?.what ?? "this"} for?`}</b>
              </p>
              <div className="sc-askacts">
                <Button kind="second" size={32} onClick={() => setWho(null)}>
                  Cancel
                </Button>
                {who.group.rows.map((r) => (
                  <Button key={r.staffUuid} kind="second" size={32} onClick={() => dropRows([r], who.place)}>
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
        ) : jobsOpen ? (
          /* JOBS OPENS OVER THE BOARD (Isaac, 29 November 2026: "Over the
             board"), so the board keeps its width; while something is held
             it steps out of the way, still there, so every column and row
             can be dropped on */
          <JobsPanel
            jobs={panel.jobs}
            blocks={panel.blocks}
            canBook={data.canBook}
            canBlock={data.canBlock}
            held={held}
            pick={pick}
            pickBlock={pickBlock}
            newBlock={() => setBlockForm(true)}
            onClose={() => setJobsOpen(false)}
          />
        ) : null}
      </div>
      {held ? <HeldCard held={held} over={over} ref={setCard} /> : null}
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

/* ── the Day's columns and the Week's rows ── */

/** Who a column or a row is: a person's name, a door to their regular days
    off where there is one; or, for people whose board is the same, a person
    and how many, with each one's initials (Isaac, 29 November 2026: "6 with
    person symbol the initils under", "initials in circles"). */
function Who({ group, door }: { group: BoardGroup; door?: () => void }) {
  const row = group.rows[0];
  if (group.rows.length > 1) {
    return (
      <span className="sc-cteam" role="img" aria-label={`${group.rows.length} people: ${firstNames(group.rows.map((r) => r.name))}`}>
        <Icon name="user" size={16} />
        <b>{group.rows.length}</b>
      </span>
    );
  }
  return door ? (
    <button type="button" className="sc-cname sc-cnameb" onClick={door} aria-label={`${row.name}, regular days off`}>
      <Fade>{shortName(row.name)}</Fade>
    </button>
  ) : (
    <Fade className="sc-cname">{shortName(row.name)}</Fade>
  );
}

/** A team's people, as their initials on discs. The team's name says who they are. */
function Faces({ group }: { group: BoardGroup }) {
  return group.rows.length > 1 ? (
    <span className="sc-cfaces">
      {group.rows.map((r) => (
        <Initials key={r.staffUuid} name={r.name} size={24} beside />
      ))}
    </span>
  ) : null;
}

type RowsProps = {
  board: ReturnType<typeof boardOf>;
  /** the board's people, grouped where their days are the same */
  cols: BoardGroup[];
  held: Held | null;
  at: { staff: string; min: number; day: string } | null;
  busy: string | null;
  setAt: (a: { staff: string; min: number; day: string } | null) => void;
  dropOn: (group: BoardGroup, place: { min: number; day: string }) => void;
  nameDoor: (row: PersonRow) => (() => void) | undefined;
  /** the days the business is shut, by name */
  shut: ReadonlyMap<string, string>;
  /** a block out on a row opens what it offers, where the viewer may change it */
  offDoor: (row: PersonRow, away: DayAway, day: string) => (() => void) | undefined;
};

/** The narrowest a column a person wide is drawn; past that the board scrolls sideways. */
const COL_MIN = 112;
const GUTTER = 56;

/* THE DAY IS A CALENDAR (Isaac, 29 November 2026: "still too messy, clean
   information and details. google calendar?", then "Yes, build both"): a
   column per person, the hours down the side from 7 am, each booking drawn
   to scale in its column. People booked on the same jobs for the same
   hours share one column, headed by a person and how many. Someone with
   two things at once gets a column twice as wide, a lane each; someone with
   nothing on, a narrow one that says Free ("unbooked staff should still
   show, just have FREE"). A late booking makes the day longer, not the
   hours shorter: the board scrolls. */
function DayCols({ board, cols, held, at, busy, setAt, dropOn, nameDoor, shut, offDoor }: RowsProps) {
  const { stripStart: a, stripEnd: b } = board;
  const day = board.days[0];
  const weekend = isWeekend(day);
  const hours: number[] = [];
  for (let h = a; h <= b; h += 60) hours.push(h);
  const start = held ? Math.min(at?.min ?? WORK_START, b - held.minutes) : 0;
  const end = held ? start + held.minutes : 0;
  const height = px(b - a);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    const press = (e: Event) => {
      if (!(e.target as Element | null)?.closest?.(".sc-pop, .sc-bkopen")) setOpen(null);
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

  const minuteAt = (e: DragEvent<HTMLElement> | MouseEvent<HTMLElement>, col: HTMLElement) => {
    const r = col.getBoundingClientRect();
    const y = Math.min(Math.max(e.clientY - r.top, 0), r.height);
    return Math.max(a, snap(a + (r.height > 0 ? y / r.height : 0) * (b - a)));
  };

  const closed = shut.get(day);
  const laid = cols.map((group) => {
    const d = group.rows[0].days[0];
    /* time off takes a lane as a booking does, so nothing is drawn over
       anything; only bookings over bookings are two at once */
    const stack = stackDay([...d.blocks, ...d.away]);
    const free = d.blocks.length === 0 && d.away.length === 0;
    return { group, d, stack, clash: stackDay(d.blocks).clash, units: free ? 0.6 : stack.lines };
  });
  const units = laid.reduce((n, c) => n + c.units, 0);
  return (
    <div className={`sc-cal${closed ? " sc-shutday" : ""}`}>
      {closed ? <p className="sc-shutname">{closed}</p> : null}
      <div className="sc-calin" style={{ minWidth: GUTTER + units * COL_MIN }}>
        <div className="sc-chead">
          <div className="sc-cgut" />
          {laid.map(({ group, d, clash, units: u }) => {
            const row = group.rows[0];
            const line = busy === group.key ? "Booking" : weekend ? (d.away.find((x) => x.whole)?.word ?? "") : dayLine(d);
            return (
              /* the head and its column share the width the same way, so one sits over the other */
              <div key={group.key} className="sc-chd" style={{ flexGrow: u, minWidth: u * COL_MIN }}>
                <div className="sc-chdin">
                  <Who group={group} door={group.rows.length === 1 ? nameDoor(row) : undefined} />
                  {/* state is a word in its colour (rule 17): two at once needs a look, free time is good */}
                  <span className="sc-cline">
                    {clash.size > 0 && busy !== group.key ? (
                      <StateWord tone="look">Two at once</StateWord>
                    ) : line.startsWith("Free") ? (
                      <StateWord tone="good">{line}</StateWord>
                    ) : line ? (
                      <em>{line}</em>
                    ) : null}
                  </span>
                  <Faces group={group} />
                </div>
              </div>
            );
          })}
        </div>
        <div className="sc-cbody">
          <div className="sc-cgut sc-chours" aria-hidden="true" style={{ height }}>
            {hours.map((h) => (
              <span key={h} style={{ top: px(h - a) }}>
                {clockWord(h, true)}
              </span>
            ))}
          </div>
          <div className="sc-ccols" style={{ height }}>
            {hours.map((h) => (
              <i key={h} className="sc-hl" style={{ top: px(h - a) }} />
            ))}
            {laid.map(({ group, d, stack, clash, units: u }, i) => {
              const row = group.rows[0];
              const hot = !!held && at?.staff === group.key;
              /* a Saturday or Sunday is bookable but outside standard hours: no
                 column says it's free, and only the one under the hand lights */
              const fit: Fit | null = held && (!weekend || hot) ? fitOf(d, start, end) : null;
              const dim = !!fit && (fit.kind === "busy" || fit.kind === "away");
              const place = (x: { key: string; startMin: number; endMin: number }): CSSProperties => {
                const from = Math.max(x.startMin, a);
                const lane = stack.line.get(x.key) ?? 0;
                return {
                  top: px(from - a) + 1,
                  height: Math.max(px(Math.min(x.endMin, b) - from) - 3, 24),
                  left: `calc(${(lane / stack.lines) * 100}% + 3px)`,
                  width: `calc(${100 / stack.lines}% - 6px)`,
                };
              };
              const opened = d.blocks.find((blk) => blk.key === open);
              const slot = fit && fit.kind === "part" ? [fit.from, fit.to] : [start, end];
              return (
                <div
                  key={group.key}
                  className={`sc-col${dim ? " sc-dim" : ""}${hot ? " sc-hot" : ""}`}
                  style={{ flexGrow: u, minWidth: u * COL_MIN }}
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
                    if (held) dropOn(group, { min: minuteAt(e, e.currentTarget), day });
                  }}
                >
                  {d.away.map((x) => (
                    <OffCard key={x.key} away={x} who={row.name} when={offWhen(x)} className="sc-bk sc-bkoff" onOpen={offDoor(row, x, day)} style={place(x)} />
                  ))}
                  {d.blocks.map((blk) => (
                    <DayBooking key={blk.key} blk={blk} clash={clash.has(blk.key)} open={open === blk.key} onOpen={() => setOpen((o) => (o === blk.key ? null : blk.key))} style={place(blk)} />
                  ))}
                  {fit && (fit.kind === "free" || fit.kind === "part") ? <div className="sc-fit" style={{ top: px(slot[0] - a) + 1, height: px(slot[1] - slot[0]) - 3 }} /> : null}
                  {opened && !held ? (
                    <BookingPop
                      blk={opened}
                      who={firstNames([...new Set([...group.rows.map((r) => r.name), ...opened.with])])}
                      side={i >= laid.length / 2 ? "left" : "right"}
                      top={Math.max(0, Math.min(px(Math.max(opened.startMin, a) - a), height - 280))}
                      onClose={() => setOpen(null)}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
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
function WeekRows({ board, cols, held, at, busy, setAt, dropOn, nameDoor, shut, offDoor }: RowsProps) {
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
      <div className="sc-rows">
        {cols.map((group) => {
          const row = group.rows[0];
          const fit = held && span.length ? daysFit(row, span) : null;
          const hot = !!held && at?.staff === group.key;
          const dim = !!fit && fit.free.length === 0;
          /* the jobs that are two at once, day by day */
          const clash = row.days.map((d) => {
            const keys = stackDay(d.blocks).clash;
            return new Set(d.blocks.filter((blk) => keys.has(blk.key)).map((blk) => blk.jobUuid));
          });
          return (
            <div key={group.key} className={`sc-wrow${dim ? " sc-dim" : ""}${hot ? " sc-hot" : ""}`}>
              <div className="sc-wwho">
                <Who group={group} door={group.rows.length === 1 ? nameDoor(row) : undefined} />
                <Faces group={group} />
                {busy === group.key ? <em>Booking</em> : null}
              </div>
              <div className="sc-cells">
                {days.map((d, i) => (
                  <div
                    key={d}
                    className={`sc-cell${shut.has(d) ? " sc-cellshut" : ""}`}
                    /* under the bars, not among them: a cell is the day's ground, and where a job is dropped */
                    style={{ left: `${(i / days.length) * 100}%`, width: `${100 / days.length}%` }}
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
                    onClick={() => held && dropOn(group, { min: WORK_START, day: d })}
                  >
                    {row.days[i].blocks.length === 0 && row.days[i].away.length === 0 && !shut.has(d) ? <StateWord tone="good">Free</StateWord> : null}
                  </div>
                ))}
                {weekBars(row).map((w) => (
                  <WeekLine
                    key={w.key}
                    blk={w.blk}
                    days={w.last - w.first + 1}
                    clash={clash.slice(w.first, w.last + 1).some((c) => c.has(w.blk.jobUuid))}
                    style={{ gridColumn: `${w.first + 1} / ${w.last + 2}` }}
                  />
                ))}
                {row.days.map((d, i) =>
                  d.away.map((x) => (
                    <OffCard key={x.key} away={x} who={row.name} when={offWhen(x)} className="sc-wbar sc-wloff" onOpen={offDoor(row, x, d.day)} style={{ gridColumn: `${i + 1}` }} />
                  )),
                )}
                {fit && fit.free.length > 0 && shown.length > 0 ? (
                  <div className="sc-wbar sc-fit sc-fitw" style={{ gridColumn: `${days.indexOf(shown[0]) + 1} / ${days.indexOf(shown[shown.length - 1]) + 2}` }} />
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

/* ── Jobs, over the board ── */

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

/** What's held, as the card that follows the pointer; under it, who it's over and when. */
function HeldCard({ held, over, ref }: { held: Held; over: string | null; ref: (el: HTMLDivElement | null) => void }) {
  return (
    <div className={`sc-heldcard sc-card--${held.job ? held.job.hue : "off"}`} ref={ref} aria-hidden="true">
      {held.job ? (
        <JobFace job={held.job} />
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
  onClose,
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
  onClose: () => void;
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
    /* it stays in the page while something is held, only out of sight: a
       drag whose source leaves the page is dropped by the browser */
    <aside className={`sc-jobsp${held ? " sc-panelaway" : ""}`} aria-label="Jobs" aria-hidden={held ? true : undefined}>
      <div className="sc-panelhead">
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
        <IconButton glyph="close" label="Close Jobs" size={32} onClick={onClose} />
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
        {!canBook ? <p className="sc-off">Booking from here is off for you.</p> : null}
        {jobs === null ? (
          <Loading what="Reading the jobs" />
        ) : list.length === 0 ? (
          <p className="sc-off">{tab === "recent" ? "No jobs opened lately." : q ? "No job matches that." : "Nothing to book."}</p>
        ) : (
          <ul className="sc-jobs">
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
