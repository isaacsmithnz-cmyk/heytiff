"use client";

/* PLANNING, THE YEAR (Isaac, 15 December 2026, B on
   https://claude.ai/artifact/MiEVqUSPtcWQdndRVUqsLq: "dispatch style page
   then planning as a seperate one?", then "Planning first"). The Schedule
   is the dispatch board, the days; Planning is the months. Twelve of them
   across, a half each column: how booked each month is, the projects with
   their months and their booked days, the maintenance due and when, who's
   away. To plan down the right as the Schedule's Jobs are (rule 19): a job
   dragged onto a half is planned for it; pressed, it opens the form, which
   is also how a bar is changed or taken off (rule 51). Lib/planning/year is
   the pure half. */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useContext, useMemo, useState, useTransition, type CSSProperties, type DragEvent, type ReactNode } from "react";
import { Button } from "@/components/parts/button";
import { Chooser } from "@/components/parts/chooser";
import { Dialog } from "@/components/parts/dialog";
import { Field } from "@/components/parts/field";
import { Fade } from "@/components/parts/fade";
import { Dot, StateWord, stateTone, type Tone } from "@/components/parts/state";
import { WindowsContext } from "@/components/records/records-context";
import { jobPageHref } from "@/lib/shell/links";
import { HALVES, halfEnds, halfStarts, stretchFor, stretchWords, type MaintLine, type MaintState, type PlanBar, type PlanJob } from "@/lib/planning/year";
import { PLAN_STAGES } from "@/lib/planning/stages";
import type { PlanningYear } from "@/lib/planning/year-query";
import { changePlan, planJob, removePlan } from "@/app/actions/planning";
import { PlanningTray } from "./planning-tray";
import "./planning.css";

const MAINT: Record<MaintState, { word: string; tone: Tone }> = {
  late: { word: "Late", tone: "wrong" },
  due: { word: "Due", tone: "look" },
  planned: { word: "Planned", tone: "info" },
  booked: { word: "Booked", tone: "good" },
  done: { word: "Done", tone: "good" },
};

/* the counts' rows, in the order they need a look */
const COUNT_ROWS = [
  { key: "late", word: "Late" },
  { key: "due", word: "Due" },
  { key: "planned", word: "Planned" },
  { key: "booked", word: "Booked" },
  { key: "done", word: "Done" },
] as const;

const FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const dayWords = (d: string) => `${Number(d.slice(8, 10))} ${FULL[Number(d.slice(5, 7)) - 1]!.slice(0, 3)} ${d.slice(0, 4)}`;
const daysWord = (n: number) => (n === 1 ? "1 working day" : `${n} working days`);
const monthWords = (d: string) => `${FULL[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

/** a job's column on the grid: the label's, then the halves */
const span = (from: number, to: number): CSSProperties => ({ gridColumn: `${from + 2} / ${to + 3}` });

type Editing = { job: PlanJob; bar: PlanBar | null; from: number; to: number; stage: string };

export function YearBoard({ data, canPlan }: { data: PlanningYear; canPlan: boolean }) {
  const router = useRouter();
  const host = useContext(WindowsContext);
  const toast = (text: string, undo?: () => void) => host?.toast(text, undo);
  const [pending, start] = useTransition();
  const [over, setOver] = useState<number | null>(null);
  const [eachJob, setEachJob] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState<string | null>(null);

  const jobsById = useMemo(() => new Map(data.toPlan.map((t) => [t.job.uuid, t.job])), [data.toPlan]);

  const halfOptions = useMemo(
    () =>
      Array.from({ length: HALVES }, (_, h) => ({
        value: String(h),
        label: `${h % 2 === 0 ? "Early" : "Late"} ${monthWords(halfStarts(data.first, h))}`,
      })),
    [data.first]
  );
  const monthOptions = useMemo(() => data.months.map((m, i) => ({ value: String(i * 2), label: monthWords(`${m.key}-01`) })), [data.months]);
  const stageOptions = [{ value: "", label: "No stage yet" }, ...PLAN_STAGES.map((s) => ({ value: s, label: s }))];

  const run = (work: () => Promise<void>) => start(async () => {
    await work();
    router.refresh();
  });

  const plan = (job: PlanJob, h: number) => {
    if (!canPlan) return;
    /* maintenance is planned by the month, a project by the half */
    const s = job.kind === "maintenance" ? { startsOn: halfStarts(data.first, h - (h % 2)), endsOn: halfEnds(data.first, h - (h % 2) + 1) } : stretchFor(data.first, h);
    run(async () => {
      const r = await planJob({ jobUuid: job.uuid, ...s, stage: null });
      if (!r.ok) return void toast(r.error);
      toast(`${job.number ?? job.client} planned for ${stretchWords(s.startsOn, s.endsOn)}`, () =>
        run(async () => {
          const back = await removePlan(r.id);
          if (!back.ok) toast(back.error);
        })
      );
    });
  };

  const onDrop = (e: DragEvent, h: number) => {
    e.preventDefault();
    setOver(null);
    const job = jobsById.get(e.dataTransfer.getData("text/plain"));
    if (job) plan(job, h);
  };
  const dropProps = (h: number) =>
    canPlan
      ? {
          onDragOver: (e: DragEvent) => {
            if (!e.dataTransfer.types.includes("text/plain")) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
            if (over !== h) setOver(h);
          },
          onDragLeave: () => setOver((o) => (o === h ? null : o)),
          onDrop: (e: DragEvent) => onDrop(e, h),
        }
      : {};

  const save = () => {
    if (!editing) return;
    const month = editing.job.kind === "maintenance";
    const from = month ? editing.from - (editing.from % 2) : Math.min(editing.from, editing.to);
    const to = month ? from + 1 : Math.max(editing.from, editing.to);
    const body = { startsOn: halfStarts(data.first, from), endsOn: halfEnds(data.first, to), stage: editing.job.kind === "project" ? editing.stage || null : null };
    run(async () => {
      const r = editing.bar ? await changePlan({ id: editing.bar.id, ...body }) : await planJob({ jobUuid: editing.job.uuid, ...body });
      if (!r.ok) return void setError(r.error);
      setEditing(null);
      setError(null);
      toast(`${editing.job.number ?? editing.job.client} planned for ${stretchWords(body.startsOn, body.endsOn)}`);
    });
  };

  const takeOff = () => {
    if (!editing?.bar) return;
    const bar = editing.bar;
    const job = editing.job;
    run(async () => {
      const r = await removePlan(bar.id);
      if (!r.ok) return void setError(r.error);
      setEditing(null);
      setError(null);
      toast(`Plan taken off ${job.number ?? job.client}`, () =>
        run(async () => {
          if (!r.was) return;
          const back = await planJob(r.was);
          if (!back.ok) toast(back.error);
        })
      );
    });
  };

  const open = (job: PlanJob, bar: PlanBar | null, h = 0) => {
    if (!canPlan) return;
    setError(null);
    setEditing({ job, bar, from: bar?.from ?? h, to: bar?.to ?? h, stage: bar?.stage ?? "" });
  };

  const monthHeads = data.months.map((m, i) => (
    <div key={m.key} className={`pl-mh${i === 0 ? " pl-now" : ""}`} style={span(i * 2, i * 2 + 1)}>
      {m.label}
    </div>
  ));

  /* the drop cells under a row: every half, the one under the hand lit */
  const cells = (label: string) =>
    Array.from({ length: HALVES }, (_, h) => (
      <div key={h} className={`pl-cell${h % 2 ? " pl-cell--late" : ""}${over === h ? " pl-cell--over" : ""}`} style={{ gridColumn: h + 2, gridRow: 1 }} aria-hidden="true" data-label={label} {...dropProps(h)} />
    ));

  const nothing = data.projects.length === 0 && data.maintenance.length === 0 && data.toPlan.length === 0;

  return (
    <div className="wrap sc pl">
      <header className="sc-head">
        <h1 className="sc-h1">Planning</h1>
        <PlanningTray value="year" />
        <span className="sc-fact">
          {monthWords(halfStarts(data.first, 0))} to {monthWords(halfStarts(data.first, HALVES - 1))}
        </span>
      </header>

      {!data.ready && canPlan ? (
        <p className="pl-note">
          <StateWord tone="look">Planning isn&apos;t set up yet</StateWord>
          {"The year reads from ServiceM8, but a month planned here won't stay until it is."}
        </p>
      ) : null}

      <div className="sc-body">
        <div className="pl-year" aria-busy={pending}>
          <div className="pl-row pl-row--heads">
            <div className="pl-label" />
            {monthHeads}
          </div>

          <div className="pl-row pl-row--load">
            <div className="pl-label">
              <b>Booked</b>
              <span>Of the team&apos;s hours</span>
            </div>
            {data.load.map((m, i) => (
              <div key={m.key} className="pl-load" style={span(i * 2, i * 2 + 1)}>
                {m.pct === null || m.bookedMinutes === 0 ? (
                  <span className="pl-quiet">{m.bookedMinutes > 0 ? `${Math.round(m.bookedMinutes / 60)} h` : ""}</span>
                ) : (
                  <>
                    <span className="pl-track" aria-hidden="true">
                      <em style={{ width: `${Math.min(100, m.pct)}%` }} className={m.pct > 100 ? "pl-over" : undefined} />
                    </span>
                    <span className={m.pct > 100 ? "pl-fig pl-fig--over" : "pl-fig"}>{m.pct}%</span>
                  </>
                )}
              </div>
            ))}
          </div>

          <h2 className="pl-sect">Projects</h2>
          {data.projects.length === 0 ? (
            <div className="pl-row pl-row--empty">
              <div className="pl-label pl-quiet">
                {data.categories.project.length ? "No project has a month yet: drag one from To plan." : "No ServiceM8 category reads as a project."}
              </div>
              {cells("Projects")}
            </div>
          ) : (
            data.projects.map((p) => (
              <div key={p.job.uuid} className="pl-row">
                <JobLabel job={p.job} under={p.next ? `Next on ${dayWords(p.next)}` : p.bars.length ? stretchWords(p.bars[0]!.startsOn, p.bars[p.bars.length - 1]!.endsOn) : null} />
                {cells(p.job.client)}
                {p.booked.map((b) => (
                  <span key={`b${b.h}`} className={`pl-days sc-card--${p.job.hue}`} style={{ ...span(b.h, b.h), gridRow: 1 }} role="img" aria-label={`${b.days} ${b.days === 1 ? "day" : "days"} booked`}>
                    {b.days}
                  </span>
                ))}
                {p.bars.map((bar) => (
                  <button
                    key={bar.id}
                    type="button"
                    className={`pl-bar sc-card--${p.job.hue}${bar.stage ? "" : " pl-bar--plain"}`}
                    style={{ ...span(bar.from, bar.to), gridRow: 1 }}
                    onClick={() => open(p.job, bar)}
                    disabled={!canPlan}
                    aria-label={`${p.job.number ?? p.job.client}: ${bar.stage ?? "Planned"}, ${stretchWords(bar.startsOn, bar.endsOn)}`}
                  >
                    <Fade>{bar.stage ?? "Planned"}</Fade>
                  </button>
                ))}
              </div>
            ))
          )}

          <h2 className="pl-sect">
            <span>
              Maintenance <span className="pl-sectn">{data.maintenance.length} open, {data.categories.maintenance.join(", ") || "no category reads as maintenance"}</span>
            </span>
            {data.maintenance.length ? (
              <Button kind="quiet" size={32} onClick={() => setEachJob((v) => !v)} aria-expanded={eachJob}>
                {eachJob ? "Hide each job" : "Show each job"}
              </Button>
            ) : null}
          </h2>
          {/* a row a state, its word and dot in the label (rule 17), each month's figure under its month */}
          {data.maintenance.length === 0 && !data.counts.some((c) => c.done) ? (
            <div className="pl-row pl-row--empty">
              <div className="pl-label pl-quiet">
                {data.categories.maintenance.length ? "No maintenance work order is open." : "No ServiceM8 category reads as maintenance."}
              </div>
              {cells("Maintenance")}
            </div>
          ) : (
            COUNT_ROWS.filter((r) => data.counts.some((c) => c[r.key] > 0)).map((r) => (
              <div key={r.key} className="pl-row pl-row--count">
                <div className="pl-label">
                  <StateWord tone={MAINT[r.key].tone}>{r.word}</StateWord>
                </div>
                {cells(r.word)}
                {data.counts.map((c, i) =>
                  c[r.key] ? (
                    <span key={c.key} className="pl-fig pl-countn" style={{ ...span(i * 2, i * 2 + 1), gridRow: 1 }}>
                      {c[r.key]}
                    </span>
                  ) : null
                )}
              </div>
            ))
          )}
          {eachJob
            ? data.maintenance.map((l) => <MaintRow key={l.job.uuid} line={l} cells={cells(l.job.client)} onOpen={() => open(l.job, l.planId ? { id: l.planId, stage: null, from: l.h, to: l.h, startsOn: l.day, endsOn: l.day } : null, l.h)} canPlan={canPlan} />)
            : null}

          <h2 className="pl-sect">Away</h2>
          {data.shut.length ? (
            <div className="pl-row">
              <div className="pl-label">
                <b>Shut</b>
                <span>Holidays and close-downs</span>
              </div>
              {data.shut.map((s) => (
                <span key={s.h} className="pl-away" style={{ ...span(s.h, s.h), gridRow: 1 }} role="img" aria-label={`${s.days} ${s.days === 1 ? "day" : "days"}${s.label ? `: ${s.label}` : ""}`}>
                  {s.days}
                </span>
              ))}
            </div>
          ) : null}
          {data.away.length === 0 && data.shut.length === 0 ? (
            <div className="pl-row pl-row--empty">
              <div className="pl-label pl-quiet">Nobody has time off in ServiceM8.</div>
            </div>
          ) : (
            data.away.map((a) => (
              <div key={a.staffUuid} className="pl-row">
                <div className="pl-label">
                  <b>{a.name}</b>
                  <span>{daysWord(a.marks.reduce((n, m) => n + m.days, 0))} off</span>
                </div>
                {a.marks.map((m) => (
                  <span key={m.h} className="pl-away" style={{ ...span(m.h, m.h), gridRow: 1 }} role="img" aria-label={`${m.days} ${m.days === 1 ? "day" : "days"}${m.label ? `: ${m.label}` : ""}`}>
                    {m.days}
                  </span>
                ))}
              </div>
            ))
          )}

          {nothing ? <p className="pl-note">Nothing to plan: no open work order in a project or maintenance category.</p> : null}
        </div>

        <aside className="sc-jobsp pl-dock" aria-label="To plan">
          <div className="pl-dockh">
            <h3>To plan</h3>
            <span className="pl-quiet">{canPlan ? "Drag onto a month" : "No month or day yet"}</span>
          </div>
          {data.toPlan.length === 0 ? (
            <p className="sc-off">Every job has a month.</p>
          ) : (
            <ul className="sc-jobs" aria-label="Jobs to plan">
              {data.toPlan.map(({ job, why }) => (
                <li key={job.uuid}>
                  <button
                    type="button"
                    className={`sc-job sc-jobc sc-card--${job.hue}`}
                    draggable={canPlan}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", job.uuid);
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    onClick={() => (canPlan ? open(job, null, 0) : router.push(jobPageHref(job.uuid)))}
                    aria-label={`${job.number ?? ""} ${job.client}${canPlan ? ", plan it" : ""}`}
                  >
                    <span className="sc-band">
                      <b>{job.number ?? ""}</b>
                    </span>
                    <span className="sc-bkb">
                      <Fade className="sc-bkc">{job.client}</Fade>
                      <Fade className="sc-bks">{[job.category, job.suburb].filter(Boolean).join(", ")}</Fade>
                      <span className="sc-bks">{why === "no-history" ? "No service on record" : job.wonOn ? `Won ${dayWords(job.wonOn)}` : "Won"}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>

      {editing ? (
        <Dialog
          heading={`Plan ${editing.job.number ?? editing.job.client}`}
          under={[editing.job.client, editing.job.suburb].filter(Boolean).join(", ")}
          onClose={() => setEditing(null)}
          foot={
            <>
              {editing.bar ? (
                <Button kind="delete" size={36} onClick={takeOff} disabled={pending}>
                  Take off plan
                </Button>
              ) : null}
              <Button kind="main" size={36} onClick={save} disabled={pending}>
                Save plan
              </Button>
            </>
          }
        >
          <div className="pl-form">
            {editing.job.kind === "project" ? (
              <Field label="Stage">
                <Chooser aria-label="Stage" options={stageOptions} value={editing.stage} onChange={(v) => setEditing({ ...editing, stage: v })} />
              </Field>
            ) : null}
            {editing.job.kind === "maintenance" ? (
              <Field label="Month" error={error}>
                <Chooser aria-label="Month" options={monthOptions} value={String(editing.from - (editing.from % 2))} onChange={(v) => setEditing({ ...editing, from: Number(v), to: Number(v) + 1 })} />
              </Field>
            ) : (
              <>
                <Field label="From">
                  <Chooser aria-label="From" options={halfOptions} value={String(editing.from)} onChange={(v) => setEditing({ ...editing, from: Number(v) })} />
                </Field>
                <Field label="To" error={error}>
                  <Chooser aria-label="To" options={halfOptions} value={String(editing.to)} onChange={(v) => setEditing({ ...editing, to: Number(v) })} />
                </Field>
              </>
            )}
            <Link className="pl-open" href={jobPageHref(editing.job.uuid)}>
              Open job
            </Link>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}

function JobLabel({ job, under }: { job: PlanJob; under: ReactNode }) {
  return (
    <Link className={`pl-label pl-job sc-card--${job.hue}`} href={jobPageHref(job.uuid)}>
      <span className="sc-cn">{job.number ?? ""}</span>
      <span className="pl-jobb">
        <Fade className="pl-jobc">{job.client}</Fade>
        {under ? <span className="pl-jobs">{under}</span> : null}
      </span>
    </Link>
  );
}

function MaintRow({ line, cells, onOpen, canPlan }: { line: MaintLine; cells: ReactNode; onOpen: () => void; canPlan: boolean }) {
  const s = MAINT[line.state];
  const when =
    line.state === "booked"
      ? `Booked ${dayWords(line.day)}`
      : line.state === "late"
        ? `Due ${monthWords(line.day)}`
        : line.state === "due"
          ? `Due ${monthWords(line.day)}`
          : `Planned ${monthWords(line.day)}`;
  return (
    <div className="pl-row pl-row--maint">
      <JobLabel
        job={line.job}
        under={
          <>
            <StateWord tone={s.tone}>{s.word}</StateWord>
            <Fade className="pl-jobw">{`${when}${line.lastDone ? `, last done ${dayWords(line.lastDone)}` : ""}`}</Fade>
          </>
        }
      />
      {cells}
      <button
        type="button"
        className="pl-dot"
        style={{ ...span(line.h, line.h), gridRow: 1 }}
        onClick={onOpen}
        disabled={!canPlan || line.state === "booked"}
        aria-label={`${line.job.number ?? line.job.client}: ${s.word}, ${when}`}
      >
        <Dot hue={stateTone(s.tone)} />
      </button>
    </div>
  );
}
