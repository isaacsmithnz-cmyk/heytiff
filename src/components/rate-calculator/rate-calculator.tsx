"use client";

/* THE RATE CALCULATOR, the original's layout in today's look (Isaac, 29
   November 2026, "Yes, build it" to https://claude.ai/artifact/QSzeKMEAnqs6v3Mkvvpfeh,
   after "look at the original calc", "but our theme" and "bit more colour
   where needed"). The setup path down the left, the step in the middle, Your
   rates always on the right as anything changes. Every number comes from
   runEngine; nothing here works one out.

   What's live is read on every load and never saved (state.ts liveState):
   the team and each person's split, their job time against their paid hours,
   Fleet's vans and drivers, Pay's super rate. The first-run dialog is gone:
   it's the path that saved an empty setup over a real one.

   The outer <RateCalculator> owns persistence (debounced org-scoped save via
   server action, a crash buffer kept per business); the inner
   <CalculatorApp> is remounted (key) after Start fresh so all view state
   resets. */

import React from "react";
import "./rate-calculator.css";
import { SANITY_CEILING_HR, type CalcResult, type StaffMember, type TimesheetEntry, type VehicleRecord } from "./engine";
import { emptyState, hydrateState, liveState, runEngine, savedPart, type RateCalcState } from "./state";
import { listed, money, rate0 } from "./format";
import { parseRate } from "./ui";
import { Button, LinkButton } from "@/components/parts/button";
import { TextInput } from "@/components/parts/field";
import { StateWord } from "@/components/parts/state";
import { TeamStep, OverheadsStep, VansStep, BufferStep, ProfitStep } from "./steps";
import { useXeroWages } from "./xero-wages";
import { ToastProvider } from "@/components/parts/toast";
import { SettingsDialog } from "./settings-panel";
import type { JobTime } from "@/lib/staff/rate-inputs";

// Lazy-load the server action module so importing this component never drags
// the auth0 runtime into client bundles/tests (studio.tsx pattern).
const actions = () => import("@/app/actions/rate-calc");

/* One crash buffer per business: a shared key let one org's unsaved setup
   be restored into another's on the same computer. */
const bufferKey = (orgId: string) => `heytiff.rate-calc.buffer.${orgId}`;
const noStorageSubscription = () => () => {};

/* THE CRASH BUFFER, READ ONCE — as this mount found it, and never again.
   `persist` rewrites it on every keystroke and removes it after a save, so
   a live read would change `restored`, and with it the `key` below,
   mid-session. Latched at the first snapshot; dropped on unmount. */
type BufferRead = { state: RateCalcState | null; key: string };
const NO_BUFFER: BufferRead = { state: null, key: "" };
let latchedBuffer: BufferRead | undefined;

const readBuffer = (key: string): BufferRead => {
  try {
    const raw = window.localStorage.getItem(key);
    const buf = raw ? (JSON.parse(raw) as { state?: unknown }) : null;
    return buf?.state == null ? { state: null, key } : { state: hydrateState(buf.state), key };
  } catch {
    return { state: null, key };
  }
};
const bufferAtMount = (key: string) => (): BufferRead => {
  if (latchedBuffer === undefined || latchedBuffer.key !== key) latchedBuffer = readBuffer(key);
  return latchedBuffer;
};
const forgetBufferAtMount = () => {
  latchedBuffer = undefined;
};
const noBufferOnServer = () => NO_BUFFER;

const STEPS = ["Team and wages", "Overheads", "Vans", "Buffer", "Profit"] as const;

