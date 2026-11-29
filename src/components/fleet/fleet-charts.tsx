"use client";

import Link from "next/link";
import { Fade } from "@/components/parts/fade";
import { Tooltip } from "@/components/parts/tooltip";
import { fmtDay } from "@/lib/format/day";
import { dateFromDays } from "@/lib/fleet/map";
import { vehicleTitle } from "@/lib/fleet/vehicle-page";
import { vehiclePageHref } from "@/lib/shell/links";
import { fmtKm, fmtMoney, type AiValuation, type Vehicle, type VehicleLog } from "./logic";

/* THE FLEET IN TWO CHARTS, over Team › Vehicles' rows (Isaac, 29 November
   2026: "give me som dat charts"). Two questions the fleet's own records
   answer today: what falls due when, and what each vehicle is worth. The
   logs are too thin yet for fuel or kilometres over time.

   COLOUR IS SPENT ON MEANING (Isaac, 29 November 2026: "colour is needed
   wisely"). Renewals: the twelve months from this one, a column each, grey
   for what's further off, orange for what falls due inside the business's
   warning window, and anything already late in a column of its own in red,
   told by its column and its word as well (red and orange are close for a
   colour-blind reader). The count over each column; pointing at one names
   each renewal, its kind and its date. Kilometres are purple and fuel
   yellow, wherever they're drawn; orange marks what's worth a look.

   Worth: a bar a vehicle, Tiff's value, the book value a tick of ink where
   one was entered, the figure at the bar's end, the most valuable first.
   Each row opens the vehicle. */

export type RenewalKind = "rego" | "ctp" | "insurance";

