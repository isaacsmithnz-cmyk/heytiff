"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Button, IconButton } from "@/components/parts/button";
import { Tray } from "@/components/parts/tabs";
import { loadMoneyWeeks } from "@/app/actions/home-dash";
import { change, moneyPeriods, MONEY_VIEWS, weekPeriods, type Money, type MoneyFacts, type MoneyPeriod, type MoneyView } from "@/lib/dashboard/money-periods";

/* HOME'S MONEY CARD (Isaac, 8 December 2026, of the chart gallery: "your
   best one might have been 11", "slider", "by month, by year"; then "too
   many charts", so one chart; 9 December, "far, far nicer"; 10 December,
   "Yes, build it" to https://claude.ai/artifact/TUJMwUrhpqMa3EoqDZ1Pi5).

   One figure and one chart that move together. On the left the period
   picked: its name, its income as the screen's one big figure, how it
   compares, the profit before tax, and how much of the income that kept
   against what the business's rate aims for. On the right the income of
   every period as a bar, its profit at the bar's foot in green, the one
   picked in ink; a slider under the bars, ‹ › and Now. Week, Month, Quarter
   and Year in a tray. It opens on this month so far.

   The figures are Xero's profit & loss (lib/dashboard/money-server): Home
   never waits for them, and Week is asked for only when it's pressed. */

const money = (v: number) => `${v < 0 ? "−" : ""}$${Math.abs(Math.round(v)).toLocaleString("en-AU")}`;
const kM = (v: number) =>
  v >= 1e6 ? `$${(v / 1e6).toFixed(2).replace(/0$/, "").replace(/\.0$/, "")}M` : v >= 1e5 ? `$${Math.round(v / 1000)}k` : `$${(v / 1000).toFixed(1).replace(/\.0$/, "")}k`;
function niceMax(v: number): number {
  if (v <= 0) return 1000;
  const e = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / e;
  return (f <= 1.5 ? 1.5 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 3 ? 3 : f <= 4 ? 4 : f <= 5 ? 5 : f <= 6 ? 6 : f <= 8 ? 8 : 10) * e;
}
const showLabel = (i: number, n: number, k: number) => i === n - 1 || (i % k === 0 && n - 1 - i >= Math.ceil(k / 2));

export function HomeMoneyCard({ facts, error, target }: { facts: MoneyFacts | null; error: string | null; target: number }) {
  const [view, setView] = useState<MoneyView>("month");
  const [weeks, setWeeks] = useState<{ today: string; weeks: Record<string, Money> } | null>(null);
  const [weekErr, setWeekErr] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const periods = useMemo<MoneyPeriod[]>(() => {
    if (view === "week") return weeks ? weekPeriods(weeks.today, weeks.weeks) : [];
    return facts ? moneyPeriods(view, facts) : [];
  }, [view, facts, weeks]);
  const [sel, setSel] = useState<number | null>(null);
  const at = sel == null || sel >= periods.length ? periods.length - 1 : sel;

  const pick = (v: MoneyView) => {
    setView(v);
    setSel(null);
    if (v === "week" && !weeks && !asking) {
      setAsking(true);
      setWeekErr(null);
      void loadMoneyWeeks()
        .then((r) => (r.ok ? setWeeks({ today: r.today, weeks: r.weeks }) : setWeekErr(r.error)))
        .catch(() => setWeekErr("Xero didn't answer. Try again in a moment."))
        .finally(() => setAsking(false));
    }
  };

  if (!facts)
    return (
      <section className="hb-card hb-money hb-money--none" aria-label="Income and profit">
        <p className="hb-money-why">
          <b>Income and profit come from Xero.</b> {error ?? "Xero didn't answer."}
        </p>
        {error === "Xero isn't connected." || error === "The Xero connection needs reconnecting." ? (
          <Button kind="xero" size={32} href="/dashboard/admin/integrations#xero">
            {error === "Xero isn't connected." ? "Connect Xero" : "Reconnect Xero"}
          </Button>
        ) : null}
      </section>
    );

  const p = periods[at];
  return (
    <section className="hb-card hb-money" aria-label="Income and profit">
      <div className="hb-m-left">
        <div className="hb-m-nav">
          <IconButton glyph="earlier" label="Earlier" size={32} disabled={!p || at === 0} onClick={() => setSel(Math.max(0, at - 1))} />
          <IconButton glyph="later" label="Later" size={32} disabled={!p || at === periods.length - 1} onClick={() => setSel(Math.min(periods.length - 1, at + 1))} />
          <Button kind="second" size={32} disabled={!p || at === periods.length - 1} onClick={() => setSel(null)}>
            Now
          </Button>
        </div>
        {p ? <Figures p={p} target={target} /> : <p className="hb-m-wait">{weekErr ?? "Asking Xero for the weeks"}</p>}
      </div>
      <div className="hb-m-right">
        <div className="hb-m-head">
          <div className="hb-m-key" aria-hidden="true">
            <span>
              <i className="hb-key-inc" />
              Income
            </span>
            <span>
              <i className="hb-key-pr" />
              Profit before tax
            </span>
          </div>
          <span className="hb-sp" />
          <Tray options={MONEY_VIEWS.map((v) => ({ value: v.key, label: v.label }))} value={view} onChange={pick} ariaLabel="By" />
        </div>
        {periods.length > 0 ? <Plot periods={periods} at={at} view={view} onPick={setSel} /> : <div className="hb-m-plot" />}
      </div>
    </section>
  );
}