/** What a step comes to, for its line in the path: a figure, never a description. */
function stepSummary(i: number, s: RateCalcState, calc: CalcResult): string {
  switch (i) {
    case 0: {
      const n = calc.staffBreakdown.length;
      return `${n} ${n === 1 ? "person" : "people"}, ${money(calc.instLab + calc.svcLab + calc.adminLab)} a year`;
    }
    case 1: return `${s.costsSource === "xero" ? "From Xero, " : ""}${money(calc.enteredBiz)} a year`;
    case 2: {
      if (s.noVehicles) return "No vans";
      const n = s.vehicles.length;
      const fleet = money(calc.instVehicle + calc.svcVehicle + calc.adminVehicle);
      return n > 0 ? `${n} van${n === 1 ? "" : "s"}, ${fleet} a year` : `${fleet} a year`;
    }
    case 3: return `Install ${s.risk.warranty + s.risk.defect}%, service ${s.risk.callback + s.risk.diagnostic}%`;
    case 4: return `${s.profit.margin}% margin`;
    default: return "";
  }
}

/** Whether a step has figures in it: a green tick in the path. */
function stepDone(i: number, s: RateCalcState, calc: CalcResult): boolean {
  switch (i) {
    case 0: return calc.hasStaff;
    case 1: return calc.enteredBiz > 0;
    case 2: return s.noVehicles || calc.instVehicle + calc.svcVehicle + calc.adminVehicle > 0;
    default: return true; // the buffer and profit always have a figure
  }
}

const TICK = (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m4 8.5 2.5 2.5L12 5.5" />
  </svg>
);

/* THE PATH: the way back, then the five steps, each with what it comes to.
   The step you are on is outlined in ink (rule 10), one with figures in it
   wears a tick in green's word value. No step is ever a black disc (rule 22). */
function Path({ step, s, calc, go }: { step: number; s: RateCalcState; calc: CalcResult; go: (n: number) => void }) {
  return (
    <nav className="rc-path" aria-label="Rate calculator">
      <LinkButton href="/dashboard/admin/quoting" className="rc-back">Back to Quoting</LinkButton>
      <p className="rc-head">Set up</p>
      {STEPS.map((title, i) => {
        const cur = i === step;
        const done = stepDone(i, s, calc);
        return (
          <button key={title} type="button" className={`rc-node${done ? " is-done" : ""}`} aria-current={cur ? "step" : undefined} onClick={() => go(i)}>
            <span className="rc-mark" aria-hidden="true">{done && !cur ? TICK : i + 1}</span>
            <span className="rc-node-w"><b>{title}</b><span>{stepSummary(i, s, calc)}</span></span>
          </button>
        );
      })}
    </nav>
  );
}

/** How far what's charged sits from what's recommended, as a state word. */
function Gap({ rec, cur }: { rec: number | null; cur: number | null }) {
  if (rec == null || cur == null) return null;
  const diff = Math.round(rec) - Math.round(cur);
  if (diff > 0) return <StateWord tone="look">{`$${diff} under`}</StateWord>;
  return <StateWord tone="good">{diff < 0 ? `$${-diff} above` : "On target"}</StateWord>;
}

/* WHERE AN HOUR GOES, in today's colours: wages purple, vans yellow,
   overheads orange, buffer grey, profit green, one key under both rates. */
const HOUR_PARTS = [
  { name: "Wages", hue: "purple" },
  { name: "Vans", hue: "yellow" },
  { name: "Overheads", hue: "orange" },
  { name: "Buffer", hue: "grey" },
  { name: "Profit", hue: "green" },
] as const;

function hourParts(calc: CalcResult, side: "install" | "service"): number[] {
  const lab = side === "install" ? calc.instLab : calc.svcLab;
  const veh = side === "install" ? calc.instVehicle : calc.svcVehicle;
  const total = side === "install" ? calc.totalInst : calc.totalSvc;
  const be = side === "install" ? calc.beInst : calc.beSvc;
  const rec = side === "install" ? calc.recInst : calc.recSvc;
  const eff = side === "install" ? calc.effInst : calc.effSvc;
  if (be == null || rec == null || eff <= 0) return [];
  const buffer = be * eff - total;
  return [lab, veh, Math.max(0, total - lab - veh), Math.max(0, buffer), Math.max(0, (rec - be) * eff)];
}