export const RENEWAL_LABEL: Record<RenewalKind, string> = { rego: "Rego", ctp: "Green slip", insurance: "Insurance" };
const KINDS: RenewalKind[] = ["rego", "ctp", "insurance"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type DueItem = { vehicle: Vehicle; kind: RenewalKind; on: string; days: number };
export type DueColumn = { key: string; label: string; year: number | null; late: boolean; items: DueItem[] };

const daysOf = (v: Vehicle, k: RenewalKind) => (k === "rego" ? v.regoDays : k === "ctp" ? v.ctpDays : v.insuranceDays);

/** The late column, then the twelve months from today's, each holding what
    falls due in it. Anything further out than twelve months isn't drawn. */
export function renewalColumns(vehicles: readonly Vehicle[], today: string): DueColumn[] {
  const [ty, tm] = today.split("-").map(Number) as [number, number];
  const late: DueColumn = { key: "late", label: "Late", year: null, late: true, items: [] };
  const months: DueColumn[] = Array.from({ length: 12 }, (_, i) => {
    const m = (tm - 1 + i) % 12;
    const y = ty + Math.floor((tm - 1 + i) / 12);
    return { key: `${y}-${m + 1}`, label: MONTH[m]!, year: m === 0 || i === 0 ? y : null, late: false, items: [] };
  });
  for (const v of vehicles) {
    if (v.status === "sold") continue;
    for (const kind of KINDS) {
      const days = daysOf(v, kind);
      if (days == null) continue;
      const on = dateFromDays(days, today);
      const item = { vehicle: v, kind, on, days };
      if (days < 0) {
        late.items.push(item);
        continue;
      }
      const [y, m] = on.split("-").map(Number) as [number, number];
      const i = (y - ty) * 12 + (m - tm);
      if (i >= 0 && i < 12) months[i]!.items.push(item);
    }
  }
  for (const c of [late, ...months]) c.items.sort((a, b) => a.days - b.days);
  return [late, ...months];
}

function itemLine(d: DueItem): string {
  const plate = d.vehicle.plate.trim();
  return `${RENEWAL_LABEL[d.kind]}, ${vehicleTitle(d.vehicle)}${plate ? ` ${plate}` : ""}, ${d.days < 0 ? "ran out" : "due"} ${fmtDay(d.on)}`;
}

export function RenewalsChart({ vehicles, today, warnDays }: { vehicles: readonly Vehicle[]; today: string; warnDays: number }) {
  const cols = renewalColumns(vehicles, today);
  const shown = cols[0]!.items.length > 0 ? cols : cols.slice(1);
  const next = cols.slice(1).flatMap((c) => c.items)[0] ?? null;
  const late = cols[0]!.items.length;
  const soonCount = cols.slice(1).reduce((n, c) => n + c.items.filter((d) => d.days <= warnDays).length, 0);
  const nextKind = next ? RENEWAL_LABEL[next.kind].toLowerCase() : "";
  return (
    <section className="flc-card flc-card--wide" aria-labelledby="flc-ren-h">
      <div className="flc-head">
        <h2 className="flc-title" id="flc-ren-h">
          Renewals
        </h2>
        <p className="flc-fact">
          {late > 0 ? (
            <b className="flc-total flc-late">{late === 1 ? "1 late" : `${late} late`}</b>
          ) : (
            <b className="flc-total">{next ? fmtDay(next.on) : "Nothing due"}</b>
          )}
          {next ? (late > 0 ? `next ${nextKind} ${fmtDay(next.on)}` : `next ${nextKind}`) : "in the next twelve months"}
        </p>
      </div>
      {/* a disc a renewal, stacked in the month it falls due; each opens its vehicle */}
      <div className="flc-months" role="list" aria-label="Renewals by month">
        {shown.map((c) => (
          <div
            key={c.key}
            className={`flc-month${c.late ? " flc-month--late" : ""}`}
            role="listitem"
            aria-label={`${c.label}${c.year ? ` ${c.year}` : ""}: ${c.items.length === 0 ? "nothing due" : `${c.items.length} due`}`}
          >
            <span className="flc-dots">
              {c.items.map((d) => (
                <Tooltip key={`${d.vehicle.id}-${d.kind}`} label={itemLine(d)}>
                  <Link
                    className={`flc-disc flc-disc--${c.late ? "late" : d.days <= warnDays ? "soon" : "later"}`}
                    href={vehiclePageHref(d.vehicle.id)}
                    aria-label={itemLine(d)}
                  />
                </Tooltip>
              ))}
            </span>
            <span className="flc-m">
              {c.label}
              {c.year && <span className="flc-y">{c.year}</span>}
            </span>
          </div>
        ))}
      </div>
      {soonCount > 0 && (
        <ul className="flc-key" aria-label="Key">
          <li>
            <span className="flc-kdot flc-disc--soon" aria-hidden="true" />
            {`Due in the next ${warnDays} days`}
          </li>
          <li>
            <span className="flc-kdot flc-disc--later" aria-hidden="true" />
            Later
          </li>
        </ul>
      )}
    </section>
  );
}

export function WorthChart({ vehicles, values }: { vehicles: readonly Vehicle[]; values: Record<string, AiValuation> }) {
  const rows = vehicles
    .filter((v) => v.status !== "sold")
    .map((v) => ({ v, tiff: values[v.id] ?? null, book: v.value > 0 ? v.value : null }))
    .map((r) => ({ ...r, worth: r.tiff?.point ?? r.book }))
    .filter((r): r is typeof r & { worth: number } => r.worth != null)
    .sort((a, b) => b.worth - a.worth);
  if (rows.length === 0) return null;
  const most = Math.max(...rows.map((r) => Math.max(r.tiff?.high ?? r.worth, r.book ?? 0)));
  /* a round scale, a line every $10,000 (every $25,000 past $100,000) */
  const step = most > 100_000 ? 25_000 : 10_000;
  const top = Math.max(step, Math.ceil(most / step) * step);
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const total = rows.reduce((s, r) => s + r.worth, 0);
  const anyBook = rows.some((r) => r.book != null && r.tiff != null);
  const anyOff = rows.some((r) => r.book != null && r.tiff != null && (r.book < r.tiff.low || r.book > r.tiff.high));
  const at = (n: number) => `${(n / top) * 100}%`;
  return (
    <section className="flc-card" aria-labelledby="flc-worth-h">
      <div className="flc-head">
        <h2 className="flc-title" id="flc-worth-h">
          Worth
        </h2>
        <p className="flc-fact">
          <b className="flc-total">{fmtMoney(total)}</b> across {rows.length} vehicle{rows.length === 1 ? "" : "s"}
        </p>
      </div>
      <ul className="flc-wrows">
        <li className="flc-wgrid" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} style={{ left: at(t) }}>
              <em>{t === 0 ? "$0" : `$${t / 1000}k`}</em>
            </span>
          ))}
        </li>
        {rows.map(({ v, tiff, book, worth }) => {
          const plate = v.plate.trim();
          const tip = [
            tiff ? `Tiff: ${fmtMoney(tiff.low)} to ${fmtMoney(tiff.high)}` : "Not valued by Tiff",
            book != null ? `Book value ${fmtMoney(book)}` : "No book value entered",
          ].join(". ");
          return (
            <li key={v.id}>
              <Tooltip label={tip}>
                <Link className="flc-wrow" href={vehiclePageHref(v.id)}>
                  <Fade className="flc-wname">
                    {vehicleTitle(v)}
                    {plate && <span className="flc-wplate"> {plate}</span>}
                  </Fade>
                  <span className="flc-wtrack">
                    {tiff && <span className="flc-wband" style={{ left: at(tiff.low), width: `calc(${at(tiff.high)} - ${at(tiff.low)})` }} />}
                    <span className={`flc-wdot${tiff ? "" : " flc-wdot--book"}`} style={{ left: at(worth) }} />
                    {book != null && tiff && <span className={`flc-wbook${book < tiff.low || book > tiff.high ? " flc-wbook--off" : ""}`} style={{ left: at(book) }} />}
                  </span>
                  <span className="flc-wfig">{fmtMoney(worth)}</span>
                </Link>
              </Tooltip>
            </li>
          );
        })}
      </ul>
      <ul className="flc-key" aria-label="Key">
        <li>
          <span className="flc-kdot" aria-hidden="true" />
          Tiff&apos;s value
        </li>
        <li>
          <span className="flc-sw flc-sw--tiff" aria-hidden="true" />
          Her range
        </li>
        {anyBook && (
          <li>
            <span className="flc-tick" aria-hidden="true" />
            Book value
          </li>
        )}
        {anyOff && (
          <li>
            <span className="flc-tick flc-tick--off" aria-hidden="true" />
            Book outside her range
          </li>
        )}
      </ul>
    </section>
  );
}

