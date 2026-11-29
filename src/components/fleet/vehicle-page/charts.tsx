"use client";

import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { Tooltip } from "@/components/parts/tooltip";
import { fmtDay } from "@/lib/format/day";
import { dateFromDays } from "@/lib/fleet/map";
import { readings } from "@/lib/fleet/vehicle-page";
import { logIso } from "../vehicle-modal/derive";
import { fmtCost, fmtKm, fmtMoney, fuelEconomy, serviceDueKm, type AiValuation, type VehicleLog, type VehicleWithFacts } from "../logic";

/* A VEHICLE'S CHARTS (Isaac, 29 November 2026: "nicer charts, use fuel
   consumption and mileage etc. look at car vertical maybe", "for idea",
   then "give me some beautiful charts"). Three, each where its facts
   already live:

   Kilometres (Service): the odometer over the last year as one smooth
   line, its last reading a dot with its figure, and where the next service
   falls: the service's distance as a dashed line and the line carried on at
   its pace to meet it. Under it, carVertical's bands, how hard it was
   driven month by month against its own pace: Quiet under half of it, Busy
   over half as much again.

   Fuel use and Spent on fuel (Fuel): every fill a small grey dot, the
   running average of seven fills a smooth line through them, a fill a tenth
   over the vehicle's average an orange dot; and what fuel cost each month.

   Value (Money): Tiff's range as a bar, low to high, her figure on it in
   ink and the book value a tick under it, carVertical's market price.

   DRAWN, NOT DECORATED. The app is flat (no gradient, tint or glow), so
   the care is in the drawing: a curve through the readings rather than a
   zigzag, one dot where the line ends rather than one a reading, type at
   its true size (the plot is drawn at the width it is given, never
   scaled), one figure in the head. Colour is spent on meaning ("colour is
   needed wisely"): kilometres purple, fuel yellow, orange what's worth a
   look, grey what they're measured against. Pointing at the plot says the
   nearest reading in full. */

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = 86_400_000;

/** The width a plot is given, so it's drawn at it; null until measured. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(280, Math.floor(el.clientWidth)));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Four or five round steps between lo and hi. */
function niceScale(lo: number, hi: number, steps = 4) {
  const raw = Math.max(1e-6, (hi - lo) / steps);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const a = Math.floor(lo / step) * step;
  let b = Math.ceil(hi / step) * step;
  if (b === a) b = a + step;
  const ticks: number[] = [];
  for (let v = a; v <= b + step / 1000; v += step) ticks.push(Math.round(v * 1000) / 1000);
  return { lo: a, hi: b, ticks };
}

/** A curve through the points that never overshoots one (monotone cubic). */
export function smoothPath(points: readonly { x: number; y: number }[]): string {
  const p = points.filter((q, i) => i === 0 || q.x > points[i - 1]!.x);
  const n = p.length;
  if (n === 0) return "";
  if (n < 3) return p.map((q, i) => `${i ? "L" : "M"}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join(" ");
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(p[i + 1]!.x - p[i]!.x);
    m.push((p[i + 1]!.y - p[i]!.y) / dx[i]!);
  }
  const t: number[] = [m[0]!];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1]! * m[i]! <= 0 ? 0 : (m[i - 1]! + m[i]!) / 2);
  t.push(m[n - 2]!);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i]! / m[i]!;
    const b = t[i + 1]! / m[i]!;
    const s = a * a + b * b;
    if (s > 9) {
      const tau = 3 / Math.sqrt(s);
      t[i] = tau * a * m[i]!;
      t[i + 1] = tau * b * m[i]!;
    }
  }
  let d = `M${p[0]!.x.toFixed(1)} ${p[0]!.y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i]! / 3;
    d += ` C${(p[i]!.x + h).toFixed(1)} ${(p[i]!.y + t[i]! * h).toFixed(1)} ${(p[i + 1]!.x - h).toFixed(1)} ${(p[i + 1]!.y - t[i + 1]! * h).toFixed(1)} ${p[i + 1]!.x.toFixed(1)} ${p[i + 1]!.y.toFixed(1)}`;
  }
  return d;
}

const kLabel = (v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(v));

/** The months of the last year, oldest first, as day offsets back from today. */
function lastTwelve(today: string) {
  const [ty, tm] = today.split("-").map(Number) as [number, number];
  const t0 = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: 12 }, (_, k) => {
    const i = 11 - k;
    const start = Date.UTC(ty, tm - 1 - i, 1);
    const end = Date.UTC(ty, tm - i, 1);
    return { label: MONTH[new Date(start).getUTCMonth()]!, from: Math.round((t0 - start) / DAY), to: Math.max(0, Math.round((t0 - end) / DAY)) };
  });
}

