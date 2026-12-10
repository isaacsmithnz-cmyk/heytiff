"use client";

import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { Button, IconButton } from "@/components/parts/button";
import { Loading } from "@/components/parts/states";
import { bookFromHome, readBookWeek, undoHomeBooking, type BookWeek } from "@/app/actions/home-book";
import type { DashRow } from "@/lib/dashboard/home-dash";

/* BOOK, IN HOME'S JOBS TO BOOK: the week of who's free appears only once a
   job is picked (Isaac, 8 December 2026: "too many charts", so the week
   waits for Book). A row a person, a column a weekday; a day with room for
   the job says Book here in a dashed edge of the press blue. Press it, or
   pick the job up and put it down on it. ‹ › go a week at a time, six weeks
   ahead. Booked, the job leaves the list, said with Undo. Read and booked in
   app/actions/home-book. */

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_MIN = 450; // a normal working day, 7 h 30 m
const minOf = (stamp: string) => {
  const m = /(\d{2}):(\d{2})/.exec(stamp.slice(11));
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};
const stampOf = (day: string, min: number) => `${day} ${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}:00`;
const plus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const hoursWords = (min: number) => {
  const h = Math.floor(min / 60), m = min % 60;
  return h && m ? `${h} h ${m} m` : h ? `${h} h` : `${m} m`;
};
const dayHead = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  return `${DOW[d.getUTCDay()]} ${d.getUTCDate()}`;
};
const weekWord = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
};

type Slot = { staff: string; name: string; day: string; start: string; end: string };
type Day = BookWeek["people"][number]["days"][number];

/** The day's longest gap. */
function longest(d: Day) {
  return d.free.reduce<{ start: string; end: string; min: number } | null>((best, g) => {
    const min = minOf(g.end) - minOf(g.start);
    return !best || min > best.min ? { ...g, min } : best;
  }, null);
}
/** Room for the job on the day: its longest gap when that holds the job, or
    a whole normal day for a job longer than one. */
function fits(d: Day | undefined, today: string, need: number) {
  if (!d || !d.work || d.off || d.day < today) return null;
  const g = longest(d);
  if (!g || g.min < Math.min(need, DAY_MIN)) return null;
  return g;
}