function HourBar({ parts, label }: { parts: number[]; label: string }) {
  const sum = parts.reduce((a, b) => a + b, 0);
  if (sum <= 0) return null;
  return (
    <div className="rc-bar rc-hour" role="img" aria-label={label}>
      {parts.map((v, i) => (v > 0 ? <span key={HOUR_PARTS[i]!.name} className={`rc-c-${HOUR_PARTS[i]!.hue}`} style={{ width: `${(v / sum) * 100}%` }} /> : null))}
    </div>
  );
}

const hourLabel = (name: string, parts: number[]) => {
  const sum = parts.reduce((a, b) => a + b, 0) || 1;
  return `Where an hour of ${name} goes: ${HOUR_PARTS.map((p, i) => `${p.name} ${Math.round(((parts[i] ?? 0) / sum) * 100)}%`).join(", ")}`;
};

/* Why there are no rates yet. Usually something to enter; but with
   everything entered the engine can still say no, when a rate comes out
   over SANITY_CEILING_HR. With real books and one wage on the team that is
   the business's whole overheads and vans on one person's hours, and the
   card used to say "To see your rates, enter ." (Isaac, 30 November 2026,
   on the first pull from real books). */
function notReadyWhy(missing: string[], calc: CalcResult): string {
  if (missing.length > 0) return `To see your rates, enter ${listed(missing)}.`;
  if (calc.effInst <= 0 && calc.effSvc <= 0) return "To see your rates, the team needs time on install or service jobs.";
  const priced = calc.staffBreakdown.length;
  const left = calc.unpriced.length;
  if (left > 0) {
    return `These come to over ${money(SANITY_CEILING_HR)} an hour: the business's costs all fall on ${priced === 1 ? "the one person" : `the ${priced} people`} with a wage. ${left === 1 ? "Add the other person's wage" : `Add wages for the other ${left}`} on Team.`;
  }
  return `These come to over ${money(SANITY_CEILING_HR)} an hour, too high to be right. Check the overheads and vans.`;
}

/* YOUR RATES, beside every step. A card, since what you charge for service
   is typed into it and the one button that puts these rates on quotes is
   in it (rule 35). Until the numbers are in it says what's missing. */
function RatesCard({ s, calc, ready, missing, quotingRate, patch, onUse, using, useError }: {
  s: RateCalcState; calc: CalcResult; ready: boolean; missing: string[]; quotingRate: number | null;
  patch: (p: Partial<RateCalcState>) => void; onUse: () => void; using: boolean; useError: string | null;
}) {
  const install = quotingRate ?? s.currentRates.install;
  const service = s.currentRates.service;
  const iParts = hourParts(calc, "install");
  const sParts = hourParts(calc, "service");
  const uplift = ready && calc.recInst != null && calc.recSvc != null && install != null && service != null
    ? Math.max(0, (calc.recInst - install) * calc.effInst + (calc.recSvc - service) * calc.effSvc) : null;
  const onTarget = calc.recInst != null && install != null && Math.round(calc.recInst) === Math.round(install);
  return (
    <aside className="rc-card" aria-labelledby="rc-yours">
      <h2 id="rc-yours">Your rates</h2>
      {!ready && <p>{notReadyWhy(missing, calc)}</p>}
      <div className="rc-rate">
        <div className="rc-rate-top"><span>Install</span><b>{ready && calc.recInst != null ? rate0(calc.recInst) : "—"}</b></div>
        {ready && <HourBar parts={iParts} label={hourLabel("install", iParts)} />}
        <div className="rc-line"><span>Breaks even at</span><b>{ready && calc.beInst != null ? rate0(calc.beInst) : "—"}</b></div>
        <div className="rc-line"><span>{install != null ? `Quotes use ${rate0(install)}` : "Quotes have no rate"}</span>{ready && <Gap rec={calc.recInst} cur={install} />}</div>
      </div>
      <div className="rc-rate">
        <div className="rc-rate-top"><span>Service</span><b>{ready && calc.recSvc != null ? rate0(calc.recSvc) : "—"}</b></div>
        {ready && <HourBar parts={sParts} label={hourLabel("service", sParts)} />}
        <div className="rc-line"><span>Breaks even at</span><b>{ready && calc.beSvc != null ? rate0(calc.beSvc) : "—"}</b></div>
        <div className="rc-line">
          <span className="rc-charge">
            You charge
            <TextInput size={32} inputMode="decimal" className="rc-num" aria-label="What you charge for service" value={service == null ? "" : String(service)}
              onChange={(e) => patch({ currentRates: { ...s.currentRates, service: parseRate(e.target.value) } })} />
          </span>
          {ready && <Gap rec={calc.recSvc} cur={service} />}
        </div>
      </div>
      {ready && (
        <ul className="rc-key rc-hourkey">
          {HOUR_PARTS.map(p => <li key={p.name}><i className={`rc-c-${p.hue}`} aria-hidden="true" />{p.name}</li>)}
        </ul>
      )}
      <dl className="rc-rows">
        <div><dt>A full day on site</dt><dd>{ready && calc.daily != null ? money(calc.daily) : "—"}</dd></div>
        <div><dt>After hours, emergency</dt><dd>{ready ? `${rate0(calc.afterHrs)}, ${rate0(calc.emergency)}` : "—"}</dd></div>
        <div><dt>How sure</dt><dd>{ready ? calc.confidence.label : "—"}</dd></div>
      </dl>
      {uplift != null && uplift > 0 && <p>Charging these recovers <b className="rc-good">{money(uplift)}</b> a year.</p>}
      {ready && calc.recInst != null && !onTarget && (
        <Button kind="main" size={36} disabled={using} onClick={onUse}>{using ? "Saving to Quoting" : "Use these rates for quotes"}</Button>
      )}
      {useError && <StateWord tone="wrong">{useError}</StateWord>}
    </aside>
  );
}