/* ---- Driving: how far each goes, and what it burns ---- */

type DriveRow = { v: Vehicle; perMonth: number; eco: number | null; spent: number };

export function drivingRows(vehicles: readonly Vehicle[], logs: readonly VehicleLog[]): DriveRow[] {
  const out: DriveRow[] = [];
  for (const v of vehicles) {
    if (v.status === "sold" || !v.motorised) continue;
    const mine = logs.filter((l) => l.vehicleId === v.id && l.ago >= 0 && l.ago <= 365);
    const odo = mine.filter((l) => typeof l.odo === "number").sort((a, b) => b.ago - a.ago);
    if (odo.length < 2) continue;
    const span = odo[0]!.ago - odo[odo.length - 1]!.ago;
    if (span < 28) continue;
    const dist = (odo[odo.length - 1]!.odo as number) - (odo[0]!.odo as number);
    const fills = mine.filter((l) => l.kind === "fuel" && typeof l.odo === "number" && (l.litres ?? 0) > 0).sort((a, b) => b.ago - a.ago);
    const fdist = fills.length > 1 ? (fills[fills.length - 1]!.odo as number) - (fills[0]!.odo as number) : 0;
    const litres = fills.slice(1).reduce((s, f) => s + (f.litres as number), 0);
    out.push({
      v,
      perMonth: Math.round((dist / span) * 30.4),
      eco: fdist > 0 ? Math.round((litres / fdist) * 1000) / 10 : null,
      spent: mine.filter((l) => l.kind === "fuel" && typeof l.cost === "number").reduce((s, l) => s + (l.cost as number), 0),
    });
  }
  return out.sort((a, b) => b.perMonth - a.perMonth);
}