export function HomeBook({
  job,
  kind,
  onCancel,
  onBooked,
}: {
  job: DashRow;
  kind: "initial" | "returns";
  onCancel: () => void;
  onBooked: (words: string, undo?: () => Promise<boolean>) => void;
}) {
  /* the quoted labour of the option taken; a return visit with nothing said is two hours */
  const need = Math.max(30, Math.round((job.hours ?? 2) * 60));
  const [week, setWeek] = useState<BookWeek | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState<string | null>(null);
  const chip = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let live = true;
    readBookWeek(job.jobUuid, need / 60)
      .then((r) => {
        if (!live) return;
        if (!r.ok) return setError(r.error);
        setWeek(r.week);
        /* open on the first week with a day that fits */
        const first = [0, 1, 2, 3, 4, 5].find((w) => r.week.people.some((p) => [0, 1, 2, 3, 4].some((d) => fits(p.days.find((x) => x.day === plus(r.week.from, w * 7 + d)), r.week.today, need))));
        setAt(first ?? 0);
      })
      .catch(() => live && setError("The team's weeks couldn't be read. Try again in a moment."));
    return () => {
      live = false;
    };
  }, [job.jobUuid, need]);

  const book = async (s: Slot) => {
    if (busy) return;
    setBusy(true);
    const r = await bookFromHome({ staff: s.staff, job: job.jobUuid, start: s.start, end: s.end }).catch(() => ({ ok: false as const, error: "That didn't go. Try again." }));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    const undo = r.undo;
    const over = need > minOf(s.end) - minOf(s.start) ? `, ${hoursWords(minOf(s.end) - minOf(s.start))} of ${hoursWords(need)}` : "";
    onBooked(
      `${job.number ?? "The job"} booked ${dayHead(s.day)} with ${s.name}${over}`,
      undo
        ? async () => {
            const u = await undoHomeBooking(undo).catch(() => null);
            return !!u?.ok;
          }
        : undefined
    );
  };

  /* pick the job up and put it down on a day */
  const slotAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>(".hb-slot");
    return el?.dataset.slot ?? null;
  };
  const down = (e: RPointerEvent<HTMLDivElement>) => {
    if (!week || busy) return;
    drag.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    if (!drag.current || !chip.current) return;
    if (!ghost.current && Math.hypot(e.clientX - drag.current.x, e.clientY - drag.current.y) > 5) {
      const g = chip.current.cloneNode(true) as HTMLDivElement;
      g.classList.add("hb-ghost");
      g.removeAttribute("id");
      /* inside the frame, so the frame's tokens and type reach it */
      (document.querySelector(".fg") ?? document.body).appendChild(g);
      ghost.current = g;
    }
    if (ghost.current) {
      ghost.current.style.left = `${e.clientX - 24}px`;
      ghost.current.style.top = `${e.clientY - 18}px`;
      setOver(slotAt(e.clientX, e.clientY));
    }
  };
  const up = (e: RPointerEvent<HTMLDivElement>) => {
    const was = !!ghost.current;
    ghost.current?.remove();
    ghost.current = null;
    drag.current = null;
    setOver(null);
    if (!was) return;
    const key = slotAt(e.clientX, e.clientY);
    const s = key ? slots.get(key) : null;
    if (s) void book(s);
  };
  useEffect(() => () => ghost.current?.remove(), []);

  const slots = new Map<string, Slot>();
  const mon = week ? plus(week.from, at * 7) : null;
  const days = mon ? [0, 1, 2, 3, 4].map((d) => plus(mon, d)) : [];

  return (
    <div className="hb-book">
      <div className="hb-bk-head">
        <div
          className={`hb-fjob hb-jc--${job.hue}`}
          ref={chip}
          id="hb-fjob"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          aria-label={`${job.number ?? "The job"}, drag onto a day to book it`}
        >
          <span className="hb-jn">{job.number ?? "Job"}</span>
          <span className="hb-fjob-t">{job.title}</span>
          <span className="hb-fjob-h">{hoursWords(need)}</span>
        </div>
        <span className="hb-sp" />
        <IconButton glyph="earlier" label="Earlier week" size={32} disabled={!week || at === 0} onClick={() => setAt((a) => Math.max(0, a - 1))} />
        <b className="hb-bk-wk">{!mon ? "" : at === 0 ? "This week" : `Week of ${weekWord(mon)}`}</b>
        <IconButton glyph="later" label="Later week" size={32} disabled={!week || at === 5} onClick={() => setAt((a) => Math.min(5, a + 1))} />
        <Button kind="second" size={32} onClick={onCancel}>
          Cancel
        </Button>
      </div>
      {error ? (
        <p className="hb-empty hb-late">{error}</p>
      ) : !week ? (
        <Loading what="Reading who's free" />
      ) : week.why ? (
        <p className="hb-empty">{week.why}</p>
      ) : week.people.length === 0 ? (
        <p className="hb-empty">Nobody counts toward the Schedule yet. Add the team under Schedule capacity.</p>
      ) : (
        <div className="hb-bd" role="grid" aria-label={`Who's free, ${kind === "initial" ? "to book" : "to come back"}`}>
          <span />
          {days.map((d) => (
            <div key={d} className={d < week.today ? "hb-bd-h hb-bd-h--past" : "hb-bd-h"} role="columnheader">
              {dayHead(d)}
              {d === week.today ? ", today" : ""}
            </div>
          ))}
          {week.people.map((p) => (
            <div key={p.uuid} className="hb-bd-row" role="row">
              <span className="hb-bd-n" role="rowheader">
                {p.name}
              </span>
              {days.map((d) => {
                const day = p.days.find((x) => x.day === d);
                if (d < week.today) return <div key={d} className="hb-bd-c hb-bd-c--past" />;
                const g = fits(day, week.today, need);
                if (g) {
                  const len = Math.min(need, g.min);
                  const s: Slot = { staff: p.uuid, name: p.name, day: d, start: g.start, end: stampOf(d, minOf(g.start) + len) };
                  const key = `${p.uuid}:${d}`;
                  slots.set(key, s);
                  return (
                    <button key={d} type="button" className={over === key ? "hb-slot hb-slot--over" : "hb-slot"} data-slot={key} disabled={busy} onClick={() => void book(s)}>
                      Book here
                    </button>
                  );
                }
                const words = !day ? "" : day.off ? day.off : !day.work ? "Not working" : day.freeMin <= 0 ? "Full" : day.freeMin >= DAY_MIN ? "Free all day" : `${hoursWords(day.freeMin)} free`;
                return (
                  <div key={d} className={day && day.work && !day.off && day.freeMin > 0 ? "hb-bd-c hb-bd-c--free" : "hb-bd-c"}>
                    {words}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
