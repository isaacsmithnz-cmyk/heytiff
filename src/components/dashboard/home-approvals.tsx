"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Button, IconButton } from "@/components/parts/button";
import { Initials } from "@/components/parts/initials";
import { Field, TextArea } from "@/components/parts/field";
import { Tick } from "@/components/parts/tick";
import { Icon } from "@/components/shell/icon";
import { Fade } from "@/components/parts/fade";
import { approveWeek, sendBackWeek, undoApproveWeek, undoSendBack } from "@/app/actions/timepay";
import { approveLeave, declineLeave } from "@/app/actions/leave";
import { approveClaim, declineClaim } from "@/app/actions/expenses";
import { approvalDay } from "@/app/actions/home-dash";
import type { HomeApprovals, HomeClaim, HomeLeave, HomeSheet } from "@/lib/dashboard/home-approvals";
import type { BookedLine, DayLine } from "@/lib/mobile/approve-day-plan";

/* HOME'S APPROVALS, LOOKED INTO BEFORE THEY'RE DECIDED (Isaac, 11 December
   2026: "The approvals tab is a bit silly. You just have to hit approve and
   you can't even see anything", "you need to be able to look into it";
   "Build" to https://claude.ai/artifact/15zHb2otVwSo133xSYmigE).

   Nothing is approved from the list. Each row says where it's at (how many
   days to check, Ready, the jobs booked on leave asked for) and opens its
   review in a panel over the page's right, with ‹ › to go through them all:
   - a timesheet: its days down the left, a dot on each with something to
     check, and what goes to payroll; the day picked on the right, what's to
     check on it, how it went, and what was booked with what went wrong;
     Approve timesheet, Send back (naming the days), Open full timesheet;
   - leave: the hours, the balance before and after, their note and the
     certificate; each day they'd be off with the jobs booked for them and
     who else is off; Approve leave, Decline with the reason;
   - an expense claim: the receipt, what it was for, how it was paid, and
     their day; Approve claim, Decline with the reason.
   Deciding closes the panel and says so in a toast; a timesheet's approval
   or send-back has Undo. Leave and claims tell the person (and ServiceM8)
   at once, so theirs don't. Read in lib/dashboard/home-approvals. */

export type Approval =
  | { key: string; kind: "sheet"; sheet: HomeSheet }
  | { key: string; kind: "leave"; leave: HomeLeave }
  | { key: string; kind: "claim"; claim: HomeClaim };

export const sheetKey = (s: HomeSheet) => `sheet:${s.staffId}:${s.period}`;

