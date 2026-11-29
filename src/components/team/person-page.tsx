"use client";

import { useContext, useEffect, useRef, useState, useTransition, type CSSProperties } from "react";
import { Icon } from "@/components/shell/icon";
import { useFitHeight } from "@/components/jobs/use-fit-height";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/parts/button";
import { Chooser } from "@/components/parts/chooser";
import { ConfirmDialog } from "@/components/parts/dialog";
import { Field, TextInput } from "@/components/parts/field";
import { Fade } from "@/components/parts/fade";
import { Menu, type MenuItem } from "@/components/parts/menu";
import type { WorksAs } from "@/lib/schedule/who-works";
import { Dot, StateWord } from "@/components/parts/state";
import { SectionTabs, type TabItem } from "@/components/parts/tabs";
import { TimeField } from "@/components/parts/time-field";
import { WindowsContext } from "@/components/records/records-context";
import { PhotoBadge } from "@/components/profile/photo-badge";
import { PersonalCard, type PersonalPart } from "@/components/profile/personal-card";
import { GroupIcon } from "@/components/profile/section-card";
import { EmergencyCard } from "@/components/profile/emergency-card";
import { ComplianceCard } from "@/components/profile/compliance-card";
import { QualificationsCard } from "@/components/profile/qualifications-card";
import { WorkRightsCard } from "@/components/profile/workrights-card";
import { WorkRightsModal } from "@/components/profile/work-rights-modal";
import { SignatureCard } from "@/components/profile/signature-card";
import { PayrollCard } from "@/components/profile/payroll-card";
import { PermissionsCard } from "@/components/profile/permissions-card";
import { NotesCard } from "@/components/profile/notes-card";
import type { AssignedVehicle, PayFields, PermissionsCtx, ProfileActions, ProfileHeader } from "@/components/profile/types";
import { PersonForm } from "@/components/team/person-form";
import { PersonActivity } from "@/components/team/person-activity";
import type { PersonActivity as Activity } from "@/lib/team/person-activity";
import { RegularDaysOffForm } from "@/components/making/regular-days-off-form";
import { saveStaffSection } from "@/app/actions/staff";
import { deleteStaffCard } from "@/app/actions/members";
import { saveMyHours } from "@/app/actions/timepay";
import { setScheduleCapacity } from "@/app/actions/workboard";
import { setLeaveBalance } from "@/app/actions/leave";
import { staffHref, vehiclePageHref } from "@/lib/shell/links";
import { fmtAuWeekdayDateLong } from "@/lib/au-dates";
import { fmtDay } from "@/lib/format/day";
import { profileCompleteness } from "@/lib/staff/completeness";
import { licenceStatus } from "@/lib/staff/licence";
import { checkState, currentCheck } from "@/lib/staff/work-rights-records";
import type { Hue, Tone } from "@/components/parts/state";
import { ruleWords, type RegularDayOff } from "@/lib/team/regular-days-off";
import { LEAVE_LABEL, type BalanceKind, type BalanceSource, type LeaveKind, type LeaveStatus } from "@/lib/timepay/leave";
import type { StaffLicence } from "@/lib/staff/types";
import type { StaffProfile } from "@/lib/staff/profile";
import type { StaffLicenceRecord } from "@/lib/staff/licence-records";
import type { WorkRightsRecord } from "@/lib/staff/work-rights-records";
import type { StoredDocument } from "@/lib/documents/query";

/* TEAM, A PERSON (v2; Isaac's mock BH6voDn1axdk96JZCCUSTf, 20 October).
   The head: their photo or initials, the name, one line (what they do, how
   long they've been with you) and their state, with Actions on the right.
   Then section tabs (rule 31), no counts: a tab with something to look at
   has its word in amber, red when something is wrong.

     Overview       IN THE JOB PAGE'S DRESS (Isaac, 26 November 2026: "Take
                    job card styling and apply it to staff profile mock", then
                    "1" for the person's own feed and "1" for purple): the
                    head is a white card on the job page's grey, and the tab
                    is its two cards. Details on the grey head: Contact, In
                    an emergency, Employment, one row each for licences, work
                    rights, the vehicle, the week and leave, then Name,
                    Uniform and Notes about them. Beside it Activity on a
                    purple head (person-activity.tsx): their week in four
                    figures, then what they did, day by day.
     Hours & leave  Normal week, Leave, Regular days off
     Papers         Licences and tickets, Work rights, Qualifications,
                    Signature (yours only)
     Pay            with `financials` only, hidden until Show pay
     Access         the role and the switches, by the places they open

   Every group has its icon in its colour (Isaac's ruling, design.md) and
   its own Edit that opens its form in place: the staff card's own edit
   cycle (SectionCard: the draft is the mode, a save keeps you where you
   are, a refused save keeps what you typed and marks the field).

   Actions (rule 53): Invite to join on a card nobody has claimed, Copy the
   link, Print, then what ends it: Deactivate (or Reactivate), and Delete for
   a card nothing on the records points at. Each that ends something asks. */