export function DrivingChart({ vehicles, logs }: { vehicles: readonly Vehicle[]; logs: readonly VehicleLog[] }) {
  const rows = drivingRows(vehicles, logs);
  if (rows.length === 0) return null;
  const most = Math.max(...rows.map((r) => r.perMonth));
  const ecos = rows.map((r) => r.eco).filter((e): e is number => e != null);
  const ecoLo = Math.min(...ecos);
  const ecoHi = Math.max(...ecos);
  const total = rows.reduce((s, r) => s + r.perMonth, 0);
  const spent = rows.reduce((s, r) => s + r.spent, 0);
  const fleetEco = ecos.length ? ecos.reduce((a, b) => a + b, 0) / ecos.length : null;
  /* thirstier than the fleet by a tenth or more is worth a look */
  const thirsty = (e: number) => fleetEco != null && e >= fleetEco * 1.1;
  return (
    <section className="flc-card" aria-labelledby="flc-drive-h">
      <div className="flc-head">
        <h2 className="flc-title" id="flc-drive-h">
          Driving
        </h2>
        <p className="flc-fact">
          <b className="flc-total">{fmtKm(total)} km</b> a month across {rows.length} vehicle{rows.length === 1 ? "" : "s"}
          {spent > 0 && `, ${fmtMoney(Math.round(spent))} on fuel this year`}
        </p>
      </div>
      <div className="flc-drows" role="table" aria-label="Kilometres a month and fuel use, by vehicle">
        <div className="flc-drow flc-drow--head" role="row">
          <span role="columnheader">Vehicle</span>
          <span role="columnheader">Kilometres a month</span>
          <span role="columnheader" className="flc-num">
            Fuel use
          </span>
          <span role="columnheader" className="flc-num">
            Fuel cost
          </span>
        </div>
        {rows.map((r) => {
          const plate = r.v.plate.trim();
          return (
            <Link key={r.v.id} className="flc-drow" role="row" href={vehiclePageHref(r.v.id)}>
              <Fade className="flc-wname">
                {vehicleTitle(r.v)}
                {plate && <span className="flc-wplate"> {plate}</span>}
              </Fade>
              <span className="flc-dkm" role="cell">
                <span className="flc-dbar" style={{ width: `${(r.perMonth / most) * 100}%` }} />
                <span className="flc-dfig">{fmtKm(r.perMonth)}</span>
              </span>
              <span className="flc-num flc-deco" role="cell">
                {r.eco == null ? (
                  <span className="flc-quiet">Not enough fills</span>
                ) : (
                  <>
                    <span className="flc-etrack" aria-hidden="true">
                      <span className={`flc-edot${thirsty(r.eco) ? " flc-edot--look" : ""}`} style={{ left: ecoHi > ecoLo ? `${((r.eco - ecoLo) / (ecoHi - ecoLo)) * 100}%` : "50%" }} />
                    </span>
                    <span className={thirsty(r.eco) ? "flc-look" : undefined}>{r.eco} L/100 km</span>
                  </>
                )}
              </span>
              <span className="flc-num" role="cell">
                {r.spent > 0 ? fmtMoney(Math.round(r.spent)) : <span className="flc-quiet">None logged</span>}
              </span>
            </Link>
          );
        })}
      </div>
      <ul className="flc-key" aria-label="Key">
        <li>
          <span className="flc-sw flc-sw--km" aria-hidden="true" />
          Kilometres a month
        </li>
        <li>
          <span className="flc-kdot flc-kdot--fuel" aria-hidden="true" />
          Fuel use, thriftiest to thirstiest
        </li>
        {fleetEco != null && rows.some((r) => r.eco != null && thirsty(r.eco)) && (
          <li>
            <span className="flc-kdot flc-kdot--look" aria-hidden="true" />
            {`A tenth or more over the fleet's ${Math.round(fleetEco * 10) / 10} L/100 km`}
          </li>
        )}
      </ul>
    </section>
  );
}