/** Every approval still waiting, in the card's order. */
export function approvalsOf(ap: HomeApprovals | null, decided: ReadonlySet<string>): Approval[] {
  if (!ap) return [];
  return [
    ...ap.sheets.map((sheet) => ({ key: sheetKey(sheet), kind: "sheet" as const, sheet })),
    ...ap.leave.map((leave) => ({ key: `leave:${leave.id}`, kind: "leave" as const, leave })),
    ...ap.claims.map((claim) => ({ key: `claim:${claim.id}`, kind: "claim" as const, claim })),
  ].filter((a) => !decided.has(a.key));
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cents = (v: number) => `$${v.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const hoursWords = (h: number) => {
  const m = Math.round(h * 60);
  const hh = Math.floor(m / 60),
    mm = m % 60;
  return hh && mm ? `${hh} h ${mm} m` : hh ? `${hh} h` : `${mm} m`;
};
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dayWords = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  return `${DOW[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
};
const dowOf = (day: string) => DOW[new Date(`${day}T00:00:00Z`).getUTCDay()];
const spanWords = (a: string, b: string) => (a === b ? dayWords(a) : `${dayWords(a)} to ${dayWords(b)}`);
const shortSpan = (a: string, b: string) => {
  const d = (x: string) => new Date(`${x}T00:00:00Z`);
  if (a === b) return dayWords(a);
  return d(a).getUTCMonth() === d(b).getUTCMonth() ? `${d(a).getUTCDate()} to ${d(b).getUTCDate()} ${MON[d(b).getUTCMonth()]}` : `${d(a).getUTCDate()} ${MON[d(a).getUTCMonth()]} to ${d(b).getUTCDate()} ${MON[d(b).getUTCMonth()]}`;
};
const workingDays = (l: HomeLeave) => l.days.length;
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/* ── the card, down the right ── */

export function ApprovalsCard({ items, open, onOpen }: { items: Approval[]; open: string | null; onOpen: (key: string) => void }) {
  const periods = new Set(items.flatMap((a) => (a.kind === "sheet" ? [a.sheet.period] : [])));
  const row = (a: Approval) => {
    let who: string, title: string, line: string, state: ReactNode = null;
    if (a.kind === "sheet") {
      const s = a.sheet;
      who = s.name;
      title = s.name;
      line = [hoursWords(s.worked), s.ot ? `${hoursWords(s.ot)} overtime` : null, periods.size > 1 ? s.range : null].filter(Boolean).join(", ");
      state = s.toCheck ? <span className="hb-st hb-look">{plural(s.toCheck, "day")} to check</span> : <span className="hb-st">Ready</span>;
    } else if (a.kind === "leave") {
      const l = a.leave;
      who = l.name;
      title = `${l.name}, ${shortSpan(l.startDate, l.endDate)}`;
      line = [l.kindWord, l.hours ? hoursWords(l.hours) : null].filter(Boolean).join(", ");
      state = l.jobs ? <span className="hb-st hb-look">{plural(l.jobs, "job")} booked</span> : null;
    } else {
      const c = a.claim;
      who = c.name;
      title = `${c.name}, ${cents(c.amount)}`;
      line = [c.supplier, lower(c.category), c.jobLabel ? `for ${c.jobLabel}` : null].filter(Boolean).join(", ");
      state = c.receipts.length ? null : <span className="hb-st">No receipt</span>;
    }
    const on = open === a.key;
    return (
      <li key={a.key} className="hb-ap-li">
        <button type="button" className={on ? "hb-ap-row hb-ap-row--on" : "hb-ap-row"} aria-current={on || undefined} onClick={() => onOpen(a.key)}>
          <Initials name={who} beside />
          <span className="hb-rw">
            <Fade className="hb-rt">{title}</Fade>
            <Fade className="hb-rs">{line}</Fade>
          </span>
          {state}
          <span className="hb-chev" aria-hidden="true">
            <Icon name="chevR" size={16} />
          </span>
        </button>
      </li>
    );
  };
  const group = (title: string, rows: Approval[]) =>
    rows.length ? (
      <div className="hb-ap-group" key={title}>
        <h3 className="hb-gh">{title}</h3>
        <ul className="hb-list">{rows.map(row)}</ul>
      </div>
    ) : null;
  return (
    <aside className="hb-card hb-ap" aria-label="Approvals">
      <h2 className="hb-ap-title">Approvals</h2>
      {items.length === 0 ? <p className="hb-empty">Nothing waiting for approval.</p> : null}
      {group("Timesheets", items.filter((a) => a.kind === "sheet"))}
      {group("Leave", items.filter((a) => a.kind === "leave"))}
      {group("Expense claims", items.filter((a) => a.kind === "claim"))}
    </aside>
  );
}

/* ── one person's day, read when it's opened ── */

type Day = { lines: DayLine[]; booked: BookedLine[] } | { error: string };
const dayCache = new Map<string, Day>();

function useDay(staffId: string, date: string | null): Day | null {
  const key = date ? `${staffId}:${date}` : "";
  const [read, setRead] = useState<{ key: string; day: Day } | null>(null);
  useEffect(() => {
    if (!date || dayCache.has(key)) return;
    let live = true;
    approvalDay(staffId, date)
      .catch(() => ({ ok: false as const, error: "Couldn't read that day. Try again." }))
      .then((r) => {
        const day: Day = r.ok ? { lines: r.lines, booked: r.booked } : { error: r.error };
        if (r.ok) dayCache.set(key, day);
        if (live) setRead({ key, day });
      });
    return () => {
      live = false;
    };
  }, [staffId, date, key]);
  if (!date) return null;
  return dayCache.get(key) ?? (read?.key === key ? read.day : null);
}

function HowItWent({ day, quiet }: { day: Day | null; quiet?: boolean }) {
  if (!day) return <p className="hb-rs hb-rv-wait">Reading the day</p>;
  if ("error" in day) return <p className="hb-rs hb-rv-wait">{day.error}</p>;
  if (!day.lines.length) return <p className="hb-rs hb-rv-wait">Nothing logged on the phone that day.</p>;
  return (
    <ul className={quiet ? "hb-how hb-how--quiet" : "hb-how"}>
      {day.lines.map((l, i) => (
        <li key={i}>
          <b>{l.title}</b>
          <span>
            {l.sub}
            {l.late ? <span className="hb-look">, ran over, {lower(l.late)}</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/* ── the review panel ── */

type Mode = { m: "look" } | { m: "send"; days: string[] } | { m: "decline" };

export function ApprovalReview({
  item,
  items,
  timesheetHref,
  onStep,
  onClose,
  onDecided,
  onUndone,
  onOpenJob,
  onOpenHref,
  toast,
}: {
  item: Approval;
  items: Approval[];
  timesheetHref: (period: string) => string;
  onStep: (key: string) => void;
  onClose: () => void;
  onDecided: (key: string) => void;
  onUndone: (key: string) => void;
  onOpenJob: (jobUuid: string) => void;
  onOpenHref: (href: string) => void;
  toast: (words: string, undo?: () => void | Promise<void>) => void;
}) {
  const [mode, setMode] = useState<Mode>({ m: "look" });
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState<string | null>(null);

  /* a new approval opens looking, on its first day to check */
  const [was, setWas] = useState(item.key);
  if (was !== item.key) {
    setWas(item.key);
    setMode({ m: "look" });
    setWhy("");
    setError(null);
    setPick(null);
  }

  const at = items.findIndex((a) => a.key === item.key);
  const prev = at > 0 ? items[at - 1] : null;
  const next = at >= 0 && at < items.length - 1 ? items[at + 1] : null;

  const run = async (go: () => Promise<{ ok: boolean; error?: string; note?: string }>, words: string, undo?: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true);
    setError(null);
    const r = await go().catch(() => ({ ok: false, error: "That didn't go. Try again." }) as { ok: boolean; error?: string; note?: string });
    setBusy(false);
    if (!r.ok) return setError(r.error ?? "That didn't go. Try again.");
    const key = item.key;
    onDecided(key);
    toast(
      r.note ? `${words}. ${r.note}` : words,
      undo
        ? async () => {
            const u = await undo().catch(() => ({ ok: false, error: "Couldn't take that back." }));
            if (u.ok) onUndone(key);
            else toast(u.error ?? "Couldn't take that back.");
          }
        : undefined,
    );
  };

  const head = (title: string, sub: ReactNode) => (
    <div className="hb-ph">
      <div className="hb-ph-t">
        <h2>{title}</h2>
        {sub ? <p className="hb-rs">{sub}</p> : null}
      </div>
      <span className="hb-sp" />
      {mode.m === "look" ? (
        <>
          <IconButton glyph="earlier" label="The approval before" size={32} disabled={!prev} onClick={() => prev && onStep(prev.key)} />
          <IconButton glyph="later" label="The next approval" size={32} disabled={!next} onClick={() => next && onStep(next.key)} />
        </>
      ) : null}
      <IconButton glyph="close" label="Close" size={32} onClick={onClose} />
    </div>
  );
  const foot = (children: ReactNode) => (
    <div className="hb-rv-foot">
      {error ? <p className="hb-rv-err">{error}</p> : null}
      <div className="hb-rv-btns">{children}</div>
    </div>
  );

  let body: ReactNode;
  if (item.kind === "sheet") {
    const s = item.sheet;
    const worked = s.days.filter((d) => !d.off);
    const first = s.days.find((d) => d.checks.length) ?? worked[0] ?? s.days[0];
    const sel = s.days.find((d) => d.date === pick) ?? first;
    if (mode.m === "send") {
      body = (
        <>
          {head(`Send back to ${s.name}`, s.range)}
          <div className="hb-pb hb-rv-form">
            <p className="hb-rv-lab">Days to look at again</p>
            {worked.map((d) => (
              <Tick
                key={d.date}
                checked={mode.days.includes(d.date)}
                onChange={(on) => setMode({ m: "send", days: on ? [...mode.days, d.date] : mode.days.filter((x) => x !== d.date) })}
                label={
                  <>
                    {dayWords(d.date)}
                    {d.checks.length ? <span className="hb-rs"> {plural(d.checks.length, "thing")} to check</span> : null}
                  </>
                }
              />
            ))}
            <Field label={`What should ${s.name} fix`}>
              <TextArea rows={4} value={why} onChange={(e) => setWhy(e.target.value)} />
            </Field>
          </div>
          {foot(
            <>
              <Button
                kind="main"
                size={36}
                disabled={busy || !why.trim()}
                onClick={() =>
                  void run(
                    () => sendBackWeek(s.staffId, s.period, why, mode.days),
                    `Sent back to ${s.name}`,
                    () => undoSendBack(s.staffId, s.period),
                  )
                }
              >
                {busy ? "Sending back" : `Send back to ${s.name}`}
              </Button>
              <Button kind="second" size={36} onClick={() => setMode({ m: "look" })}>
                Cancel
              </Button>
            </>,
          )}
        </>
      );
    } else {
      body = (
        <SheetLook
          s={s}
          sel={sel}
          onPick={setPick}
          head={head}
          foot={foot(
            <>
              <Button kind="main" size={36} disabled={busy} onClick={() => void run(() => approveWeek(s.staffId, s.period), `${s.name}'s timesheet approved`, () => undoApproveWeek(s.staffId, s.period))}>
                {busy ? "Approving" : "Approve timesheet"}
              </Button>
              <Button kind="second" size={36} onClick={() => setMode({ m: "send", days: s.days.filter((d) => d.checks.length).map((d) => d.date) })}>
                Send back
              </Button>
              <span className="hb-sp" />
              <Button kind="quiet" size={36} onClick={() => onOpenHref(timesheetHref(s.period))}>
                Open full timesheet
              </Button>
            </>,
          )}
          onAsk={(date) => setMode({ m: "send", days: [date] })}
        />
      );
    }
  } else if (item.kind === "leave") {
    const l = item.leave;
    const what = lower(l.kindWord);
    if (mode.m === "decline") {
      body = (
        <>
          {head(`Decline ${l.name}'s ${what}`, spanWords(l.startDate, l.endDate))}
          <div className="hb-pb hb-rv-form">
            <Field label={`Why, for ${l.name}`}>
              <TextArea rows={4} value={why} onChange={(e) => setWhy(e.target.value)} />
            </Field>
          </div>
          {foot(
            <>
              <Button kind="main" size={36} disabled={busy || !why.trim()} onClick={() => void run(() => declineLeave(l.id, why), `${l.name}'s leave declined`)}>
                {busy ? "Declining" : "Decline leave"}
              </Button>
              <Button kind="second" size={36} onClick={() => setMode({ m: "look" })}>
                Cancel
              </Button>
            </>,
          )}
        </>
      );
    } else {
      body = (
        <>
          {head(`${l.name}'s ${what}`, `${spanWords(l.startDate, l.endDate)}, ${plural(workingDays(l), "day")}`)}
          <div className="hb-pb">
            <div className="hb-rv">
              <div className="hb-rv-l">
                <dl className="hb-kv">
                  <div>
                    <dt>Kind</dt>
                    <dd>{l.kindWord}</dd>
                  </div>
                  <div>
                    <dt>Hours</dt>
                    <dd>{l.hours ? hoursWords(l.hours) : "Not said"}</dd>
                  </div>
                  {l.balance ? (
                    <>
                      <div>
                        <dt>Balance now</dt>
                        <dd>{hoursWords(l.balance.now)}</dd>
                      </div>
                      <div>
                        <dt>Left after</dt>
                        <dd className={l.balance.after < 0 ? "hb-late" : undefined}>{l.balance.after < 0 ? `${hoursWords(-l.balance.after)} short` : hoursWords(l.balance.after)}</dd>
                      </div>
                    </>
                  ) : null}
                </dl>
                {l.note ? (
                  <div className="hb-note">
                    <span>{l.name} wrote</span>
                    {l.note}
                  </div>
                ) : null}
                {l.certificate ? (
                  <div className="hb-cert">
                    <b>Medical certificate</b>
                    <span>{l.certificate.fileName}</span>
                    {l.certificate.url ? (
                      <Button kind="quiet" size={32} onClick={() => window.open(l.certificate!.url!, "_blank", "noopener,noreferrer")}>
                        Open certificate
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
              <div className="hb-rv-r">
                <h3 className="hb-rv-h">Those days</h3>
                {l.days.map((d) => (
                  <div key={d.date} className="hb-ld">
                    <p className="hb-ldh">{dayWords(d.date)}</p>
                    {d.jobs.length || d.off.length ? (
                      <ul className="hb-list">
                        {d.jobs.map((j, i) => (
                          <li key={`${j.jobUuid}:${i}`} className={`hb-row hb-jc--${j.hue}`}>
                            <span className="hb-jn">{j.number ?? "Job"}</span>
                            <span className="hb-rw">
                              <span className="hb-rt">{j.place}</span>
                              <span className="hb-rs">{j.times}</span>
                            </span>
                            <Button kind="quiet" size={32} onClick={() => onOpenJob(j.jobUuid)}>
                              Open job
                            </Button>
                          </li>
                        ))}
                        {d.off.map((o, i) => (
                          <li key={`off:${i}`} className="hb-row">
                            <Initials name={o.name} beside />
                            <span className="hb-rw">
                              <span className="hb-rt">{o.name} is off</span>
                              <span className="hb-rs">{o.kind}</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="hb-rs">Nothing booked, nobody else off.</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
          {foot(
            <>
              <Button kind="main" size={36} disabled={busy} onClick={() => void run(() => approveLeave(l.id), `${l.name}'s leave approved`)}>
                {busy ? "Approving" : "Approve leave"}
              </Button>
              <Button kind="second" size={36} onClick={() => setMode({ m: "decline" })}>
                Decline
              </Button>
            </>,
          )}
        </>
      );
    }
  } else {
    const c = item.claim;
    if (mode.m === "decline") {
      body = (
        <>
          {head(`Decline ${c.name}'s expense claim`, [cents(c.amount), c.supplier].filter(Boolean).join(" at "))}
          <div className="hb-pb hb-rv-form">
            <Field label={`Why, for ${c.name}`}>
              <TextArea rows={4} value={why} onChange={(e) => setWhy(e.target.value)} />
            </Field>
          </div>
          {foot(
            <>
              <Button kind="main" size={36} disabled={busy || !why.trim()} onClick={() => void run(() => declineClaim(c.id, why), `${c.name}'s expense claim declined`)}>
                {busy ? "Declining" : "Decline claim"}
              </Button>
              <Button kind="second" size={36} onClick={() => setMode({ m: "look" })}>
                Cancel
              </Button>
            </>,
          )}
        </>
      );
    } else {
      body = (
        <ClaimLook
          c={c}
          head={head}
          foot={foot(
            <>
              <Button kind="main" size={36} disabled={busy} onClick={() => void run(() => approveClaim(c.id), `${c.name}'s expense claim approved`)}>
                {busy ? "Approving" : "Approve claim"}
              </Button>
              <Button kind="second" size={36} onClick={() => setMode({ m: "decline" })}>
                Decline
              </Button>
            </>,
          )}
        />
      );
    }
  }

  return (
    <div className="hb-card hb-panel hb-panel--wide" role="dialog" aria-label="Approval">
      {body}
    </div>
  );
}

function SheetLook({
  s,
  sel,
  onPick,
  onAsk,
  head,
  foot,
}: {
  s: HomeSheet;
  sel: HomeSheet["days"][number];
  onPick: (date: string) => void;
  onAsk: (date: string) => void;
  head: (title: string, sub: ReactNode) => ReactNode;
  foot: ReactNode;
}) {
  const day = useDay(s.staffId, sel.off ? null : sel.date);
  const sub = (
    <>
      {s.range}, {hoursWords(s.worked)}
      {s.ot ? `, ${hoursWords(s.ot)} overtime` : ""}
      {s.toCheck ? <span className="hb-look">, {plural(s.toCheck, "day")} to check</span> : null}
    </>
  );
  return (
    <>
      {head(`${s.name}'s timesheet`, sub)}
      <div className="hb-pb">
        <div className="hb-rv">
          <div className="hb-rv-l">
            <div className="hb-days" role="listbox" aria-label="Days">
              {s.days.map((d) => (
                <button
                  key={d.date}
                  type="button"
                  role="option"
                  aria-selected={d.date === sel.date}
                  className={["hb-dy", d.date === sel.date ? "hb-dy--on" : null, d.off ? "hb-dy--off" : null].filter(Boolean).join(" ")}
                  onClick={() => onPick(d.date)}
                >
                  <b>{dayWords(d.date)}</b>
                  <span>{d.off ? "Off" : d.hours ? hoursWords(d.hours) : d.word}</span>
                  {d.checks.length ? (
                    <>
                      <i className="hb-dot" aria-hidden="true" />
                      <span className="sr-only">, something to check</span>
                    </>
                  ) : null}
                </button>
              ))}
            </div>
            <h3 className="hb-gh">For payroll</h3>
            <dl className="hb-kv">
              <div>
                <dt>Normal</dt>
                <dd>{hoursWords(s.pay.normal)}</dd>
              </div>
              {s.pay.ot15 ? (
                <div>
                  <dt>Time and a half</dt>
                  <dd>{hoursWords(s.pay.ot15)}</dd>
                </div>
              ) : null}
              {s.pay.ot2 ? (
                <div>
                  <dt>Double time</dt>
                  <dd>{hoursWords(s.pay.ot2)}</dd>
                </div>
              ) : null}
              {s.pay.paidAway ? (
                <div>
                  <dt>Leave and holidays</dt>
                  <dd>{hoursWords(s.pay.paidAway)}</dd>
                </div>
              ) : null}
              <div>
                <dt>Worked</dt>
                <dd>{hoursWords(s.worked)}</dd>
              </div>
            </dl>
          </div>
          <div className="hb-rv-r">
            <h3 className="hb-rv-h">{dayWords(sel.date)}</h3>
            <p className="hb-rs">{sel.off ? "Off" : [sel.span, sel.hours ? hoursWords(sel.hours) : null, sel.word].filter(Boolean).join(", ")}</p>
            {sel.checks.length ? (
              <ul className="hb-checks">
                {sel.checks.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            ) : (
              <p className="hb-ok">Nothing to check</p>
            )}
            {sel.off ? null : (
              <>
                <h3 className="hb-gh">How the day went</h3>
                <HowItWent day={day} />
                {day && !("error" in day) ? (
                  <>
                    <h3 className="hb-gh">Booked</h3>
                    {day.booked.length ? (
                      <ul className="hb-list">
                        {day.booked.map((b, i) => (
                          <li key={`${b.jobUuid}:${i}`} className="hb-row hb-row--bk">
                            <span className="hb-jn hb-jn--plain">{b.number ?? "Job"}</span>
                            <span className="hb-rw">
                              <span className="hb-rt">{b.where || "A job"}</span>
                              <span className="hb-rs">{b.times}</span>
                            </span>
                            {b.state ? <span className="hb-st hb-look">{b.state}</span> : null}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="hb-rs">Nothing booked.</p>
                    )}
                  </>
                ) : null}
              </>
            )}
            {sel.checks.length ? (
              <div className="hb-ask">
                <Button kind="second" size={32} onClick={() => onAsk(sel.date)}>
                  {`Ask ${s.name} about ${dowOf(sel.date)}`}
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
      {foot}
    </>
  );
}

function ClaimLook({ c, head, foot }: { c: HomeClaim; head: (title: string, sub: ReactNode) => ReactNode; foot: ReactNode }) {
  const day = useDay(c.staffId, c.expenseDate);
  return (
    <>
      {head(`${c.name}, ${cents(c.amount)}`, [c.supplier, dayWords(c.expenseDate)].filter(Boolean).join(", "))}
      <div className="hb-pb">
        <div className="hb-rv hb-rv--claim">
          <div className="hb-rv-l">
            {c.receipts.length ? (
              c.receipts.map((r, i) =>
                r.url && r.image ? (
                  <a key={i} className="hb-rcpt" href={r.url} target="_blank" rel="noopener noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={r.url} alt={i === 0 ? "The receipt" : `Receipt ${i + 1}`} />
                  </a>
                ) : r.url ? (
                  <Button key={i} kind="quiet" size={32} onClick={() => window.open(r.url!, "_blank", "noopener,noreferrer")}>
                    {i === 0 ? "Open receipt" : `Open receipt ${i + 1}`}
                  </Button>
                ) : null,
              )
            ) : (
              <p className="hb-rcpt-none">No receipt</p>
            )}
          </div>
          <div className="hb-rv-r">
            <dl className="hb-kv">
              <div>
                <dt>Kind</dt>
                <dd>{c.category}</dd>
              </div>
              <div>
                <dt>For</dt>
                <dd>{c.jobLabel ?? "No one job"}</dd>
              </div>
              <div>
                <dt>Paid with</dt>
                <dd>Their own money</dd>
              </div>
              <div>
                <dt>Bought</dt>
                <dd>{dayWords(c.expenseDate)}</dd>
              </div>
              <div>
                <dt>Total</dt>
                <dd>
                  {cents(c.amount)}
                  {c.gst ? `, ${cents(c.gst)} GST` : ""}
                </dd>
              </div>
              {c.fuel ? (
                <div>
                  <dt>Fuel</dt>
                  <dd>Also logged on {c.fuel}</dd>
                </div>
              ) : null}
            </dl>
            {c.description ? (
              <div className="hb-note">
                <span>{c.name} wrote</span>
                {c.description}
              </div>
            ) : null}
            <h3 className="hb-gh">On the day</h3>
            <HowItWent day={day} quiet />
          </div>
        </div>
      </div>
      {foot}
    </>
  );
}