export type WeekFacts = {
  start: string;
  end: string;
  /** Mon 0 … Sun 6 */
  days: number[];
  perDay: number | null;
  breakMinutes: number;
  breakPaid: boolean;
  weekHours: number | null;
  /** their own hours, not the workspace's */
  ownHours: boolean;
  ownDays: boolean;
};

type BalanceCell = { available: number; balanceHours: number; asAt: string; source: BalanceSource } | null;

export type PersonLeave = {
  annual: BalanceCell;
  personal: BalanceCell;
  coming: { id: string; kind: LeaveKind; startDate: string; endDate: string; hours: number; status: LeaveStatus }[];
};

export type PersonPageData = {
  header: ProfileHeader & { userId: string | null; importedFrom: string | null; isMaster: boolean };
  profile: StaffProfile | null;
  licences: StaffLicence[];
  licenceTerms: Record<string, StaffLicenceRecord[]>;
  licenceDocuments: Record<string, StoredDocument[]>;
  workRightsChecks: WorkRightsRecord[];
  workRightsDocuments: StoredDocument[];
  vehicle: AssignedVehicle | null;
  today: string;
  warnDays: number;
  org: string | null;
  orgState: string | null;
  aliases: string[];
  addressLookup: boolean;
  isSelf: boolean;
  /** present only with `financials` */
  payroll: PayFields | null;
  rosteredWeek: number | null;
  permissions: PermissionsCtx;
  /** null on your own page: notes are written about someone */
  notes: { notes: string | null } | null;
  week: WeekFacts;
  /** the Schedule's crew row, read with `workboard`; null when not linked.
      `works` is what their Status and Employment type make them there. */
  crew: { staffUuid: string; included: boolean; dailyMinutes: number; works: WorksAs } | null;
  canManageCrew: boolean;
  linkedToSm8: boolean;
  /** the reader has `workboard`, so the crew row is theirs to read */
  showCrew: boolean;
  /** present only with `timepay_all` */
  leave: PersonLeave | null;
  /** `team`, setLeaveBalance's gate */
  canSetBalances: boolean;
  regularDaysOff: RegularDayOff[];
  /** the Overview's feed: what they did, day by day, and their week */
  activity: Activity;
  deletable: boolean;
  inviteRoles: string[];
  /** `?tab=`: the tab to open on */
  initialTab?: string;
  /** `?sec=`: Home's doors name a group; it opens the tab it's on */
  initialSec?: string;
};

const DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const hrs = (n: number) => (Math.round(n * 10) / 10).toString();
const clock = (t: string) => t.toLowerCase();
const firstOf = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** The Personal card's four parts on the Overview, each a group with its mark. */
const PARTS: [PersonalPart, string, [string, Hue]][] = [
  ["name", "Name", ["user", "purple"]],
  ["contact", "Contact", ["phone", "green"]],
  ["employment", "Employment", ["briefcase", "yellow"]],
  ["uniform", "Uniform", ["shirt", "pink"]],
];

/** A group's head: its title, and its one door. */
function Head({ name, children, icon }: { name: string; icon?: [string, Hue]; children?: React.ReactNode }) {
  return (
    <div className="pdlh jump">
      <span>
        {icon && <GroupIcon name={icon[0]} hue={icon[1]} />}
        {name}
      </span>
      {children && <span className="acts">{children}</span>}
    </div>
  );
}

function Door({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button className="jumpb" type="button" onClick={onClick}>
      {children}
    </button>
  );
}

/* ── Normal week ── */