function Figures({ p, target }: { p: MoneyPeriod; target: number }) {
  const pc = p.income > 0 ? (p.profit / p.income) * 100 : null;
  const c = p.cmp ? change(p.income, p.cmp.income) : null;
  return (
    <>
      <div className="hb-m-per">
        <b>{p.label}</b>
        <span>{p.sub}</span>
      </div>
      <div className="hb-m-big">{money(p.income)}</div>
      <div className="hb-m-cmp">
        Income
        {c && p.cph ? (
          c.way === "same" ? (
            <>, the same {p.cph.replace(/^than/, "as")}</>
          ) : (
            <>
              , <span className={c.way === "up" ? "hb-up" : "hb-dn"}>{c.pct}% {c.way === "up" ? "more" : "less"}</span> {p.cph}
            </>
          )
        ) : !p.cmp && p.cph === "the first year on record" ? (
          <>, the first year on record</>
        ) : null}
      </div>
      <div className="hb-m-w">
        <b>{money(p.profit)}</b> profit before tax
      </div>
      {pc != null ? (
        <div className="hb-m-w">
          <b>{pc.toFixed(1)}%</b> kept as profit,{" "}
          <span className={pc >= target ? "hb-up" : "hb-dn"}>
            {pc >= target ? "over" : "under"} the {target}% your rate aims for
          </span>
        </div>
      ) : null}
    </>
  );
}

/* the bars and the slider: income as a bar, its profit green at its foot,
   the one picked in ink; the slider's stops sit under the bars' middles */
