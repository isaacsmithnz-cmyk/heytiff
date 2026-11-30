"use client";

/* THE FIVE STEPS (Isaac, 29 November 2026, "Yes, build it" to the original
   calculator's layout in today's look, https://claude.ai/artifact/QSzeKMEAnqs6v3Mkvvpfeh).
   Each is a title, then its figures as groups under a hairline (rule 35),
   and Your rates beside them moves as they change. One way in for each
   figure, no Simple or Detailed: the team from their cards and their
   ServiceM8 job time, overheads from Xero or typed, the vans' year from Xero
   or typed and split by who drives each van in Fleet, two buffers, profit.

   Colour is the drawing's only (law 31), each mark beside its name or figure
   (rule 20): install purple, service pink, office grey, as Your rates' bars. */

import React from "react";
import type { Multipliers } from "./engine";
import { costsToXeroPatch, fleetOnXero, fleetSourceMixed, sourceSwitchVisible, type RateCalcState } from "./state";
import { money, rate0 } from "./format";
import { Amount, Bar, Facts, MoneyField, SettingRow } from "./ui";
import { BusinessDetail, type StepBodyProps } from "./detail";
import { XeroCostsPanel } from "./xero-costs";
import { XeroFleetPanel } from "./xero-fleet";
import { Button, LinkButton } from "@/components/parts/button";
import { Initials } from "@/components/parts/initials";
import { Switch } from "@/components/parts/tick";
import { StateWord } from "@/components/parts/state";
import { Tray } from "@/components/parts/tabs";
import type { JobTime } from "@/lib/staff/rate-inputs";
import { XeroWagesLine, wage, xeroNote, type XeroWages } from "./xero-wages";

/* The lazy import lives OUT HERE, not in the component: React Compiler
   cannot lower an `import()` inside a component and skips the whole one. */
const rateCalcActions = () => import("@/app/actions/rate-calc");

export type StageProps = StepBodyProps & { jobTime: JobTime | null; xeroWages?: XeroWages | null };

function StepHead({ name, children }: { name: string; children?: React.ReactNode }) {
  return <div className="rc-steptop"><h2>{name}</h2>{children}</div>;
}

/** Whole numbers between two bounds, for a figure typed into a step. */
const between = (lo: number, hi: number) => (n: number) => Math.max(lo, Math.min(hi, Math.round(n)));
const hours = (n: number) => `${Math.round(n).toLocaleString("en-AU")} hours`;

/** Xero is the source but the grant has gone: say so, and what to do. */
function Disconnected() {
  return (
    <div className="rc-say">
      <StateWord tone="wrong">Xero is disconnected</StateWord>
      <p>These figures are as Xero last gave them, and Refresh can&apos;t run. Enter them yourself, or reconnect Xero in Settings, Integrations.</p>
    </div>
  );
}

type Split = { install_pct?: number; service_pct?: number; admin_pct?: number };

/** A split as a small bar and its three figures. */
function SplitBar({ p }: { p: Split }) {
  const i = p.install_pct || 0, sv = p.service_pct || 0, a = p.admin_pct || 0;
  return (
    <span className="rc-split">
      <span className="rc-mini" aria-hidden="true">
        {i > 0 && <span className="rc-c-purple" style={{ width: `${i}%` }} />}
        {sv > 0 && <span className="rc-c-pink" style={{ width: `${sv}%` }} />}
        {a > 0 && <span className="rc-c-grey" style={{ width: `${a}%` }} />}
      </span>
      {`${i}, ${sv}, ${a}`}
    </span>
  );
}

const weeksOf = (s: RateCalcState, id: string | number) =>
  new Set((s.timesheets[id] ?? []).map(e => e.week_ending_date)).size;

/* BILLABLE TIME IS TYPED; THE CHECK-INS SUGGEST (Isaac, 30 November 2026:
   "billable time from sm8 will be very innacurate", then "manual and
   suggested from check ins once info is reliable"). Check-ins miss time on
   site nobody checked in for, so their figure is offered with a button only
   once there are 12 weeks of it; before that it's said, so it can be judged. */
function CheckinsSuggestion({ s, patch, jobTime, weeks }: { s: RateCalcState; patch: StageProps["patch"]; jobTime: JobTime | null; weeks: number }) {
  if (!jobTime || jobTime.paid <= 0) return null;
  const said = Math.round(((jobTime.install + jobTime.service) / jobTime.paid) * 100);
  if (weeks < 12) {
    return <p className="rc-note">{`ServiceM8 check-ins say ${said}% so far, from ${weeks} ${weeks === 1 ? "week" : "weeks"}. Offered here once there are 12.`}</p>;
  }
  if (s.billablePct === said) return null;
  return (
    <div className="rc-review">
      <p><b>{`ServiceM8 check-ins say ${said}%`}</b>{`, over ${weeks} weeks.`}</p>
      <Button size={32} onClick={() => patch({ billablePct: said })}>{`Use ${said}%`}</Button>
    </div>
  );
}