function NormalWeek({
  week,
  isSelf,
  crew,
  canManageCrew,
  linked,
  showCrew,
  name,
}: {
  week: WeekFacts;
  isSelf: boolean;
  crew: PersonPageData["crew"];
  canManageCrew: boolean;
  linked: boolean;
  showCrew: boolean;
  name: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [start, setStart] = useState(week.start);
  const [end, setEnd] = useState(week.end);
  const [days, setDays] = useState<number[]>(week.days);
  const [busy, startSave] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [daily, setDaily] = useState(crew?.dailyMinutes ?? 480);

  const save = (s: string | null, e: string | null, d: number[] | null) => {
    setError(null);
    startSave(async () => {
      const res = await saveMyHours(s, e, d);
      if (!res.ok) return setError(res.error);
      setEditing(false);
      router.refresh();
    });
  };

  /* The hours a day save themselves (rule 32). Only this person's row is
     written; the action takes the crew editor's own shape and gate. */
  const saveCrew = (included: boolean, dailyMinutes: number) => {
    if (!crew) return;
    const was = { dailyMinutes: daily };
    setDaily(dailyMinutes);
    setError(null);
    startSave(async () => {
      const res = await setScheduleCapacity([{ staffUuid: crew.staffUuid, included, dailyMinutes }]);
      if (res.ok) return router.refresh();
      setDaily(was.dailyMinutes);
      setError(res.error);
    });
  };

  const line = [
    `${clock(week.start)} to ${clock(week.end)}`,
    week.breakMinutes > 0 ? `${week.breakMinutes} minute ${week.breakPaid ? "paid" : "unpaid"} break` : null,
    week.weekHours != null ? `${hrs(week.weekHours)} hours` : null,
  ]
    .filter(Boolean)
    .join(", ");

  const dailyOptions = Array.from({ length: 24 }, (_, i) => (i + 1) * 30).map((m) => ({
    value: String(m),
    label: `${hrs(m / 60)} hours a day`,
  }));

  return (
    <section className="pdlcard psec-group tm2-week" aria-label="Normal week">
      <Head name="Normal week" icon={["clock", "purple"]}>{isSelf && !editing && <Door onClick={() => setEditing(true)}>Edit hours</Door>}</Head>
      {editing ? (
        <div className="tm2-weekform">
          <div className="tm2-weekclocks">
            <Field label="Start">
              <TimeField value={start} onChange={setStart} label="Start" disabled={busy} />
            </Field>
            <Field label="Finish">
              <TimeField value={end} onChange={setEnd} label="Finish" disabled={busy} />
            </Field>
          </div>
          <div className="tm2-dows" role="group" aria-label="Days I normally work">
            {DAY_SHORT.map((d, i) => (
              <button
                key={d}
                type="button"
                className="tm2-dow"
                aria-label={DAY_LONG[i]}
                aria-pressed={days.includes(i)}
                disabled={busy}
                onClick={() => setDays((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i].sort()))}
              >
                {d}
              </button>
            ))}
          </div>
          <div className="tm2-formacts">
            {(week.ownHours || week.ownDays) && (
              <Button kind="quiet" disabled={busy} onClick={() => save(null, null, null)}>
                Use the workspace&apos;s hours
              </Button>
            )}
            <Button kind="second" disabled={busy} onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button kind="main" disabled={busy} onClick={() => save(start, end, days)}>
              {busy ? "Saving the hours" : "Save hours"}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <dl className="tm2-days">
            {DAY_SHORT.map((d, i) => (
              <div key={d} className="tm2-day">
                <dt>{d}</dt>
                <dd>{week.days.includes(i) && week.perDay != null ? hrs(week.perDay) : week.days.includes(i) ? "On" : ""}</dd>
              </div>
            ))}
          </dl>
          <p className="tm2-sub">
            {line}
            {!week.ownHours && !week.ownDays ? ", the workspace's hours" : ""}
          </p>
        </>
      )}
      {/* WHETHER THEY COUNT IS WHAT THEY ARE (Isaac, 29 November 2026: "fix it
          so one setting fixes all, including timesheets"): Status and
          Employment type, under Details, say it for the Schedule as they do
          for the timesheet; here it's said, with the hours a day they count for */}
      {showCrew &&
        (crew ? (
          crew.works.kind !== "team" ? (
            <p className="tm2-sub">
              {crew.works.kind === "gone"
                ? "Inactive: not on the Schedule or counted toward a day, and no timesheet."
                : "Only on the Schedule on a day they're booked, and not counted toward a day: a casual or a subcontractor isn't expected."}
            </p>
          ) : (
          <div className="tm2-crew">
            <span className="tm2-sub">{crew.works.days.length === 0 ? "On the Schedule only on a day they're booked: no set days." : "On the Schedule and counted toward the day, on their working days"}</span>
            {canManageCrew ? (
              <Chooser
                aria-label={`Hours a day ${name} counts for`}
                className="tm2-dailych"
                size={32}
                options={dailyOptions}
                value={String(daily)}
                disabled={busy}
                onChange={(v) => saveCrew(true, Number(v))}
              />
            ) : (
              <span className="tm2-sub">{hrs(daily / 60)} hours a day</span>
            )}
          </div>
          )
        ) : (
          !linked && <p className="tm2-sub">Not linked to anyone in ServiceM8, so the Schedule can&apos;t count them yet.</p>
        ))}
      {error && (
        <p className="tm2-err" role="alert">
          <Dot hue="red" />
          {error}
        </p>
      )}
    </section>
  );
}

/* ── Regular days off ── */

