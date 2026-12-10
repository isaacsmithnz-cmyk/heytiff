"use client";

import Link from "next/link";
import { useContext, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button, IconButton } from "@/components/parts/button";
import { Tray, ViewTabs } from "@/components/parts/tabs";
import { TiffGlyph } from "@/components/notes/tiff-mark";
import { Fade } from "@/components/parts/fade";
import { useTiff } from "@/components/tiff/modal/tiff-context";
import { TaskForm } from "@/components/making/task-form";
import { WindowsContext } from "@/components/records/records-context";
import { openInTab } from "@/components/shell/open-tabs";
import { jobPageHref, quoteHref } from "@/lib/shell/links";
import { markJobChecked } from "@/app/actions/home-dash";
import { askToFillIn } from "@/app/actions/home-ask";
import type { DashRow, HomeDash } from "@/lib/dashboard/home-dash";
import { HomeBook } from "./home-book";
import { ApprovalReview, ApprovalsCard, approvalsOf } from "./home-approvals";
import "./home-dash.css";

/* HOME, THE DASHBOARD (Isaac, 10 December 2026, "Yes, build it" to the
   HeyTiff Home mock, https://claude.ai/artifact/TUJMwUrhpqMa3EoqDZ1Pi5,
   which he'd called "far, far nicer. I think that's your best work").

   His spec (8 December 2026): four figures up top, Quotes waiting, Accepted
   to book, Ready to invoice and Hours to check; the money; one big card of
   the work in tabs, Quotes to do, Jobs to book (Initial | Return), Completed
   and Site visits with no information; Approvals on the right. Then "the
   big hero ones kind of annoying" and "too many charts": the figures are
   plain, the money is one card with one chart, the work is lists.

   Every list shows five, then "N more", which opens the whole list in a
   panel over the page's right; a figure opens its list the same way. Each
   row is a job's number in its colour's box, the client or the suburb, the
   line the phone's list says, and one thing to do. Tiff stands alone at the
   foot (1 December 2026: "include tiff button at the bottom, nothing else
   on nav bar"). Read in lib/dashboard/home-dash.

   QUOTES WON, a tab beside Quotes to do (Isaac, 11 December 2026: "shows
   jobs that we've just won. They must have been a quote first"): won in
   the last 30 days, newest first, Book on one still to book. APPROVALS are
   each opened and looked into before they're decided (components/dashboard/
   home-approvals). */