/* A WAGE THAT CHANGED since these rates went to quotes: the rates on the
   page already have it, quotes don't yet. */
function wageChanges(s: RateCalcState): string | null {
  const was = s.quotedWages;
  if (!was) return null;
  const changed = s.staff.filter(p => was[String(p.id)] != null && Math.abs(was[String(p.id)]! - p.hourly_wage) >= 0.01);
  if (changed.length === 0) return null;
  const said = changed.slice(0, 3).map(p => `${p.name}'s from ${money(was[String(p.id)])} to ${money(p.hourly_wage)}`);
  const more = changed.length > 3 ? `, and ${changed.length - 3} more` : "";
  return `${changed.length === 1 ? "A wage has" : "Wages have"} changed since these rates went to quotes: ${listed(said)}${more}.`;
}

type SaveState = "idle" | "saving" | "saved" | "local";

const SAVE_WORDS: Record<SaveState, string> = {
  idle: "saves as you go",
  saving: "saving",
  saved: "saved",
  local: "saved on this computer, trying again",
};

const STEP_BODIES = [TeamStep, OverheadsStep, VansStep, BufferStep, ProfitStep];

// ── Calculator app (remounted per data mode) ────────────────────────────
function CalculatorApp({ initial, onPersist, onReset, saveState, xeroConnected, superOwned, jobTime, quotingRateCents }: {
  initial: RateCalcState;
  onPersist: ((next: RateCalcState) => void) | null;
  /** Clear the org's saved setup — see RateCalculator.reset. */
  onReset: () => Promise<boolean>;
  saveState: SaveState;
  xeroConnected: boolean;
  /** pay_settings holds a super rate — the settings show it read-only. */
  superOwned: boolean;
  jobTime: JobTime | null;
  quotingRateCents: number | null;
}) {
  const [step, setStep] = React.useState(0);
  const [showSettings, setShowSettings] = React.useState(false);
  const [s, setS] = React.useState(initial);
  // Wages taken from Xero land on the live team; the cards hold them, so nothing here saves.
  const setWages = (w: Record<string, number | null>) => setS(prev => ({
    ...prev,
    staff: prev.staff.map(p => (String(p.id) in w ? { ...p, hourly_wage: w[String(p.id)] ?? 0 } : p)),
  }));
  const xeroWages = useXeroWages(xeroConnected, setWages);
  const [quoting, setQuoting] = React.useState<number | null>(quotingRateCents != null && quotingRateCents > 0 ? quotingRateCents / 100 : null);
  const [using, setUsing] = React.useState(false);
  const [useError, setUseError] = React.useState<string | null>(null);
  const patch = (p: Partial<RateCalcState>) => setS(prev => ({ ...prev, ...p }));
  // Persist AFTER render commits — calling the host mid-updater would set
  // parent state while this component renders (React error).
  const firstRender = React.useRef(true);
  const pushUp = React.useEffectEvent(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    if (onPersist) { try { onPersist(s); } catch { /* host handles save errors */ } }
  });
  React.useEffect(() => {
    pushUp();
  }, [s]);
  const { calc, ready, missing } = runEngine(s);
  const StepBody = STEP_BODIES[step] ?? TeamStep;
  const changed = wageChanges(s);

  const applyRates = async () => {
    if (calc.recInst == null) return;
    const install = Math.round(calc.recInst);
    const service = calc.recSvc != null ? Math.round(calc.recSvc) : s.currentRates.service;
    // out here: the compiler can't lower a conditional inside a try
    const toQuotes = calc.recSvc != null ? Math.round(calc.recSvc) : null;
    setUsing(true);
    setUseError(null);
    // no `finally`: React Compiler can't lower one, and skips the whole component
    let res: { ok: true } | { ok: false; reason: string };
    try {
      res = await (await actions()).putRatesOnQuotes(install, toQuotes);
    } catch {
      res = { ok: false, reason: "Quoting's rate couldn't be saved. Try again." };
    }
    setUsing(false);
    if (!res.ok) { setUseError(res.reason); return; }
    setQuoting(install);
    patch({
      currentRates: { install, service },
      quotedWages: Object.fromEntries(s.staff.map(p => [String(p.id), p.hourly_wage])),
      reviewState: { ...s.reviewState, lastReviewed: new Date().toISOString() },
    });
  };

  return (
    <div className="rc">
      {showSettings && <SettingsDialog st={s} patch={patch} onClose={() => setShowSettings(false)} onReset={onReset} superOwned={superOwned} />}

      <Path step={step} s={s} calc={calc} go={setStep} />

      <div className="rc-body">
        <div className="rc-top">
          <h1>Rate calculator</h1>
          <Button kind="second" icon="settings" onClick={() => setShowSettings(true)}>Settings</Button>
        </div>

        {changed && (
          <div className="rc-review">
            <StateWord tone="look">Wage changed</StateWord>
            <p>{changed}</p>
          </div>
        )}

        <div className="rc-cols">
          <section className="rc-step" aria-label={STEPS[step]}>
            <StepBody s={s} patch={patch} calc={calc} xeroConnected={xeroConnected} jobTime={jobTime} xeroWages={xeroWages} />
            <div className="rc-foot">
              {step > 0 ? <Button onClick={() => setStep(step - 1)}>{`Back to ${STEPS[step - 1]!.toLowerCase()}`}</Button> : <span className="rc-foot-gap" />}
              <span>Step {step + 1} of 5, {SAVE_WORDS[saveState]}</span>
              {step < 4 ? <Button onClick={() => setStep(step + 1)}>{`Go to ${STEPS[step + 1]!.toLowerCase()}`}</Button> : <span className="rc-foot-gap" />}
            </div>
          </section>
          <RatesCard s={s} calc={calc} ready={ready} missing={missing} quotingRate={quoting} patch={patch} onUse={applyRates} using={using} useError={useError} />
        </div>
      </div>
    </div>
  );
}