function RegularDaysOff({ rules, staffId, name, today }: { rules: RegularDayOff[]; staffId: string; name: string; today: string }) {
  const [open, setOpen] = useState(false);
  const live = rules.filter((r) => !r.toDate || r.toDate >= today);
  return (
    <section className="pdlcard psec-group" aria-label="Regular days off">
      <Head name="Regular days off" icon={["calendar", "pink"]}>
        <Door onClick={() => setOpen(true)}>{live.length ? "Edit days off" : "Add days off"}</Door>
      </Head>
      {live.length === 0 ? (
        <p className="tm2-none">No regular days off</p>
      ) : (
        <dl className="pdl">
          {live.map((r) => (
            <div key={r.id} className="pdrow">
              <dt>{r.reason}</dt>
              <dd>
                <span className="pdv sm">{ruleWords(r)}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {open && <RegularDaysOffForm staffProfileId={staffId} name={name} today={today} onClose={() => setOpen(false)} />}
    </section>
  );
}

/* ── Leave ── */

const BALANCE_KINDS: readonly BalanceKind[] = ["annual", "personal"];
const KIND_WORD: Record<BalanceKind, string> = { annual: "Annual", personal: "Personal" };

function Leave({ leave, staffId, canSet }: { leave: PersonLeave; staffId: string; canSet: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<BalanceKind, string>>({ annual: "", personal: "" });
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const open = () => {
    setError(null);
    setDraft({
      annual: leave.annual ? String(leave.annual.balanceHours) : "",
      personal: leave.personal ? String(leave.personal.balanceHours) : "",
    });
    setEditing(true);
  };

  /* Editing replaces the ENTITLEMENT, as the team Leave view's does; the app
     keeps netting live bookings off it, so "available" is never written back. */
  const save = () => {
    setError(null);
    start(async () => {
      for (const kind of BALANCE_KINDS) {
        const typed = draft[kind].trim();
        const was = leave[kind]?.balanceHours;
        if (typed === "" || Number(typed) === was) continue;
        const res = await setLeaveBalance({ staffProfileId: staffId, kind, balanceHours: Number(typed) });
        if (!res.ok) return setError(res.error);
      }
      setEditing(false);
      router.refresh();
    });
  };

  const valid = BALANCE_KINDS.every((k) => draft[k].trim() === "" || Number(draft[k]) >= 0);

  return (
    <section className="pdlcard psec-group" aria-label="Leave">
      <Head name="Leave" icon={["sun", "yellow"]}>{canSet && !editing && <Door onClick={open}>Edit balances</Door>}</Head>
      {editing ? (
        <div className="tm2-weekform">
          {BALANCE_KINDS.map((k) => (
            <Field key={k} label={`${KIND_WORD[k]} entitlement, in hours`}>
              <TextInput type="number" min={0} step={0.5} value={draft[k]} disabled={busy} onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))} />
            </Field>
          ))}
          <div className="tm2-formacts">
            <Button kind="second" disabled={busy} onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button kind="main" disabled={busy || !valid} onClick={save}>
              {busy ? "Saving the balances" : "Save balances"}
            </Button>
          </div>
        </div>
      ) : (
        <dl className="pdl">
          {BALANCE_KINDS.map((k) => {
            const c = leave[k];
            return (
              <div key={k} className="pdrow">
                <dt>{KIND_WORD[k]}</dt>
                <dd>
                  {c ? (
                    <>
                      <span className="pdv sm">{hrs(c.available)} hours</span>
                      {c.available !== c.balanceHours && <span className="pdsub">of {hrs(c.balanceHours)}, the rest booked</span>}
                    </>
                  ) : (
                    <span className="pdnone">Not set</span>
                  )}
                </dd>
              </div>
            );
          })}
          <div className="pdrow">
            <dt>Coming up</dt>
            <dd>
              {leave.coming.length === 0 ? (
                <span className="pdnone">Nothing booked</span>
              ) : (
                leave.coming.map((r) => (
                  <span key={r.id} className="pdv sm tm2-leave">
                    {fmtAuWeekdayDateLong(r.startDate)}
                    {r.endDate !== r.startDate ? ` to ${fmtAuWeekdayDateLong(r.endDate)}` : ""}, {LEAVE_LABEL[r.kind].toLowerCase()},{" "}
                    {r.status === "approved" ? "approved" : "waiting for a decision"}
                  </span>
                ))
              )}
            </dd>
          </div>
        </dl>
      )}
      {error && (
        <p className="tm2-err" role="alert">
          <Dot hue="red" />
          {error}
        </p>
      )}
    </section>
  );
}

/* ── the tabs ── */

type TabKey = "overview" | "hours" | "papers" | "pay" | "access";
const TAB_KEYS: readonly TabKey[] = ["overview", "hours", "papers", "pay", "access"];
/** Home's doors name a group (`?sec=`); each opens the tab it's on. */
const SEC_TAB: Record<string, TabKey> = {
  personal: "overview",
  emergency: "overview",
  notes: "overview",
  licences: "papers",
  workrights: "papers",
  pay: "pay",
  permissions: "access",
};

const worse = (a: Tone | null, b: Tone | null): Tone | null => (a === "wrong" || b === "wrong" ? "wrong" : a === "look" || b === "look" ? "look" : null);
const tabTone = (t: Tone | null): TabItem["tone"] => (t === "wrong" ? "wrong" : t === "look" ? "look" : undefined);

/** Where the licences stand: the worst of them, and the words for the row. */
function licencesFact(licences: StaffLicence[], today: string, warnDays: number) {
  const states = licences.map((l) => ({ l, st: licenceStatus(l.expiryDate, today, warnDays).tone }));
  const expired = states.filter((x) => x.st === "bad").length;
  const running = states.filter((x) => x.st === "warn").length;
  const next = licences
    .filter((l) => l.expiryDate && l.expiryDate >= today)
    .sort((a, b) => (a.expiryDate ?? "").localeCompare(b.expiryDate ?? ""))[0];
  const tone: Tone | null = expired ? "wrong" : running ? "look" : null;
  const value =
    licences.length === 0
      ? "None yet"
      : expired
        ? `${expired} expired`
        : running
          ? `${running} running out`
          : `${licences.length} current`;
  return { tone, word: (licences.length ? (tone ?? "good") : "info") as Tone, value, sub: next ? `Next: ${next.typeName}, ${fmtDay(next.expiryDate!)}` : null };
}

/** Where the right to work stands: the check in force, else the card's own status. */
function workRightsFact(data: PersonPageData) {
  const check = currentCheck(data.workRightsChecks);
  const status = check?.status ?? data.profile?.work_rights_status ?? null;
  const st = check ? checkState(check, data.today, data.warnDays) : status ? "forever" : "none";
  const tone: Tone | null = st === "bad" ? "wrong" : st === "warn" || st === "none" ? "look" : null;
  return {
    tone,
    word: (tone ?? "good") as Tone,
    value: status ?? "Not recorded",
    sub: check ? `Checked ${fmtDay(check.checkedOn)}` : null,
  };
}

/** "Mon to Fri", or the days named when they don't run together. */
function daysWord(days: number[]): string {
  const d = [...days].sort((a, b) => a - b);
  if (d.length === 0) return "No days";
  const run = d.every((x, i) => i === 0 || x === d[i - 1]! + 1);
  return run && d.length > 2 ? `${DAY_SHORT[d[0]!]} to ${DAY_SHORT[d[d.length - 1]!]}` : d.map((x) => DAY_SHORT[x]).join(", ");
}

/** One row beside the Overview: its mark, what it is, where it stands. */
function Fact({
  icon,
  label,
  tone,
  value,
  sub,
  action,
}: {
  icon: [string, Hue];
  label: string;
  /** a state word: its dot and colour; left out, the value is plain */
  tone?: Tone;
  value: React.ReactNode;
  sub?: string | null;
  action?: React.ReactNode;
}) {
  return (
    <li className="tm2-fact">
      <GroupIcon name={icon[0]} hue={icon[1]} />
      <span className="tm2-fact-k">{label}</span>
      <span className="tm2-fact-v">
        {tone ? <StateWord tone={tone}>{value}</StateWord> : <span className="tm2-fact-w">{value}</span>}
        {sub && <span className="tm2-sub">{sub}</span>}
      </span>
      {action}
    </li>
  );
}

/** One of the Personal card's parts on the Overview, a group with its mark. */
function PersonalPart({ part, data, actions }: { part: PersonalPart; data: PersonPageData; actions: ProfileActions }) {
  const [, title, icon] = PARTS.find(([p]) => p === part)!;
  return (
    <PersonalCard
      only={part}
      group={{ title, lead: <GroupIcon name={icon[0]} hue={icon[1]} /> }}
      profile={data.profile}
      mode="admin"
      email={data.header.email}
      addressLookup={data.addressLookup}
      today={data.today}
      orgState={data.orgState}
      aliases={data.aliases}
      onSaveAliases={part === "name" ? actions.onSaveAliases : undefined}
      onSave={actions.onSave}
    />
  );
}

/* ── the page ── */

export function PersonPage({ data, actions }: { data: PersonPageData; actions: ProfileActions }) {
  const router = useRouter();
  const host = useContext(WindowsContext);
  const { header, profile, isSelf } = data;
  const actRef = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState(false);
  const [asking, setAsking] = useState<null | "deactivate" | "delete">(null);
  const [inviting, setInviting] = useState(false);
  const [checksOpen, setChecksOpen] = useState(false);
  const [payShown, setPayShown] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const hasPay = !!data.payroll;
  const [tab, setTab] = useState<TabKey>(() => {
    const want = (TAB_KEYS as readonly string[]).includes(data.initialTab ?? "") ? (data.initialTab as TabKey) : (data.initialSec && SEC_TAB[data.initialSec]) || "overview";
    return want === "pay" && !hasPay ? "overview" : want;
  });
  /* The Overview's two cards fit the screen and scroll inside, as a job's do */
  const [fitRef, fitH] = useFitHeight<HTMLDivElement>(undefined, tab);

  /* A door that names a group (`?sec=licences`, `?sec=workrights`: Home's
     list) opens its tab and brings the group into view. */
  useEffect(() => {
    if (!data.initialSec) return;
    const el = document.getElementById(`tm2-sec-${data.initialSec}`);
    if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "start" });
  }, [data.initialSec]);

  const active = header.status === "Active";
  const unclaimed = !header.userId;
  const canInvite = unclaimed && data.inviteRoles.length > 0;

  const run = (action: () => Promise<{ ok: boolean; error?: string }>, done: () => void) => {
    setError(null);
    start(async () => {
      const res = await action();
      if (!res.ok) return setError(res.error ?? "That didn't work.");
      done();
    });
  };

  const items: MenuItem[] = [
    ...(canInvite ? [{ key: "invite", label: "Invite to join" }] : []),
    { key: "copy", label: "Copy the link" },
    { key: "print", label: "Print" },
    ...(active ? [] : [{ key: "reactivate", label: "Reactivate", disabled: busy }]),
    ...(active ? [{ key: "deactivate", label: "Deactivate", danger: true, disabled: busy }] : []),
    ...(data.deletable ? [{ key: "delete", label: "Delete the card", danger: true, disabled: busy }] : []),
  ];

  const onAction = (key: string) => {
    if (key === "invite") setInviting(true);
    else if (key === "copy")
      void navigator.clipboard
        .writeText(`${window.location.origin}${staffHref(header.id)}`)
        .then(() => host?.toast("Link copied"))
        .catch(() => setError("The link couldn't be copied. Your browser may not allow it here."));
    else if (key === "print") window.print();
    /* One press: putting someone back is the undo, and an undo that asks
       twice is a worse undo. */ else if (key === "reactivate")
      run(
        () => saveStaffSection(header.id, "personal", { status: "Active" }),
        () => {
          host?.toast(`${header.name} is back on the team`);
          router.refresh();
        },
      );
    else if (key === "deactivate" || key === "delete") setAsking(key);
  };

  const role = header.role && header.role !== "—" ? header.role : null;
  const since = header.started !== "—" ? `with you since ${header.started}` : null;
  const line = [role, since].filter(Boolean).join(", ");
  const first = firstOf(header.nickname || header.name);

  const lic = licencesFact(data.licences, data.today, data.warnDays);
  const rights = workRightsFact(data);
  const missing = profileCompleteness(profile).sectionsMissing;
  const leaveSet = !!data.leave?.annual && !!data.leave?.personal;
  const car = data.vehicle?.vehicle ?? null;
  const nextService = car
    ? car.serviceIntervalKm
      ? `service at ${(car.lastServiceOdo + car.serviceIntervalKm).toLocaleString("en-AU")} km`
      : car.serviceDays != null
        ? car.serviceDays < 0
          ? "service overdue"
          : `service in ${car.serviceDays} days`
        : null
    : null;
  const tabs: TabItem[] = [
    { key: "overview", label: "Overview", tone: missing.has("personal") || missing.has("emergency") ? "look" : undefined },
    { key: "hours", label: "Hours & leave", tone: data.leave && !leaveSet ? "look" : undefined },
    { key: "papers", label: "Papers", tone: tabTone(worse(lic.tone, rights.tone)) },
    ...(hasPay ? [{ key: "pay", label: "Pay" }] : []),
    { key: "access", label: "Access" },
  ];

  return (
    <div className="tm2 tm2-p">
      {/* THE HEAD, A JOB'S: one white card, their photo or initials, the
          name, and one line beside it, where they stand first, then what
          they do and since when. The tabs under it, Actions at their end. */}
      <header className="jp-head tm2-phead">
        <div className="jp-words">
          <div className="pident tm2-photo">
            <PhotoBadge photoUrl={header.photoUrl} initials={header.initials} name={header.name} onSet={actions.onSetPhoto} onClear={actions.onClearPhoto} />
          </div>
          <h1 className="jp-name">
            <Fade>{header.name}</Fade>
          </h1>
          <p className="tm2-pline">
            <b className={active && !unclaimed ? "tm2-on" : undefined}>
              {!active ? "Left the team" : unclaimed ? (header.importedFrom ? `From ${header.importedFrom}, hasn't joined yet` : "Hasn't joined yet") : "Active"}
            </b>
            {line && <>, {line}</>}
          </p>
        </div>

        {error && (
          <p className="tm2-err" role="alert">
            <Dot hue="red" />
            {error}
          </p>
        )}

        <div className="jp-tabrow">
          <SectionTabs ariaLabel={`${header.name}'s page`} items={tabs} current={tab} onGo={(k) => setTab(k as TabKey)} idPrefix="tm2-tab" panelPrefix="tm2-panel" />
          <div className="jp-acts">
            <Button ref={actRef} kind="second" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
              Actions
              <span className="jp-chev" aria-hidden="true">
                <Icon name="chevD" size={16} />
              </span>
            </Button>
            <Menu
              anchor={actRef}
              open={menu}
              onClose={() => setMenu(false)}
              onSelect={(key) => {
                setMenu(false);
                onAction(key);
              }}
              items={items}
              label={`Actions on ${header.name}`}
              align="end"
            />
          </div>
        </div>
      </header>

      {tab === "overview" && (
        <div
          className="jov jov--fit tm2-ov"
          ref={fitRef}
          style={fitH == null ? undefined : ({ "--fit-h": `${fitH}px` } as CSSProperties)}
          role="tabpanel"
          id="tm2-panel-overview"
          aria-labelledby="tm2-tab-overview"
        >
          <div className="jov-left">
            {/* DETAILS, A JOB'S AT A GLANCE: the grey head, the white body
                curling into it, a part for each group, each its own Edit */}
            <div className="jfc tm2-details" role="group" aria-label={`${first}'s details`}>
              <div className="jfc-head">
                <Icon name="user" size={18} />
                <h2 className="jfc-title">Details</h2>
              </div>
              <div className="jfc-body">
                <div className="jfc-part" id="tm2-sec-personal">
                  <PersonalPart part="contact" data={data} actions={actions} />
                </div>
                <div className="jfc-part tm2-emerg" id="tm2-sec-emergency">
                  <EmergencyCard
                    rail
                    group={{ title: "In an emergency", lead: <GroupIcon name="aid" hue="red" /> }}
                    profile={profile}
                    mode="admin"
                    org={data.org}
                    onSave={actions.onSave}
                  />
                </div>
                <div className="jfc-part">
                  <PersonalPart part="employment" data={data} actions={actions} />
                </div>
                <div className="jfc-part">
                  <ul className="tm2-facts">
                    <Fact icon={["card", "orange"]} label="Licences" tone={lic.word} value={lic.value} sub={lic.sub} />
                    <Fact icon={["passport", "green"]} label="Work rights" tone={rights.word} value={rights.value} sub={rights.sub} />
                    <Fact
                      icon={["truck", "grey"]}
                      label="Drives"
                      value={
                        car ? (
                          <Link className="tm2-link" href={vehiclePageHref(car.id)}>
                            {[car.model || car.name || car.make, car.plate].filter(Boolean).join(" ")}
                          </Link>
                        ) : (
                          "No vehicle"
                        )
                      }
                      sub={car ? [car.motorised ? `${car.odometer.toLocaleString("en-AU")} km` : null, nextService].filter(Boolean).join(", ") || null : null}
                    />
                    <Fact
                      icon={["clock", "purple"]}
                      label="Normal week"
                      value={`${data.week.weekHours != null ? `${hrs(data.week.weekHours)} h, ` : ""}${daysWord(data.week.days)}`}
                      sub={`${clock(data.week.start)} to ${clock(data.week.end)}`}
                    />
                    {data.leave && (
                      <Fact
                        icon={["sun", "yellow"]}
                        label="Leave"
                        tone={leaveSet ? undefined : "look"}
                        value={leaveSet ? `${hrs(data.leave.annual!.available)} h annual` : "Balances not set"}
                        sub={leaveSet ? `${hrs(data.leave.personal!.available)} h personal` : data.leave.coming.length ? null : "Nothing booked"}
                        action={
                          !leaveSet && data.canSetBalances ? (
                            <Button kind="second" size={32} onClick={() => setTab("hours")}>
                              Set
                            </Button>
                          ) : undefined
                        }
                      />
                    )}
                  </ul>
                </div>
                <div className="jfc-part">
                  <PersonalPart part="name" data={data} actions={actions} />
                </div>
                <div className="jfc-part">
                  <PersonalPart part="uniform" data={data} actions={actions} />
                </div>
                {data.notes && (
                  <div className="jfc-part" id="tm2-sec-notes">
                    <NotesCard
                      group={{ title: `Notes about ${first}`, editLabel: "Edit note", lead: <GroupIcon name="note" hue="grey" /> }}
                      notes={data.notes}
                      onSave={actions.onSave}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="jov-side">
            <PersonActivity activity={data.activity} first={first} />
          </div>
        </div>
      )}

      {tab === "hours" && (
        <div className="tm2-two" role="tabpanel" id="tm2-panel-hours" aria-labelledby="tm2-tab-hours">
          <div className="tm2-col">
            <NormalWeek
              week={data.week}
              isSelf={isSelf}
              crew={data.crew}
              canManageCrew={data.canManageCrew}
              linked={data.linkedToSm8}
              showCrew={data.showCrew}
              name={header.name}
            />
          </div>
          <div className="tm2-col">
            {data.leave && <Leave leave={data.leave} staffId={header.id} canSet={data.canSetBalances} />}
            <RegularDaysOff rules={data.regularDaysOff} staffId={header.id} name={header.name} today={data.today} />
          </div>
        </div>
      )}

      {tab === "papers" && (
        <div className="tm2-two" role="tabpanel" id="tm2-panel-papers" aria-labelledby="tm2-tab-papers">
          <div className="tm2-col">
            <div id="tm2-sec-licences">
              <ComplianceCard
                layout="rows"
                lead={<GroupIcon name="card" hue="orange" />}
                licences={data.licences}
                staffId={header.id}
                records={data.licenceTerms}
                documents={data.licenceDocuments}
                today={data.today}
                warnDays={data.warnDays}
                onAdd={actions.onAddLicence}
                onUpdate={actions.onUpdateLicence}
                onRemove={actions.onRemoveLicence}
                onRecordTerm={actions.onRecordLicenceTerm}
                onAttachDoc={actions.onAttachLicenceDoc}
                onRemoveTerm={actions.onRemoveLicenceTerm}
              />
            </div>
            <QualificationsCard
              group={{ title: "Qualifications", editLabel: "Edit qualifications", lead: <GroupIcon name="grad" hue="purple" /> }}
              profile={profile}
              mode="admin"
              onSave={actions.onSave}
            />
          </div>
          <div className="tm2-col">
            <div id="tm2-sec-workrights">
              <WorkRightsCard
                group={{ title: "Work rights", editLabel: "Edit work rights", lead: <GroupIcon name="passport" hue="green" /> }}
                checkCount={data.workRightsChecks.length}
                lastChecked={data.workRightsChecks[0]?.checkedOn ?? null}
                onOpenChecks={actions.onRecordWorkRightsCheck ? () => setChecksOpen(true) : undefined}
                profile={profile}
                mode="admin"
                today={data.today}
                warnDays={data.warnDays}
                onSave={actions.onSave}
              />
            </div>
            {/* yours only: a signature is the person's own mark */}
            {isSelf && <SignatureCard group={{ title: "Signature", lead: <GroupIcon name="edit" hue="grey" /> }} />}
          </div>
        </div>
      )}

      {tab === "pay" && data.payroll && (
        <div className="tm2-one" role="tabpanel" id="tm2-panel-pay" aria-labelledby="tm2-tab-pay">
          {payShown ? (
            <PayrollCard
              group={{ title: "Pay", editLabel: "Edit pay", lead: <GroupIcon name="dollar" hue="green" /> }}
              pay={data.payroll}
              rosteredWeek={data.rosteredWeek}
              onSave={actions.onSave}
            />
          ) : (
            <section className="pdlcard psec-group" aria-label="Pay">
              <Head name="Pay" icon={["dollar", "green"]}>
                <Door onClick={() => setPayShown(true)}>Show pay</Door>
              </Head>
            </section>
          )}
        </div>
      )}

      {tab === "access" && (
        <div className="tm2-one" role="tabpanel" id="tm2-panel-access" aria-labelledby="tm2-tab-access">
          <div id="tm2-sec-permissions">
            <PermissionsCard
              group={{ title: "Access", editLabel: "Edit access", lead: <GroupIcon name="usershield" hue="purple" /> }}
              ctx={data.permissions}
              onSave={actions.onSave}
            />
          </div>
        </div>
      )}

      {checksOpen && actions.onRecordWorkRightsCheck && (
        <WorkRightsModal
          staffId={header.id}
          subject={isSelf ? null : header.name}
          records={data.workRightsChecks}
          documents={data.workRightsDocuments}
          today={data.today}
          warnDays={data.warnDays}
          onRecord={actions.onRecordWorkRightsCheck}
          onAttach={actions.onAttachWorkRightsDoc ?? (async () => ({ ok: true as const }))}
          onRemoveCheck={actions.onRemoveWorkRightsCheck ?? (async () => ({ ok: true as const }))}
          onClose={() => setChecksOpen(false)}
        />
      )}

      {inviting && (
        <PersonForm
          roles={data.inviteRoles}
          prefill={{ email: header.email, staffProfileId: header.id, name: header.name }}
          onClose={() => setInviting(false)}
        />
      )}

      {asking === "deactivate" && (
        <ConfirmDialog
          heading={`Deactivate ${header.name}?`}
          confirm="Deactivate them"
          busy={busy}
          onClose={() => setAsking(null)}
          onConfirm={() =>
            /* DEACTIVATE WRITES, through the personal section's own save:
               `status` is already in its allowlist and `team` its gate. */
            run(
              () => saveStaffSection(header.id, "personal", { status: "Inactive" }),
              () => {
                setAsking(null);
                host?.toast(`${header.name} has left the team`);
                router.refresh();
              },
            )
          }
        >
          They go to People who have left, with everything on their card. Reactivate puts them back.
        </ConfirmDialog>
      )}

      {asking === "delete" && (
        <ConfirmDialog
          heading={`Delete ${header.name}'s card?`}
          confirm="Delete the card"
          busy={busy}
          onClose={() => setAsking(null)}
          onConfirm={() =>
            run(
              () => deleteStaffCard(header.id),
              () => {
                setAsking(null);
                host?.toast(`${header.name}'s card deleted`);
                router.push("/dashboard/team");
              },
            )
          }
        >
          Nothing on the records points at this card, so it goes for good. Anyone who has worked here keeps Deactivate instead.
        </ConfirmDialog>
      )}
    </div>
  );
}