// ── Step 1 · Team and wages ─────────────────────────────────────────────
export function TeamStep({ s, patch, calc, jobTime, xeroWages = null }: StageProps) {
  const cost = new Map(calc.staffBreakdown.map(b => [String(b.id), b.annualCost]));
  const why = new Map(calc.unpriced.map(u => [String(u.id), u.why]));
  const total = calc.staffBreakdown.reduce((a, b) => a + b.annualCost, 0);
  const inst = Math.round(calc.instUtil);
  const svc = Math.round(calc.svcUtil);
  const off = Math.max(0, 100 - inst - svc);
  const measured = !calc.utilFromDefault;
  const wk = calc.weeksSubmitted;
  const note = (p: (typeof s.staff)[number]) => xeroNote(xeroWages, p);
  /* Pay out of sight until Show pay is on, in case someone walks past (Isaac,
     30 November 2026: "blur staff pay rate", then, as blur "makes my eyes go
     wierd", "yes hide"): the wage and cost columns aren't drawn at all. The
     total stays: it names nobody. */
  const [showPay, setShowPay] = React.useState(false);

  if (s.staff.length === 0) {
    return (
      <>
        <StepHead name="Team and wages" />
        <div className="rc-q rc-empty">
          <p>The calculator prices the people on Team, and nobody is there yet.</p>
          <Button href="/dashboard/team" size={32}>Open Team</Button>
        </div>
      </>
    );
  }
  return (
    <>
      <StepHead name="Team and wages">
        <span className="rc-head-acts">
          <Switch checked={showPay} onChange={setShowPay} label="Show pay" />
          <LinkButton href="/dashboard/team">Open Team</LinkButton>
        </span>
      </StepHead>
      <XeroWagesLine x={xeroWages} staff={s.staff} showPay={showPay} />
      <div className="rc-q">
        <table className="rc-table">
          <thead>
            <tr><th>Person</th>{showPay && <th className="rc-r">Wage an hour</th>}<th className="rc-r">Weeks</th><th className="rc-r">Install, service, office</th><th className="rc-r">{showPay ? "True cost a year" : ""}</th></tr>
          </thead>
          <tbody>
            {s.staff.map(p => {
              const id = String(p.id);
              const gap = why.get(id);
              const hasSplit = (p.install_pct || 0) + (p.service_pct || 0) + (p.admin_pct || 0) > 0;
              return (
                <tr key={id}>
                  <td>
                    <span className="rc-who">
                      <Initials name={p.name} size={24} beside />
                      <span><b>{p.name}</b><em>{p.role || p.employment_type}</em></span>
                    </span>
                  </td>
{showPay && (
                  <td className="rc-r">
                    <span className="rc-wage">
                      {p.hourly_wage > 0 ? wage(p.hourly_wage) : <StateWord tone="look">No wage</StateWord>}
                      {note(p) && <em>{note(p)}</em>}
                    </span>
                  </td>)}
                  <td className="rc-r">{weeksOf(s, id)}</td>
                  <td className="rc-r">{hasSplit ? <SplitBar p={p} /> : <StateWord tone="look">No split</StateWord>}</td>
                  <td className="rc-r">{gap ? <LinkButton href={`/dashboard/team/${id}`}>Open card</LinkButton> : showPay ? money(cost.get(id)) : null}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr><td>True labour cost</td>{showPay && <td />}<td /><td /><td className="rc-r">{money(total)}</td></tr>
          </tfoot>
        </table>
      </div>
      <div className="rc-q">
        <div className="rc-qhead"><h3>{calc.utilTyped || !measured ? `Billable time, ${inst + svc}%` : `Billable time, ${inst + svc}% from ServiceM8`}</h3></div>
        <Bar label={`Install ${inst}%, service ${svc}%, not billed ${off}%`} parts={[
          { name: "Install", share: inst, hue: "purple", figure: `${inst}%` },
          { name: "Service", share: svc, hue: "pink", figure: `${svc}%` },
          { name: "Not billed", share: off, hue: "grey", figure: `${off}%` },
        ]} />
        <SettingRow name="Billed, of the hours you pay">
          <Amount label="Billed, of the hours you pay" unit="%" value={s.billablePct ?? inst + svc} clamp={between(1, 100)} onChange={n => patch({ billablePct: n })} />
        </SettingRow>
        <CheckinsSuggestion s={s} patch={patch} jobTime={jobTime} weeks={wk} />
        <div className="rc-tiles">
          <div className="rc-tile">
            <span>{measured ? `Job time, ${wk} weeks` : "Job time"}</span>
            <b>{jobTime && jobTime.paid > 0 ? hours(jobTime.install + jobTime.service) : "None yet"}</b>
            {jobTime && jobTime.paid > 0 && <em>{`Of ${hours(jobTime.paid)} paid`}</em>}
          </div>
          <div className="rc-tile">
            <span>How sure</span>
            <b>{calc.confidence.label}</b>
            {wk < 24 && <em>{wk < 12 ? "Reliable at 12 weeks" : "Highly accurate at 24 weeks"}</em>}
          </div>
        </div>
      </div>
    </>
  );
}

// ── Step 2 · Overheads ──────────────────────────────────────────────────
const SOURCES = [
  { value: "xero", label: "Xero" },
  { value: "manual", label: "Enter it" },
] as const;

export function OverheadsStep({ s, patch, calc, xeroConnected }: StageProps) {
  const onXero = s.costsSource === "xero";
  return (
    <>
      <StepHead name="Overheads">
        {sourceSwitchVisible(!!xeroConnected, s.costsSource) && (
          <Tray options={SOURCES} value={onXero ? "xero" : "manual"} ariaLabel="Where overheads come from"
            onChange={v => {
              if (v === "manual") patch({ costsSource: "manual" });
              else if (xeroConnected) patch(costsToXeroPatch(s));
            }} />
        )}
      </StepHead>
      {onXero && !xeroConnected && <Disconnected />}
      {onXero ? (
        <XeroCostsPanel s={s} patch={patch} onFetch={async (choice) => (await rateCalcActions()).fetchXeroBusinessCosts(choice)} />
      ) : (
        <BusinessDetail s={s} patch={patch} calc={calc} />
      )}
    </>
  );
}

// ── Step 3 · Vans ───────────────────────────────────────────────────────
const VAN_SOURCES = [
  { value: "xero", label: "Xero" },
  { value: "manual", label: "Enter it" },
  { value: "none", label: "No vans" },
] as const;

export function VansStep({ s, patch, calc, xeroConnected }: StageProps) {
  const onXeroFleet = fleetOnXero(s);
  const xeroOffered = !!xeroConnected || !!s.xeroCosts;
  const source = s.noVehicles ? "none" : onXeroFleet || (s.vehicleSource === "xero" && xeroOffered) ? "xero" : "manual";
  const options = xeroOffered ? VAN_SOURCES : VAN_SOURCES.filter(o => o.value !== "xero");
  const fleet = calc.instVehicle + calc.svcVehicle + calc.adminVehicle;
  const share = (n: number) => (fleet > 0 ? Math.round((n / fleet) * 100) : 0);
  const fi = share(calc.instVehicle), fs = share(calc.svcVehicle), fa = Math.max(0, 100 - fi - fs);
  const byId = new Map(s.staff.map(p => [String(p.id), p]));
  const priced = new Set(calc.staffBreakdown.map(b => String(b.id)));

  return (
    <>
      <StepHead name="Vans">
        <Tray options={options} value={source} ariaLabel="Where the vans' running costs come from"
          onChange={v => {
            if (v === "none") patch({ noVehicles: true });
            else if (v === "xero") patch({ noVehicles: false, vehicleSource: "xero" });
            else patch({ noVehicles: false, vehicleSource: "manual" });
          }} />
      </StepHead>
      {s.noVehicles ? (
        <div className="rc-q"><p className="rc-note">Your rates carry no van costs.</p></div>
      ) : (
        <>
          {onXeroFleet && !xeroConnected && <Disconnected />}
          {fleetSourceMixed(s) && (
            <div className="rc-say">
              <StateWord tone="look">Overheads come from Xero, the vans don&apos;t</StateWord>
              <p>Xero&apos;s vehicle lines left your overheads, so enter the vans&apos; year here or they count nowhere.</p>
              <Button size={32} onClick={() => patch({ vehicleSource: "xero" })}>Use Xero for the vans too</Button>
            </div>
          )}
          {source === "xero" ? (
            <XeroFleetPanel s={s} patch={patch} onFetch={async (choice) => (await rateCalcActions()).fetchXeroBusinessCosts(choice)} />
          ) : (
            <div className="rc-q">
              <div className="rc-two-fields">
                <MoneyField label="What the vans cost to run a year" value={s.simpleVehicle.annual ?? 0}
                  onChange={n => patch({ simpleVehicle: { ...s.simpleVehicle, months: [0, 0, 0], annual: n } })} />
              </div>
            </div>
          )}
          {fleet > 0 && (
            <div className="rc-q">
              <div className="rc-qhead"><h3>{`${money(fleet)} a year, split by who drives`}</h3></div>
              <Bar label={`Install ${fi}%, service ${fs}%, office ${fa}%`} parts={[
                { name: "Install", share: fi, hue: "purple", figure: `${fi}%` },
                { name: "Service", share: fs, hue: "pink", figure: `${fs}%` },
                { name: "Office", share: fa, hue: "grey", figure: `${fa}%` },
              ]} />
            </div>
          )}
          <div className="rc-q">
            <div className="rc-qhead"><h3>In Fleet</h3><LinkButton href="/dashboard/vehicles">Open Fleet</LinkButton></div>
            {s.vehicles.length === 0 ? (
              <p className="rc-note">Fleet has no vans, so the year follows the team&apos;s time.</p>
            ) : (
              <table className="rc-table">
                <thead><tr><th>Van</th><th>Driver</th><th className="rc-r">Install, service, office</th></tr></thead>
                <tbody>
                  {s.vehicles.map(v => {
                    const d = v.assigned_driver_id != null ? byId.get(String(v.assigned_driver_id)) : undefined;
                    const drives = d && priced.has(String(d.id));
                    return (
                      <tr key={v.vehicle_id}>
                        <td><span className="rc-van"><b>{v.vehicle_name}</b>{v.rego_number && <em>{v.rego_number}</em>}</span></td>
                        <td>{d ? d.name : <StateWord tone="look">No driver</StateWord>}</td>
                        <td className="rc-r">{drives ? <SplitBar p={d} /> : "The team's time"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </>
  );
}

// ── Step 4 · Buffer ─────────────────────────────────────────────────────
/* Two buffers. The engine only ever added warranty to defects and callbacks
   to fault-finding, so two figures give the same rates the four did. */
export function BufferStep({ s, patch, jobTime }: StageProps) {
  const install = s.risk.warranty + s.risk.defect;
  const service = s.risk.callback + s.risk.diagnostic;
  const onInstall = jobTime ? jobTime.install : 0;
  return (
    <>
      <StepHead name="Buffer" />
      <div className="rc-q">
        <SettingRow name="Install buffer" line="Warranty returns and defects">
          <Amount label="Install buffer" unit="%" value={install} clamp={between(0, 25)} onChange={n => patch({ risk: { ...s.risk, warranty: n, defect: 0 } })} />
        </SettingRow>
        <SettingRow name="Service buffer" line="Callbacks and finding the fault">
          <Amount label="Service buffer" unit="%" value={service} clamp={between(0, 25)} onChange={n => patch({ risk: { ...s.risk, callback: n, diagnostic: 0 } })} />
        </SettingRow>
      </div>
      {jobTime && onInstall > 0 && (
        <div className="rc-q">
          <Facts sum={false} rows={[
            ["Warranty jobs, the last 12 weeks", hours(jobTime.warranty)],
            ["Of install time", `${((jobTime.warranty / onInstall) * 100).toFixed(1)}%`],
          ]} />
        </div>
      )}
    </>
  );
}

// ── Step 5 · Profit ─────────────────────────────────────────────────────
const MULTS: [string, keyof Multipliers][] = [
  ["After hours", "afterHours"],
  ["Emergency", "emergency"],
];

/** A multiplier to two places, between 1 and 3. */
const multiplier = (n: number) => Math.max(1, Math.min(3, Math.round(n * 100) / 100));

export function ProfitStep({ s, patch, calc }: StageProps) {
  const figure = (k: keyof Multipliers) => (k === "afterHours" ? calc.afterHrs : calc.emergency);
  return (
    <>
      <StepHead name="Profit" />
      <div className="rc-q">
        <SettingRow name="Margin" line="Of the price">
          <Amount label="Margin" unit="%" value={s.profit.margin} clamp={between(0, 60)} onChange={n => patch({ profit: { ...s.profit, margin: n } })} />
        </SettingRow>
        {MULTS.map(([name, k]) => (
          <SettingRow key={k} name={name} line={figure(k) != null ? rate0(figure(k)) : undefined}>
            <Amount label={`${name}, times service`} unit="times service" value={s.multipliers[k]} clamp={multiplier}
              onChange={n => patch({ multipliers: { ...s.multipliers, [k]: n } })} />
          </SettingRow>
        ))}
      </div>
    </>
  );
}