// ── Root: persistence ───────────────────────────────────────────────────
export function RateCalculator({ initialState, orgId = "", roster = [], timesheets = {}, fleet = [], jobTime = null, quotingRateCents = null, xeroConnected = false, orgSuperPct = null }: {
  initialState: unknown;
  initialUpdatedAt?: string | null;
  orgId?: string;
  /** The team, read live: wages from their cards, each split from their job time. */
  roster?: StaffMember[];
  /** Each person's weeks of paid hours, split by their ServiceM8 job time. */
  timesheets?: Record<string, TimesheetEntry[]>;
  /** Fleet's vans and who drives them. */
  fleet?: VehicleRecord[];
  jobTime?: JobTime | null;
  /** Quoting's charge-out rate, what quotes use now. */
  quotingRateCents?: number | null;
  /** Whether a Xero grant exists. A boolean only — the connection is owner business. */
  xeroConnected?: boolean;
  /** The org's super rate from pay_settings; non-null overrides the blob's. */
  orgSuperPct?: number | null;
}) {
  const key = bufferKey(orgId);
  // "Start fresh" clears the saved row; a counter so a second reset still remounts.
  const [resetCount, setResetCount] = React.useState(0);
  const hasServerState = initialState != null && resetCount === 0;
  const buffer = React.useSyncExternalStore(noStorageSubscription, bufferAtMount(key), noBufferOnServer);
  /* "Start fresh" wipes the buffer; nothing may restore it afterwards. */
  const [bufferDropped, setBufferDropped] = React.useState(false);
  const restored = hasServerState || bufferDropped ? null : buffer.state;
  const [saveState, setSaveState] = React.useState<SaveState>("idle");
  const saveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = React.useRef<RateCalcState | null>(null);

  const scheduleSave = React.useCallback((next: RateCalcState) => {
    // What's live (the team, their weeks, the vans) is never saved.
    next = savedPart(next);
    // Crash buffer first — synchronous, survives tab close mid-debounce.
    try { window.localStorage.setItem(key, JSON.stringify({ state: next, savedAt: Date.now() })); } catch { /* storage full/blocked */ }
    pendingRef.current = next;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      saveTimer.current = null;
      const payload = pendingRef.current;
      pendingRef.current = null;
      if (!payload) return;
      try {
        const { saveRateCalcState } = await actions();
        await saveRateCalcState(payload);
        setSaveState("saved");
        try { window.localStorage.removeItem(key); } catch { /* ignore */ }
      } catch {
        setSaveState("local"); // buffer still holds it; next edit retries
      }
    }, 600);
  }, [key]);

  const persist = React.useCallback((next: RateCalcState) => {
    setSaveState("saving");
    scheduleSave(next);
  }, [scheduleSave]);

  // Wipe the pending save, the crash buffer, the restored state, then the row.
  const reset = async (): Promise<boolean> => {
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
    pendingRef.current = null;
    try {
      const { resetRateCalcState } = await actions();
      await resetRateCalcState();
    } catch {
      return false;
    }
    try { window.localStorage.removeItem(key); } catch { /* storage unavailable */ }
    setBufferDropped(true);
    setSaveState("idle");
    setResetCount(n => n + 1);
    return true;
  };

  React.useEffect(() => forgetBufferAtMount, []);

  // Crash-buffer restore: only when the org has never saved.
  React.useEffect(() => {
    if (!hasServerState && restored) scheduleSave(restored);
  }, [hasServerState, restored, scheduleSave]);

  // Flush a pending debounced save when navigating away.
  React.useEffect(() => () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const payload = pendingRef.current;
    if (payload) { actions().then(({ saveRateCalcState }) => saveRateCalcState(payload)).catch(() => { /* buffer holds it */ }); }
  }, []);

  const saved = hasServerState ? hydrateState(initialState) : (restored ?? emptyState());
  const initial = liveState(saved, { staff: roster, timesheets, vehicles: fleet }, orgSuperPct);
  return (
    <ToastProvider>
    <CalculatorApp
      key={`${resetCount}:${hasServerState ? "server" : restored ? "buffer" : "fresh"}`}
      initial={initial}
      onPersist={persist}
      onReset={reset}
      saveState={saveState}
      xeroConnected={xeroConnected}
      superOwned={orgSuperPct != null}
      jobTime={jobTime}
      quotingRateCents={quotingRateCents}
    />
    </ToastProvider>
  );
}