function Plot({ periods, at, view, onPick }: { periods: MoneyPeriod[]; at: number; view: MoneyView; onPick: (i: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  const H = 160;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || 600));
    ro.observe(el);
    setW(el.clientWidth || 600);
    return () => ro.disconnect();
  }, []);
  const n = periods.length;
  const L = 44, T = 16, x0 = L + 16, x1 = w - 16;
  const sl = n > 1 ? (x1 - x0) / (n - 1) : x1 - x0;
  const x = (i: number) => (n > 1 ? x0 + sl * i : (x0 + x1) / 2);
  const bw = Math.max(6, Math.min(24, sl * 0.56));
  const top = niceMax(Math.max(...periods.map((p) => p.income), 0) * 1.04);
  const y = (v: number) => T + (H - T) * (1 - v / top);
  const y0 = y(0);
  const r = bw >= 12 ? 4 : 3;
  const bar = (cx: number, yi: number, h: number) => {
    if (h <= 0) return "";
    const rr = Math.min(r, bw / 2, h);
    const xl = cx - bw / 2;
    return `M${xl} ${yi + h}V${yi + rr}Q${xl} ${yi} ${xl + rr} ${yi}H${xl + bw - rr}Q${xl + bw} ${yi} ${xl + bw} ${yi + rr}V${yi + h}Z`;
  };
  const k = view === "quarter" ? 2 : Math.ceil(n / 8);

  const track = useRef<HTMLDivElement>(null);
  const drag = useRef(false);
  const stopAt = useCallback(
    (clientX: number) => {
      const t = track.current?.getBoundingClientRect();
      if (!t || n < 2) return n - 1;
      return Math.round(Math.max(0, Math.min(1, (clientX - t.left) / t.width)) * (n - 1));
    },
    [n]
  );
  const down = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    onPick(stopAt(e.clientX));
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current) onPick(stopAt(e.clientX));
  };
  const up = () => {
    drag.current = false;
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    if (step) {
      e.preventDefault();
      onPick(Math.max(0, Math.min(n - 1, at + step)));
    } else if (e.key === "Home") {
      e.preventDefault();
      onPick(0);
    } else if (e.key === "End") {
      e.preventDefault();
      onPick(n - 1);
    }
  };
  const pos = n > 1 ? (at / (n - 1)) * 100 : 0;
  const p = periods[at];

  return (
    <>
      <div className="hb-m-plot" ref={box}>
        <svg viewBox={`0 0 ${w} ${H}`} width={w} height={H} role="img" aria-label={`Income and profit before tax, by ${view}`}>
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line x1={L} x2={w} y1={y(top * f)} y2={y(top * f)} className="hb-gline" />
              <text x={L - 8} y={y(top * f) + 4} className="hb-axis">
                {f ? kM(top * f) : "0"}
              </text>
            </g>
          ))}
          {periods.map((q, i) => {
            const pr = Math.max(0, Math.min(q.profit, q.income));
            const yi = y(Math.max(0, q.income));
            const yp = y(pr);
            return (
              <g key={i} className={i === at ? "hb-bar hb-bar--on" : "hb-bar"}>
                <path className="hb-bar-inc" d={bar(x(i), yi, Math.max(0, yp - 1 - yi))} />
                <rect className="hb-bar-pr" x={x(i) - bw / 2} y={yp + 1} width={bw} height={Math.max(0, y0 - yp - 1)} />
              </g>
            );
          })}
          {periods.map((q, i) => (
            <rect key={`h${i}`} className="hb-hit" x={x(i) - sl / 2} y={0} width={sl} height={H} onClick={() => onPick(i)} aria-hidden="true" />
          ))}
        </svg>
      </div>
      <div
        className="hb-track"
        ref={track}
        style={{ marginLeft: x0, marginRight: w - x1 }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <div className="hb-rail" />
        <div className="hb-fill" style={{ width: `${pos}%` }} />
        {periods.map((q, i) =>
          showLabel(i, n, k) ? (
            <span key={i} className={i === at ? "hb-ml hb-ml--on" : "hb-ml"} style={{ left: `${n > 1 ? (i / (n - 1)) * 100 : 0}%` }}>
              {i === n - 1 && q.partial ? "So far" : q.short}
            </span>
          ) : null
        )}
        <div
          className="hb-knob"
          style={{ left: `${pos}%` }}
          role="slider"
          tabIndex={0}
          aria-label="Period"
          aria-valuemin={1}
          aria-valuemax={n}
          aria-valuenow={at + 1}
          aria-valuetext={p?.label}
          onKeyDown={key}
        />
      </div>
    </>
  );
}