/** The nearest point to the pointer, by x. */
function nearest(e: PointerEvent<SVGSVGElement>, xs: readonly number[]): number {
  const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
  let best = 0;
  xs.forEach((x, i) => {
    if (Math.abs(x - px) < Math.abs(xs[best]! - px)) best = i;
  });
  return best;
}

/* ---- Kilometres ---- */

/* how hard a month was, against the vehicle's own pace: a trade van's
   usual is its own, so Quiet is under half of it and Busy is half again */
type Drive = "quiet" | "usual" | "busy";
const DRIVE_WORD: Record<Drive, string> = { quiet: "Quiet", usual: "Usual", busy: "Busy" };
const driveOf = (km: number, usual: number): Drive => (km < usual * 0.5 ? "quiet" : km > usual * 1.5 ? "busy" : "usual");

export function MileageChart({ logs, vehicle, today }: { logs: readonly VehicleLog[]; vehicle: VehicleWithFacts; today: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [ref, W] = useWidth<HTMLDivElement>();
  const rs = readings(logs, today)
    .filter((r) => r.log.ago >= 0 && r.log.ago <= 365)
    .slice()
    .reverse(); // oldest first
  if (rs.length < 2) return null;
  const first = rs[0]!;
  const last = rs[rs.length - 1]!;
  const span = first.log.ago - last.log.ago;
  const perDay = span > 0 ? (last.odo - first.odo) / span : 0;
  const due = serviceDueKm(vehicle);
  const toDue = due != null && perDay > 0 && due > last.odo ? Math.round((due - last.odo) / perDay) - last.log.ago : null;
  const ahead = toDue != null && toDue <= 120 ? Math.max(30, toDue + 10) : 30;
  const dueDay = toDue != null ? dateFromDays(toDue, today) : null;
  const drawDue = toDue != null && toDue <= ahead;
  const perMonth = Math.round(perDay * 30.4);
  const months = lastTwelve(today);

  const H = 248;
  const pad = { l: 44, r: 16, t: 28, b: 28 };
  const width = W ?? 880;
  const w = width - pad.l - pad.r;
  const h = H - pad.t - pad.b;
  const ys = niceScale(first.odo, Math.max(last.odo, due != null && drawDue ? due : last.odo));
  const x = (ago: number) => pad.l + ((365 - ago) / (365 + ahead)) * w;
  const y = (odo: number) => pad.t + (1 - (odo - ys.lo) / (ys.hi - ys.lo)) * h;
  const pts = rs.map((r) => ({ r, x: x(r.log.ago), y: y(r.odo) }));
  const end = pts[pts.length - 1]!;

  /* the odometer at a day, read off the line between two readings */
  const at = (ago: number): number | null => {
    if (ago > first.log.ago || ago < last.log.ago) return null;
    for (let i = 1; i < rs.length; i++) {
      const a = rs[i - 1]!;
      const b = rs[i]!;
      if (ago <= a.log.ago && ago >= b.log.ago) {
        const f = a.log.ago === b.log.ago ? 1 : (a.log.ago - ago) / (a.log.ago - b.log.ago);
        return a.odo + (b.odo - a.odo) * f;
      }
    }
    return null;
  };
  /* the months' bands, run together where they say the same; a month the
     readings only partly cover is read at its pace, a month's worth */
  const bands: { from: number; to: number; drive: Drive; km: number[]; months: string[] }[] = [];
  for (const m of months) {
    const from = Math.min(m.from, first.log.ago);
    const to = Math.max(m.to, last.log.ago);
    const a = at(from);
    const b = at(to);
    if (a == null || b == null || from - to <= 0) continue;
    const km = Math.round(((b - a) / (from - to)) * 30.4);
    const kind = driveOf(km, perDay * 30.4);
    const prev = bands[bands.length - 1];
    if (prev && prev.drive === kind && prev.to === m.from) {
      prev.to = m.to;
      prev.km.push(km);
      prev.months.push(m.label);
    } else bands.push({ from: m.from, to: m.to, drive: kind, km: [km], months: [m.label] });
  }
  const hp = hover != null ? pts[hover] : null;

  return (
    <section className="vc-card" aria-labelledby="vc-km-h">
      <div className="vc-head">
        <h2 className="vc-title" id="vc-km-h">
          Kilometres
        </h2>
        <p className="vc-fig">
          <b>{fmtKm(perMonth)} km</b>
          <span>
            a month
            {dueDay ? `, service due about ${fmtDay(dueDay)}` : due != null && due <= last.odo ? ", service overdue" : ""}
          </span>
        </p>
      </div>
      <div className="vc-plot" ref={ref} style={{ minHeight: H + 28 }}>
        {W != null && (
          <>
            <svg
              className="vc-svg"
              width={W}
              height={H}
              viewBox={`0 0 ${W} ${H}`}
              role="img"
              aria-label={`The odometer over the last year, ${fmtKm(first.odo)} to ${fmtKm(last.odo)} km`}
              onPointerMove={(e) => setHover(nearest(e, pts.map((p) => p.x)))}
              onPointerLeave={() => setHover(null)}
            >
              {ys.ticks.map((t) => (
                <g key={t}>
                  <line className="vc-grid" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
                  <text className="vc-tick" x={pad.l - 12} y={y(t) + 4} textAnchor="end">
                    {kLabel(t)}
                  </text>
                </g>
              ))}
              {months.map((m) => (
                <text key={m.label + m.from} className="vc-tick" x={x(m.from) + (x(m.to) - x(m.from)) / 2} y={H - 8} textAnchor="middle">
                  {m.label}
                </text>
              ))}
              {due != null && due >= ys.lo && due <= ys.hi && (
                <g>
                  <line className="vc-due" x1={pad.l} x2={W - pad.r} y1={y(due)} y2={y(due)} />
                  <text className="vc-tick" x={pad.l + 8} y={y(due) - 8} textAnchor="start">
                    {`Service at ${fmtKm(due)} km`}
                  </text>
                </g>
              )}
              {drawDue && due != null && <line className="vc-ahead" x1={end.x} y1={end.y} x2={x(-toDue!)} y2={y(due)} />}
              {drawDue && due != null && <circle className={`vc-duedot${toDue! <= 30 ? " vc-duedot--look" : ""}`} cx={x(-toDue!)} cy={y(due)} r={5} />}
              <path className="vc-line vc-line--km" d={smoothPath(pts)} />
              {hp && <line className="vc-cross" x1={hp.x} x2={hp.x} y1={pad.t} y2={H - pad.b} />}
              {hp && hp !== end && <circle className="vc-dot vc-dot--km" cx={hp.x} cy={hp.y} r={5} />}
              <circle className="vc-dot vc-dot--km" cx={end.x} cy={end.y} r={6} />
              <text className="vc-last" x={end.x} y={end.y - 14} textAnchor="end">
                {`${fmtKm(last.odo)} km`}
              </text>
            </svg>
            {hp && (
              <div className="vc-tipbox" style={{ left: hp.x, top: hp.y }} role="status">
                <b>{fmtKm(hp.r.odo)} km</b>
                <span>{fmtDay(hp.r.on)}</span>
                {hp.r.since != null && <span>{`${hp.r.since >= 0 ? "+" : ""}${fmtKm(hp.r.since)} km since the last`}</span>}
              </div>
            )}
            <div className="vc-bands" aria-label="How hard it was driven">
              {bands.map((b) => (
                <span
                  key={b.from}
                  className={`vc-band vc-band--${b.drive}`}
                  tabIndex={0}
                  aria-label={`${DRIVE_WORD[b.drive]}: ${b.months.map((m, i) => `${m} ${fmtKm(b.km[i]!)} km`).join(", ")}`}
                  style={{ left: x(b.from) + 1, width: Math.max(0, x(b.to) - x(b.from) - 2) }}
                >
                  {DRIVE_WORD[b.drive]}
                  <span className="vc-bandtip" aria-hidden="true">
                    {b.months.map((m, i) => `${m} ${fmtKm(b.km[i]!)} km`).join(", ")}
                  </span>
                </span>
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

/* ---- Fuel ---- */

function FuelUse({ logs, today, avg }: { logs: readonly VehicleLog[]; today: string; avg: number | null }) {
  const [hover, setHover] = useState<number | null>(null);
  const [ref, W] = useWidth<HTMLDivElement>();
  const eco = fuelEconomy([...logs]);
  const fills = logs
    .filter((l) => l.kind === "fuel" && l.ago >= 0 && l.ago <= 365 && typeof eco[l.id] === "number")
    .sort((a, b) => b.ago - a.ago)
    .map((l) => ({ l, e: eco[l.id] as number }));
  if (fills.length < 2) return null;

  const H = 232;
  const pad = { l: 36, r: 16, t: 16, b: 28 };
  const width = W ?? 560;
  const w = width - pad.l - pad.r;
  const h = H - pad.t - pad.b;
  const es = fills.map((p) => p.e);
  const ys = niceScale(Math.floor(Math.min(...es) - 0.5), Math.ceil(Math.max(...es) + 0.5), 4);
  const x = (ago: number) => pad.l + ((365 - ago) / 365) * w;
  const y = (v: number) => pad.t + (1 - (v - ys.lo) / (ys.hi - ys.lo)) * h;
  const over = (e: number) => avg != null && e >= avg * 1.1;
  const xy = fills.map((p) => ({ ...p, x: x(p.l.ago), y: y(p.e) }));
  /* the running average of seven fills, the heavy ones left out of it */
  const run = xy.map((p, i) => {
    const near = xy.slice(Math.max(0, i - 3), i + 4).filter((q) => !over(q.e));
    const mean = near.length ? near.reduce((s, q) => s + q.e, 0) / near.length : p.e;
    return { x: p.x, y: y(mean) };
  });
  const months = lastTwelve(today);
  const hp = hover != null ? xy[hover] : null;

  return (
    <section className="vc-card" aria-labelledby="vc-eco-h">
      <div className="vc-head">
        <h2 className="vc-title" id="vc-eco-h">
          Fuel use
        </h2>
        {avg != null && (
          <p className="vc-fig">
            <b>{avg} L</b>
            <span>per 100 km on average</span>
          </p>
        )}
      </div>
      <div className="vc-plot" ref={ref} style={{ minHeight: H }}>
        {W != null && (
          <>
            <svg
              className="vc-svg"
              width={W}
              height={H}
              viewBox={`0 0 ${W} ${H}`}
              role="img"
              aria-label={`Litres per 100 km at each fill over the last year${avg != null ? `, ${avg} on average` : ""}`}
              onPointerMove={(e) => setHover(nearest(e, xy.map((p) => p.x)))}
              onPointerLeave={() => setHover(null)}
            >
              {ys.ticks.map((t) => (
                <g key={t}>
                  <line className="vc-grid" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
                  <text className="vc-tick" x={pad.l - 12} y={y(t) + 4} textAnchor="end">
                    {t}
                  </text>
                </g>
              ))}
              {months.map((m, i) =>
                W > 640 || i % 2 === 1 ? (
                  <text key={m.label + m.from} className="vc-tick" x={x(m.from) + (x(m.to) - x(m.from)) / 2} y={H - 8} textAnchor="middle">
                    {m.label}
                  </text>
                ) : null,
              )}
              {xy.map((p) => (over(p.e) ? null : <circle key={p.l.id} className="vc-fill" cx={p.x} cy={p.y} r={2.5} />))}
              <path className="vc-line vc-line--fuel" d={smoothPath(run)} />
              {xy.map((p) => (over(p.e) ? <circle key={p.l.id} className="vc-dot vc-dot--look" cx={p.x} cy={p.y} r={6} /> : null))}
              {hp && <line className="vc-cross" x1={hp.x} x2={hp.x} y1={pad.t} y2={H - pad.b} />}
              {hp && !over(hp.e) && <circle className="vc-dot vc-dot--fuel" cx={hp.x} cy={hp.y} r={5} />}
            </svg>
            {hp && (
              <div className="vc-tipbox" style={{ left: hp.x, top: hp.y }} role="status">
                <b>{hp.e} L per 100 km</b>
                {avg != null && over(hp.e) && <span>{`${Math.round((hp.e / avg - 1) * 100)}% over its average`}</span>}
                <span>{fmtDay(logIso(hp.l, today))}</span>
                <span>{[typeof hp.l.litres === "number" ? `${hp.l.litres} litres` : null, hp.l.station].filter(Boolean).join(", ")}</span>
              </div>
            )}
          </>
        )}
      </div>
      <ul className="vc-key" aria-label="Key">
        <li>
          <span className="vc-kdot" aria-hidden="true" />
          A fill
        </li>
        <li>
          <span className="vc-kline" aria-hidden="true" />
          Running average of seven fills
        </li>
        {xy.some((p) => over(p.e)) && (
          <li>
            <span className="vc-kdot vc-kdot--look" aria-hidden="true" />
            A tenth or more over its average
          </li>
        )}
      </ul>
    </section>
  );
}

export function FuelCharts({ logs, today }: { logs: readonly VehicleLog[]; today: string }) {
  const fills = logs.filter((l) => l.kind === "fuel" && l.ago >= 0 && l.ago <= 365);
  const months = lastTwelve(today).map((m, i, all) => ({
    ...m,
    cost: fills
      .filter((f) => f.ago <= m.from && (i === all.length - 1 ? f.ago >= 0 : f.ago > m.to) && typeof f.cost === "number")
      .reduce((s, f) => s + (f.cost as number), 0),
  }));
  const spent = months.reduce((s, m) => s + m.cost, 0);

  /* the average is the litres over the distance, not an average of fills */
  const withOdo = fills.filter((f) => typeof f.odo === "number" && (f.litres ?? 0) > 0).sort((a, b) => b.ago - a.ago);
  const dist = withOdo.length > 1 ? (withOdo[withOdo.length - 1]!.odo as number) - (withOdo[0]!.odo as number) : 0;
  const litres = withOdo.slice(1).reduce((s, f) => s + (f.litres as number), 0);
  const avg = dist > 0 ? Math.round((litres / dist) * 1000) / 10 : null;
  /* a month on its own is a figure, not a chart: Spent on fuel waits for two */
  const drawSpend = months.filter((m) => m.cost > 0).length >= 2;
  if (withOdo.length < 3 && !drawSpend) return null;

  const most = Math.max(1, ...months.map((m) => m.cost));
  const top = months.reduce((b, m, i) => (m.cost > months[b]!.cost ? i : b), 0);
  const paid = months.filter((m) => m.cost > 0).length;
  const mean = paid > 0 ? spent / paid : 0;

  return (
    <div className="vc-two">
      <FuelUse logs={logs} today={today} avg={avg} />
      {drawSpend && (
        <section className="vc-card" aria-labelledby="vc-spend-h">
          <div className="vc-head">
            <h2 className="vc-title" id="vc-spend-h">
              Spent on fuel
            </h2>
            <p className="vc-fig">
              <b>{fmtMoney(Math.round(spent))}</b>
              <span>{`in the last twelve months${mean > 0 ? `, ${fmtMoney(Math.round(mean))} a month` : ""}`}</span>
            </p>
          </div>
          <div className="vc-cols" role="list" aria-label="Fuel by month">
            {mean > 0 && (
              <span className="vc-mean" style={{ bottom: `calc(25px + (100% - 45px) * ${mean / most})` }} aria-hidden="true">
                <i />
                <span>Average</span>
              </span>
            )}
            {months.map((m, i) => (
              <Tooltip key={m.label + m.from} label={`${m.label}: ${fmtCost(m.cost)}`}>
                <span className="vc-col" role="listitem" tabIndex={0} aria-label={`${m.label}: ${fmtCost(m.cost)}`}>
                  <span className="vc-n">{i === top ? fmtMoney(Math.round(m.cost)) : ""}</span>
                  <span className="vc-bar" style={{ height: `${(m.cost / most) * 100}%` }} />
                  <span className="vc-m">{m.label}</span>
                </span>
              </Tooltip>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/* ---- Value ---- */

export function ValueRange({ valuation, book }: { valuation: AiValuation | null; book: number | null }) {
  if (!valuation) return null;
  const lo = Math.min(valuation.low, book ?? valuation.low);
  const hi = Math.max(valuation.high, book ?? valuation.high);
  const pad = (hi - lo) * 0.12 || 1000;
  const a = lo - pad;
  const b = hi + pad;
  const at = (v: number) => `${((v - a) / (b - a)) * 100}%`;
  return (
    <div className="vc-range" role="img" aria-label={`Tiff's value ${fmtMoney(valuation.point)}, between ${fmtMoney(valuation.low)} and ${fmtMoney(valuation.high)}${book ? `; book value ${fmtMoney(book)}` : ""}`}>
      <div className="vc-rtrack">
        <span className="vc-rband" style={{ left: at(valuation.low), width: `calc(${at(valuation.high)} - ${at(valuation.low)})` }} />
        <span className="vc-rpoint" style={{ left: at(valuation.point) }}>
          <span className="vc-rfig">{fmtMoney(valuation.point)}</span>
        </span>
        {book != null && (
          <span className={`vc-rbook${book < valuation.low || book > valuation.high ? " vc-rbook--off" : ""}`} style={{ left: at(book) }}>
            <span className="vc-rbooklab">Book {fmtMoney(book)}</span>
          </span>
        )}
      </div>
      <div className="vc-rends">
        <span style={{ left: at(valuation.low) }}>
          <b>{fmtMoney(valuation.low)}</b> lowest
        </span>
        <span style={{ left: at(valuation.high) }}>
          <b>{fmtMoney(valuation.high)}</b> highest
        </span>
      </div>
    </div>
  );
}