const SHOW = 5;
const money = (v: number) => `$${Math.round(v).toLocaleString("en-AU")}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const sumOf = (rows: readonly DashRow[]) => rows.reduce((a, r) => a + (r.value ?? 0), 0);
const oldest = (rows: readonly DashRow[]) => rows.reduce((m, r) => Math.max(m, r.days), 0);
const hoursWords = (h: number) => {
  const m = Math.round(h * 60);
  const hh = Math.floor(m / 60), mm = m % 60;
  return hh && mm ? `${hh} h ${mm} m` : hh ? `${hh} h` : `${mm} m`;
};
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dayWords = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  return `${DOW[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
};

type WorkTab = "quotes" | "won" | "book" | "done" | "blank";
type BookTab = "initial" | "returns";
type ListKey = "waiting" | "toQuote" | "won" | "initial" | "returns" | "done" | "blank" | "hours";
type Panel = { list: ListKey } | null;

const LIST_NAMES: Record<ListKey, string> = {
  waiting: "Quotes waiting",
  toQuote: "Quotes to do",
  won: "Quotes won",
  initial: "Accepted to book",
  returns: "Return visits",
  done: "Completed",
  blank: "Site visits with no information",
  hours: "Hours to check",
};

export function HomeDashboard({ dash, money: moneyCard, openTask = null }: { dash: HomeDash; money: ReactNode; openTask?: string | null }) {
  const router = useRouter();
  const tiff = useTiff();
  const windows = useContext(WindowsContext);
  const toast = (words: string, undo?: () => void) => windows?.toast(words, undo);

  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<WorkTab>("quotes");
  const [bookTab, setBookTab] = useState<BookTab>("initial");
  const [booking, setBooking] = useState<DashRow | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [addressed, setAddressed] = useState(openTask);
  const [decided, setDecided] = useState<ReadonlySet<string>>(new Set());
  const [review, setReview] = useState<string | null>(null);
  const [bookedNow, setBookedNow] = useState<ReadonlySet<string>>(new Set());
  const footBtn = useRef<HTMLButtonElement>(null);

  const live = (rows: readonly DashRow[]) => rows.filter((r) => !gone.has(r.key));
  const lists: Record<Exclude<ListKey, "hours">, DashRow[]> = {
    waiting: live(dash.waiting),
    toQuote: live(dash.toQuote),
    won: dash.won,
    initial: live(dash.initial),
    returns: live(dash.returns),
    done: live(dash.done),
    blank: live(dash.blank),
  };
  const ap = dash.approvals;
  const items = approvalsOf(ap, decided);
  const sheets = items.flatMap((a) => (a.kind === "sheet" ? [a] : []));
  const checking = sheets.filter((a) => a.sheet.toCheck > 0);
  const daysToCheck = checking.reduce((n, a) => n + a.sheet.toCheck, 0);
  const reviewing = review ? (items.find((a) => a.key === review) ?? null) : null;

  /* ── the presses ── */
  const openQuote = (r: DashRow) => {
    const href = quoteHref(r.jobUuid);
    openInTab(href, "/dashboard");
    router.push(href);
  };
  const openJob = (r: DashRow) => {
    const href = jobPageHref(r.jobUuid);
    openInTab(href, "/dashboard");
    router.push(href);
  };
  const check = async (r: DashRow) => {
    setBusy(r.key);
    const res = await markJobChecked(r.jobUuid, r.day).catch(() => ({ ok: false as const, error: "That didn't go. Try again." }));
    setBusy(null);
    if (!res.ok) return toast(res.error);
    setGone((g) => new Set(g).add(r.key));
    toast(`${r.number ?? "The job"} checked, going to ServiceM8 as Completed`);
  };
  const ask = async (r: DashRow) => {
    if (!r.staffId) return;
    setBusy(r.key);
    const res = await askToFillIn({ jobUuid: r.jobUuid, staffId: r.staffId, day: r.day }).catch(() => ({ ok: false as const, error: "That didn't go. Try again." }));
    setBusy(null);
    if (!res.ok) return toast(res.error);
    setAsked((a) => new Set(a).add(r.key));
    toast(`Asked ${r.first ?? "them"} to fill in ${r.number ?? "the job"}'s visit on ${dayWords(r.day)}`);
  };
  const book = (r: DashRow) => {
    setPanel(null);
    setReview(null);
    setTab("book");
    setBookTab("initial");
    setBooking(r);
  };
  const openReview = (key: string | null) => {
    setPanel(null);
    setReview((k) => (k === key ? null : key));
  };
  const openPanel = (p: Panel) => {
    setReview(null);
    setPanel(p);
  };

  /* ── a row ── */
  const act = (r: DashRow, list: ListKey): ReactNode => {
    const wait = busy === r.key;
    if (list === "toQuote")
      return (
        <Button kind="quote" size={32} onClick={() => openQuote(r)}>
          Build quote
        </Button>
      );
    if (list === "won")
      return r.toBook && !bookedNow.has(r.jobUuid.toLowerCase()) ? (
        <Button kind="quiet" size={32} onClick={() => book(r)}>
          Book
        </Button>
      ) : (
        <span className="hb-done">{r.done ? "Done" : "Booked"}</span>
      );
    if (list === "waiting")
      return (
        <Button kind="quiet" size={32} onClick={() => openQuote(r)}>
          Open quote
        </Button>
      );
    if (list === "initial" || list === "returns")
      return (
        <Button kind="quiet" size={32} onClick={() => book(r)}>
          Book
        </Button>
      );
    if (list === "done")
      return (
        <Button kind="quiet" size={32} disabled={wait} onClick={() => void check(r)}>
          {wait ? "Checking" : "Mark checked"}
        </Button>
      );
    if (list === "blank")
      return asked.has(r.key) ? (
        <span className="hb-done">Asked</span>
      ) : dash.can.team ? (
        <Button kind="quiet" size={32} disabled={wait} onClick={() => void ask(r)}>
          {wait ? "Asking" : `Ask ${r.first ?? "them"}`}
        </Button>
      ) : null;
    return null;
  };
  const sub = (r: DashRow, list: ListKey) => {
    const late = r.tone === "late" ? "hb-late" : r.tone === "getting" ? "hb-look" : undefined;
    const extra = list === "initial" && r.hours ? `, ${hoursWords(r.hours)} of quoted labour` : "";
    const age = list === "waiting" || list === "initial" || list === "toQuote" ? (r.days > 0 ? `, ${plural(r.days, "day")}` : ", today") : "";
    return (
      <>
        {r.sub}
        {age ? <span className={late}>{age}</span> : null}
        {extra}
      </>
    );
  };
  const row = (r: DashRow, list: ListKey) => (
    <li key={r.key} className={`hb-row hb-jc--${r.hue}`}>
      <Link href={jobPageHref(r.jobUuid)} className="hb-row-job" onClick={(e) => (e.preventDefault(), openJob(r))}>
        <span className="hb-jn">{r.number ?? "Job"}</span>
        <span className="hb-rw">
          <Fade className="hb-rt">{r.title}</Fade>
          <span className="hb-rs">{sub(r, list)}</span>
        </span>
      </Link>
      <span className="hb-act">{act(r, list)}</span>
    </li>
  );
  const listOf = (rows: readonly DashRow[], list: ListKey, empty: string) =>
    rows.length ? (
      <>
        <ul className="hb-list">{rows.slice(0, SHOW).map((r) => row(r, list))}</ul>
        {rows.length > SHOW ? (
          <button type="button" className="hb-more" onClick={() => openPanel({ list })}>
            {rows.length - SHOW} more
          </button>
        ) : null}
      </>
    ) : (
      <p className="hb-empty">{empty}</p>
    );

  /* ── the four figures ── */
  const fig = (key: ListKey, label: string, value: string, line: string, look: boolean) => (
    <button type="button" key={key} className={panel?.list === key ? "hb-fig hb-fig--on" : "hb-fig"} onClick={() => openPanel(panel?.list === key ? null : { list: key })}>
      <span className="hb-fig-l">{label}</span>
      <span className="hb-fig-v">{value}</span>
      <span className={look ? "hb-fig-d hb-look" : "hb-fig-d"}>{line}</span>
    </button>
  );
  const countLine = (rows: readonly DashRow[], one: string, many?: string) =>
    rows.length ? `${plural(rows.length, one, many)}${oldest(rows) > 0 ? `, oldest ${plural(oldest(rows), "day")}` : ""}` : "Nothing waiting";
  /* Quotes waiting says how many to chase, the Jobs page's Follow up again
     and Going cold, not the oldest's age: the Jobs page keeps a quote sent
     long ago as waiting while there's been word on it since (quote 543,
     sent July 2024, read "oldest 864 days" on 10 December 2026) */
  const chase = lists.waiting.filter((r) => r.tone === "late").length;
  const chaseLine = lists.waiting.length ? `${plural(lists.waiting.length, "quote")}${chase ? `, ${chase} to chase` : ""}` : "Nothing waiting";
  const labour = lists.initial.reduce((a, r) => a + (r.hours ?? 0), 0);
  const figures = [
    fig("waiting", "Quotes waiting", dash.can.money && sumOf(lists.waiting) > 0 ? money(sumOf(lists.waiting)) : plural(lists.waiting.length, "quote"), chaseLine, chase > 0),
    fig(
      "initial",
      "Accepted to book",
      dash.can.money && sumOf(lists.initial) > 0 ? money(sumOf(lists.initial)) : plural(lists.initial.length, "job"),
      lists.initial.length ? `${plural(lists.initial.length, "job")}${labour ? `, ${hoursWords(labour)} of labour` : ""}` : "Nothing waiting",
      oldest(lists.initial) > 7
    ),
    fig("done", "Ready to invoice", dash.can.money && sumOf(lists.done) > 0 ? money(sumOf(lists.done)) : plural(lists.done.length, "job"), countLine(lists.done, "job"), oldest(lists.done) > 14),
    ...(ap
      ? [
          fig(
            "hours",
            "Hours to check",
            plural(daysToCheck, "day"),
            daysToCheck ? `On ${plural(checking.length, "timesheet")}` : "Nothing to check",
            daysToCheck > 0
          ),
        ]
      : []),
  ];

  /* ── approvals: each opened and looked into (home-approvals) ── */
  const timesheets = (period: string) => `/dashboard/team?view=timesheets&period=${encodeURIComponent(period)}`;
  const openHref = (href: string) => {
    openInTab(href, "/dashboard");
    router.push(href);
  };
  const approvals = ap ? <ApprovalsCard items={items} open={review} onOpen={openReview} /> : null;
  const checkRows = checking.map((a) => (
    <li key={a.key} className="hb-ap-li">
      <button type="button" className="hb-ap-row" onClick={() => openReview(a.key)}>
        <span className="hb-rw">
          <span className="hb-rt">{a.sheet.name}</span>
          <span className="hb-rs">
            {a.sheet.days
              .filter((d) => d.checks.length)
              .map((d) => `${dayWords(d.date)}, ${d.checks[0].charAt(0).toLowerCase()}${d.checks[0].slice(1)}`)
              .join("; ")}
          </span>
        </span>
        <span className="hb-st hb-look">{plural(a.sheet.toCheck, "day")} to check</span>
      </button>
    </li>
  ));

  /* ── the work card ── */
  const lateIn = (rows: readonly DashRow[]) => (rows.some((r) => r.tone === "late") ? ("look" as const) : undefined);
  const tabs = [
    { key: "quotes", label: "Quotes to do", tone: lateIn(lists.toQuote) },
    { key: "won", label: "Quotes won" },
    { key: "book", label: "Jobs to book", tone: lateIn([...lists.initial, ...lists.returns]) },
    { key: "done", label: "Completed", tone: lateIn(lists.done) },
    { key: "blank", label: "Site visits with no information" },
  ];
  const bookRows = bookTab === "initial" ? lists.initial : lists.returns;
  const work = (
    <section className="hb-card hb-work" aria-label="The work">
      <div className="hb-w-head">
        <ViewTabs
          items={tabs}
          current={tab}
          onGo={(k) => {
            setTab(k as WorkTab);
            setBooking(null);
          }}
          ariaLabel="The work"
          idPrefix="hb-tab"
          panelPrefix="hb-panel"
        />
        <span className="hb-sp" />
        {tab === "book" && !booking ? (
          <Tray
            options={[
              { value: "initial", label: "Initial bookings" },
              { value: "returns", label: "Return visits" },
            ]}
            value={bookTab}
            onChange={(v) => setBookTab(v as BookTab)}
            ariaLabel="Which bookings"
          />
        ) : null}
      </div>
      <div className="hb-w-body" role="tabpanel" id={`hb-panel-${tab}`} aria-labelledby={`hb-tab-${tab}`}>
        {tab === "book" && booking ? (
          <HomeBook
            job={booking}
            kind={bookTab}
            onCancel={() => setBooking(null)}
            onBooked={(words, undo) => {
              const r = booking;
              /* booked from Quotes won or Accepted to book, it's booked in both */
              const keys = [r.key, ...dash.initial.filter((i) => i.jobUuid.toLowerCase() === r.jobUuid.toLowerCase()).map((i) => i.key)];
              const job = r.jobUuid.toLowerCase();
              setGone((g) => new Set([...g, ...keys]));
              setBookedNow((b) => new Set(b).add(job));
              setBooking(null);
              toast(words, undo ? () => void undo().then((ok) => {
                if (!ok) return;
                setGone((g) => new Set([...g].filter((k) => !keys.includes(k))));
                setBookedNow((b) => new Set([...b].filter((k) => k !== job)));
              }) : undefined);
            }}
          />
        ) : tab === "quotes" ? (
          listOf(lists.toQuote, "toQuote", "Nothing to quote now.")
        ) : tab === "won" ? (
          listOf(lists.won, "won", "No quote won in the last 30 days.")
        ) : tab === "book" ? (
          listOf(bookRows, bookTab, "Everything here is booked.")
        ) : tab === "done" ? (
          listOf(lists.done, "done", "Nothing finished waiting on a check.")
        ) : (
          listOf(lists.blank, "blank", "Every visit in the last two weeks left its notes, photos and outcome.")
        )}
      </div>
    </section>
  );

  /* ── the panel: a whole list ── */
  const panelList = panel?.list;
  const panelRows = panelList && panelList !== "hours" ? lists[panelList] : null;
  const panelHead =
    panelList === "hours"
      ? `${plural(daysToCheck, "day")} on ${plural(checking.length, "timesheet")}`
      : panelRows
        ? `${plural(panelRows.length, panelList === "waiting" || panelList === "toQuote" || panelList === "won" ? "quote" : panelList === "blank" ? "visit" : "job")}${dash.can.money && sumOf(panelRows) ? `, ${money(sumOf(panelRows))}` : ""}, ${panelList === "won" ? "newest" : "oldest"} first`
        : "";

  return (
    <div className="page hb-page">
      <div className="hb-wrap">
        <div className="hb-grid">
          <div className="hb-left">
            <div className="hb-title">
              <h1>Today</h1>
              {dash.birthdays.length ? <span>{dash.birthdays.join(", ")}</span> : null}
            </div>
            <div className="hb-figs">{figures}</div>
            {dash.can.finance ? moneyCard : null}
            {work}
          </div>
          {approvals}
        </div>
      </div>
      {panel ? (
        <div className="hb-card hb-panel" role="dialog" aria-label={LIST_NAMES[panel.list]}>
          <div className="hb-ph">
            <div>
              <h2>{LIST_NAMES[panel.list]}</h2>
              <p className="hb-rs">{panelHead}</p>
            </div>
            <span className="hb-sp" />
            <IconButton glyph="close" label="Close" size={32} onClick={() => openPanel(null)} />
          </div>
          <div className="hb-pb">
            {panelList === "hours" ? (
              checkRows.length ? <ul className="hb-list">{checkRows}</ul> : <p className="hb-empty">Nothing to check.</p>
            ) : panelRows && panelRows.length ? (
              <ul className="hb-list">{[...panelRows].sort((a, b) => (panel.list === "won" ? a.days - b.days : b.days - a.days)).map((r) => row(r, panel.list))}</ul>
            ) : (
              <p className="hb-empty">Nothing here now.</p>
            )}
          </div>
        </div>
      ) : null}
      {reviewing ? (
        <ApprovalReview
          item={reviewing}
          items={items}
          timesheetHref={timesheets}
          onStep={(key) => setReview(key)}
          onClose={() => setReview(null)}
          onDecided={(key) => {
            setDecided((d) => new Set(d).add(key));
            setReview(null);
          }}
          onUndone={(key) => setDecided((d) => new Set([...d].filter((k) => k !== key)))}
          onOpenJob={(jobUuid) => openHref(jobPageHref(jobUuid))}
          onOpenHref={openHref}
          toast={(words, undo) => windows?.toast(words, undo)}
        />
      ) : null}
      <div className="hb-foot">
        <svg className="hb-bump" width="132" height="19" viewBox="0 0 132 19" aria-hidden="true">
          <path d="M 0 19 C 30.36 19 36.96 1 66 1 C 95.04 1 101.64 19 132 19 Z" className="hb-bump-fill" />
          <path d="M 0 18.5 C 30.36 18.5 36.96 0.5 66 0.5 C 95.04 0.5 101.64 18.5 132 18.5" className="hb-bump-line" />
        </svg>
        <button
          type="button"
          ref={footBtn}
          className="hb-tiff"
          aria-label="Talk to Tiff"
          onClick={(e) => {
            if (footBtn.current) tiff.open({ from: footBtn.current, id: "hb-tiff", keyboard: e.detail === 0 });
          }}
        >
          <TiffGlyph size={48} working={tiff.isOpen && tiff.openedBy === "hb-tiff"} />
        </button>
      </div>
      {addressed && (
        <TaskForm
          taskId={addressed}
          onClose={() => {
            setAddressed(null);
            router.replace("/dashboard", { scroll: false });
          }}
          onChanged={() => router.refresh()}
        />
      )}
    </div>
  );
}
