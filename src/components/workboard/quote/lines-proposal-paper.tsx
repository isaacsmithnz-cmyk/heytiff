"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Letterhead } from "@/components/org/letterhead";
import { useOrgBrand } from "@/components/studio/summary/use-org-brand";
import type { OrgBrand } from "@/lib/org/brand";
import { capacityOf } from "@/lib/quotes/brands";
import type { ChoiceNames } from "@/lib/quotes/choices";
import { againstFirst, type QuoteLine } from "@/lib/quotes/lines";
import { breakdownWordsFor, proposalOf, stageAmounts, type LinesProposal } from "@/lib/quotes/lines-proposal";
import { choiceRow, optionBreakdown, type Breakdown } from "@/lib/quotes/breakdown";
import { PAYMENT_PRESETS, PAYMENT_PRESET_KEYS, type PaymentPreset, type PaymentStage } from "@/lib/quotes/payment";
import type { QuotePrice } from "@/lib/quotes/quote-price-server";
import type { QuoteNote } from "@/lib/templates/settings";
import { themeVars } from "@/lib/org/theme";
import { fmtAud } from "@/lib/workboard/project-money";
import { RichTyped, type PhotoUrl } from "./marked";
import { Typed, TypedList } from "./typed";

/* THE PROPOSAL, FOR A QUOTE BUILT ON ITS LINES (slice 7.1, mock-up screen 7,
   Isaac 2026-10-07: "the price should not be first… each option… clear
   scope… written summary… what's included on each one").

   Option by option, price last: each option's summary, the work by area,
   what's included, its equipment (the unit lines, a change from option 1
   tagged), the customer's choices on it, then its price; then the choice,
   what isn't included, payment by stage with each option's amount, the
   business's notes, and the sign-off.

   The words are the quote's own (lines-proposal.ts), each block edited in
   place; every figure is the lines', read as the paper is drawn. */

type Props = {
  proposal: LinesProposal | null;
  lines: QuoteLine[];
  /** each unit line's cooling kW as the server read it off the maker's
      pack or the price book (fit-server.ts coolingOf), by line id */
  coolKw?: Readonly<Record<string, number>> | null;
  price: QuotePrice | null | undefined;
  /** the customer's choices, by name (choices.ts): what each does to the
      price comes with the price, as `price.choices` */
  choices?: readonly ChoiceNames[] | null;
  optionNames: string[];
  noteLibrary: QuoteNote[];
  paymentTerms: Record<PaymentPreset, { label: string; stages: PaymentStage[] }> | null;
  title: string;
  client: string | null;
  site: string | null;
  preparedBy: string | null;
  jobNumber: string | null;
  busy: boolean;
  onSave: (patch: Partial<LinesProposal>) => void;
  /** drawn to read, not to type on: the Price tab's preview and the PDF */
  readOnly?: boolean;
  /** one of the paper's own choices pressed beside it (the quote tab's
      panel): its editor opens here, and comes into view */
  editAsk?: { block: "choice" | "payment" | "notes"; n: number } | null;
  /** the business's brand as the server read it: the PDF's print page has
      no session to ask for it with (app/print/quote) */
  brand?: OrgBrand;
  /** the job's photos, by id, with their addresses: a photo put on the
      proposal is drawn from here; null while they're still coming */
  photos?: readonly { id: string; url: string | null }[] | null;
  /** the block Tiff's check is on (review.ts): outlined, and brought into view */
  spot?: string | null;
  /** what's kept from Tiff's check with a reason, said to the customer */
  qualifications?: readonly string[];
};

type Block = "intro" | "notIncluded" | "payment" | "choice" | "notes" | `summary-${number}` | `work-${number}` | `included-${number}`;

const today = () => new Date().toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" });

/** A block of the proposal's words, edited where it sits. */
function Editable({ label, editing, onEdit, children, editor, readOnly = false }: { label: string; editing: boolean; onEdit: () => void; children: ReactNode; editor: ReactNode; readOnly?: boolean }) {
  return (
    <div className={editing ? "lp-ed on" : "lp-ed"}>
      {editing ? editor : children}
      {!editing && !readOnly && (
        <button type="button" className="lp-edit" aria-label={`Edit ${label}`} onClick={onEdit}>
          Edit
        </button>
      )}
    </div>
  );
}

const quiet = (words: string) => <p className="lp-none">{words}</p>;

/** What an alternative out of the price does to it, as the paper says
    money: "+$419.10", "−$1,899.50". */
const altFigure = (cents: number | undefined) => (cents == null ? "" : cents > 0 ? `+${fmtAud(cents)}` : cents < 0 ? `−${fmtAud(-cents)}` : "No change");

export function LinesProposalPaper(props: Props) {
  const { lines, price, busy, onSave } = props;
  const ro = !!props.readOnly;
  const brand = useOrgBrand(props.brand);
  const [editing, setEditing] = useState<Block | null>(null);
  const [asked, setAsked] = useState(0);
  const paperRef = useRef<HTMLElement>(null);
  const ask = props.editAsk ?? null;
  if (ask && !ro && ask.n !== asked) {
    setAsked(ask.n);
    setEditing(ask.block);
  }
  const askedBlock = ask?.block ?? null;
  const spot = props.spot ?? null;
  const spotted = (...blocks: string[]) => (spot && blocks.includes(spot) ? " lp-spot" : "");
  useEffect(() => {
    if (spot) paperRef.current?.querySelector(`[data-block="${spot}"]`)?.scrollIntoView?.({ block: "center" });
  }, [spot]);
  useEffect(() => {
    if (asked === 0 || !askedBlock) return;
    paperRef.current?.querySelector(`[data-block="${askedBlock}"]`)?.scrollIntoView?.({ block: "center" });
  }, [asked, askedBlock]);
  const p = props.proposal ?? proposalOf({});
  const options = Math.max(1, ...lines.map((l) => l.optionIndex + 1));
  const priced = price && price.ok ? price.options : [];
  const save = (patch: Partial<LinesProposal>) => {
    onSave(patch);
    setEditing(null);
  };
  const optionWords = (i: number) => p.options[i] ?? { summary: "", areas: [], included: [] };
  const setOption = (i: number, change: Partial<LinesProposal["options"][number]>) =>
    save({ options: Array.from({ length: options }, (_, j) => (j === i ? { ...optionWords(j), ...change } : optionWords(j))) });
  const nameOf = (i: number) => props.optionNames[i] || priced[i]?.name || `Option ${i + 1}`;
  const choices = props.choices ?? [];
  const diffs = price && price.ok ? (price.choices?.diffs ?? null) : null;
  /* one option and its own choices: what the customer picks is in those,
     and a table to choose one option of one says nothing */
  const choiceTable = options > 1 || !choices.some((c) => c.option === 0);
  const terms = props.paymentTerms ?? PAYMENT_PRESETS;
  const photosKnown = props.photos != null;
  const photoUrl: PhotoUrl = (id) => props.photos?.find((ph) => ph.id === id)?.url ?? null;

  return (
    <article ref={paperRef} className="lp-paper" aria-label="The proposal" style={themeVars(brand.color)}>
      <header className="lp-lh">
        <Letterhead brand={brand} />
        <div className="lp-lh-r">
          <b>{props.jobNumber ? `Quote ${props.jobNumber}` : "Quote"}</b>
          <span>{today()}</span>
        </div>
      </header>

      <div className="lp-parties">
        <div>
          <span>Prepared for</span>
          <b>{props.client ?? "–"}</b>
        </div>
        <div>
          <span>Site</span>
          <b>{props.site ?? "–"}</b>
        </div>
        <div>
          <span>Prepared by</span>
          <b>{props.preparedBy ?? "–"}</b>
        </div>
      </div>

      {/* typed where it sits, as on a page in Word (the Price overhaul, 18 November 2026) */}
      <div className={`lp-intro${spotted("title", "intro")}`} data-block="intro">
        <Typed as="h2" value={p.title || props.title} label="The proposal's title" readOnly={ro} onSave={(title) => save({ title })} />
        <RichTyped
          name="intro"
          value={p.intro}
          label="The introduction"
          empty="No introduction written yet."
          readOnly={ro}
          photoUrl={photoUrl}
          photosKnown={photosKnown}
          onSave={(intro) => save({ intro })}
        />
      </div>

      {Array.from({ length: options }, (_, i) => {
        const w = optionWords(i);
        const units = lines.filter((l) => l.optionIndex === i && l.kind === "unit");
        const o = priced[i];
        /* the price as rows, where the switch is on (breakdown.ts): the
           choices are in it, each alternative at its whole price */
        const bd = p.breakdown && o && price && price.ok ? optionBreakdown({ option: i, lines, build: o.build, choices, price: price.choices ?? null, words: breakdownWordsFor(p, i) }) : null;
        return (
          <section key={i} className="lp-opt" aria-label={`Option ${i + 1}`}>
            <header>
              <b className="lp-num">{i + 1}</b>
              <div>
                <span>{`Option ${i + 1}`}</span>
                <h3>{nameOf(i)}</h3>
              </div>
            </header>
            <div className={spotted(`summary-${i}`).trim() || undefined} data-block={`summary-${i}`}>
              <RichTyped
                name={`summary-${i}`}
                className="lp-osum"
                value={w.summary}
                label={`Option ${i + 1}'s summary`}
                empty="No summary written yet."
                readOnly={ro}
                photoUrl={photoUrl}
                photosKnown={photosKnown}
                onSave={(summary) => setOption(i, { summary })}
              />
            </div>
            <div className="lp-ocols">
              <div className={`lp-work${spotted(`work-${i}`)}`} data-block={`work-${i}`}>
                <h4 className="lp-oh">The work</h4>
                {w.areas.length === 0 && (
                  <TypedList items={[]} label={`Option ${i + 1}'s work`} empty="Not written yet." readOnly={ro} onSave={(items) => setOption(i, { areas: [{ name: "", items }] })} />
                )}
                {w.areas.map((a, k) => (
                  <div key={k} className="lp-scope">
                    {a.name && (
                      <Typed
                        as="h4"
                        value={a.name}
                        label={`Option ${i + 1}, the name of area ${k + 1}`}
                        readOnly={ro}
                        onSave={(name) => setOption(i, { areas: w.areas.map((x, j) => (j === k ? { ...x, name } : x)) })}
                      />
                    )}
                    <TypedList
                      items={a.items}
                      label={a.name || `Option ${i + 1}'s work`}
                      readOnly={ro}
                      onSave={(items) => setOption(i, { areas: w.areas.map((x, j) => (j === k ? { ...x, items } : x)).filter((x) => x.name || x.items.length) })}
                    />
                  </div>
                ))}
              </div>
              <aside className={`lp-inc${spotted(`included-${i}`)}`} data-block={`included-${i}`}>
                <h4 className="lp-oh">Included</h4>
                <TypedList className="lp-in" items={w.included} label={`What option ${i + 1} includes`} empty="Not written yet." readOnly={ro} onSave={(included) => setOption(i, { included })} />
              </aside>
            </div>
            {units.length > 0 && (
              <table className={`lp-eq${spotted(`units-${i}`)}`} data-block={`units-${i}`}>
                <thead>
                  <tr>
                    <th>Where</th>
                    <th>Unit</th>
                    <th>Model</th>
                    <th className="r">Cooling</th>
                  </tr>
                </thead>
                <tbody>
                  {units.map((u) => {
                    const vs = againstFirst(u, lines);
                    const kw = capacityOf(u.name, u.code ?? "", props.coolKw?.[u.id]);
                    return (
                      <tr key={u.id}>
                        <td>{u.system || "–"}</td>
                        <td>
                          {u.qty > 1 ? `${u.name} × ${u.qty}` : u.name}
                          {i > 0 && vs !== "same" && <em className="lp-tag">{vs === "added" ? "Added" : "Changed"}</em>}
                        </td>
                        <td>{u.code ?? "–"}</td>
                        <td className="r">{kw != null ? `${kw.toFixed(1)} kW` : ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {bd ? (
              <BreakdownSection
                b={bd}
                option={i}
                readOnly={ro}
                spot={spotted(`breakdown-${i}`)}
                /* the panel's Customer picks brings the choices into view, here in the breakdown */
                block={bd.choices.length ? (choiceTable ? `choices-${i}` : "choice") : `breakdown-${i}`}
                onSave={(key, words) => save({ breakdownWords: withRowWords(p.breakdownWords, i, key, words) })}
              />
            ) : (
              choices.some((c) => c.option === i) && (
              /* THE CUSTOMER'S CHOICES (Isaac, 29 November 2026: "Yes, build
                 it" to the Proposal board): each choice a small label over
                 its alternatives, the one in the price ticked and Included,
                 each other what it adds or takes off, ex GST. Drawn, never
                 pressed: a price changes only in Breakdown (decision 4) */
              <section
                className="lp-chs"
                aria-label={`Option ${i + 1}'s choices`}
                /* the panel's Customer picks brings them into view, with no table of options to edit */
                data-block={choiceTable ? `choices-${i}` : "choice"}
              >
                <h4 className="lp-oh">Your choices</h4>
                {choices
                  .filter((c) => c.option === i)
                  .map((c) => (
                    <div key={c.key} className="lp-chg" role="group" aria-label={c.name}>
                      <b>{c.name}</b>
                      <ul>
                        {c.alts.map((a, j) => (
                          <li key={j} className={j === c.inPrice ? "on" : undefined}>
                            <i className={j === c.inPrice ? "lp-tick on" : "lp-tick"} aria-hidden="true" />
                            <span>{a.name}</span>
                            <em>{j === c.inPrice ? "Included" : altFigure(diffs?.[c.key]?.[j])}</em>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                <div className="lp-chtot">
                  <span>Your total, as ticked</span>
                  <b>
                    {o ? fmtAud(o.build.exGstCents) : "–"} <small>+ GST</small>
                  </b>
                </div>
              </section>
              )
            )}
            <footer className="lp-price">
              <span>{`Option ${i + 1}`}</span>
              <b>
                {o ? fmtAud(o.build.exGstCents) : "–"} <small>+ GST</small>
              </b>
              <em>{o ? `${fmtAud(o.build.incGstCents)} inc GST` : ""}</em>
            </footer>
          </section>
        );
      })}

      {choiceTable && (
        <section className={`lp-sec${spotted("choice")}`} aria-label="Your choice" data-block="choice">
          <Editable
            readOnly={ro}
            label="how the client chooses"
            editing={editing === "choice"}
            onEdit={() => setEditing("choice")}
            editor={
              <div className="lp-box">
                <select className="wb2-fi" value={p.choice} aria-label="How the client chooses" onChange={(e) => save({ choice: e.target.value === "any" ? "any" : "one" })}>
                  <option value="one">They choose one option</option>
                  <option value="any">They tick any they want</option>
                </select>
              </div>
            }
          >
            <h3 className="lp-ph">
              Your choice <span>{p.choice === "any" ? "Tick any you want" : "Choose one"}</span>
            </h3>
          </Editable>
          <table className="lp-table">
            <thead>
              <tr>
                <th aria-label="Pick" />
                <th>Option</th>
                <th className="r">Ex GST</th>
                <th className="r">GST</th>
                <th className="r">Inc GST</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: options }, (_, i) => (
                <tr key={i}>
                  <td>
                    <i className={p.choice === "any" ? "lp-pick tick" : "lp-pick"} aria-hidden="true" />
                  </td>
                  <td>{`${i + 1}. ${nameOf(i)}`}</td>
                  <td className="r">{priced[i] ? fmtAud(priced[i]!.build.exGstCents) : "–"}</td>
                  <td className="r">{priced[i] ? fmtAud(priced[i]!.build.gstCents) : "–"}</td>
                  <td className="r">
                    <b>{priced[i] ? fmtAud(priced[i]!.build.incGstCents) : "–"}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className={`lp-sec${spotted("notIncluded")}`} aria-label="Not included" data-block="notIncluded">
        <h3 className="lp-ph">Not included</h3>
        <TypedList className="lp-ex" items={p.notIncluded} label="What isn't included" empty="Not written yet." readOnly={ro} onSave={(notIncluded) => save({ notIncluded })} />
      </section>

      {/* kept from Tiff's check with a reason (review.ts): said, not typed */}
      {(props.qualifications ?? []).length > 0 && (
        <section className={`lp-sec${spotted("qualifications")}`} aria-label="Qualifications" data-block="qualifications">
          <h3 className="lp-ph">Qualifications</h3>
          <ul className="lp-ex">
            {props.qualifications!.map((q, k) => (
              <li key={k}>{q}</li>
            ))}
          </ul>
        </section>
      )}

      <section className={`lp-sec${spotted("payment")}`} aria-label="Payment" data-block="payment">
        <Editable
          readOnly={ro}
          label="the payment stages"
          editing={editing === "payment"}
          onEdit={() => setEditing("payment")}
          editor={
            <div className="lp-box">
              <select
                className="wb2-fi"
                value={p.payment.preset}
                aria-label="The payment stages"
                onChange={(e) => {
                  const preset = (PAYMENT_PRESET_KEYS as readonly string[]).includes(e.target.value) ? (e.target.value as PaymentPreset) : "domestic_small";
                  save({ payment: { preset, stages: terms[preset].stages.map((s) => ({ ...s })) } });
                }}
              >
                {PAYMENT_PRESET_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {terms[k].label}
                  </option>
                ))}
              </select>
            </div>
          }
        >
          <h3 className="lp-ph">Payment</h3>
        </Editable>
        <table className="lp-table">
          <thead>
            <tr>
              <th>Stage</th>
              <th className="r">Share</th>
              {Array.from({ length: options }, (_, i) => (
                <th key={i} className="r">{`Option ${i + 1}, inc GST`}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {p.payment.stages.map((s, k) => (
              <tr key={k}>
                <td>{s.when}</td>
                <td className="r">{s.percent == null ? "–" : `${s.percent}%`}</td>
                {Array.from({ length: options }, (_, i) => {
                  const amount = priced[i] ? stageAmounts(p.payment.stages, priced[i]!.build.incGstCents)[k] : null;
                  return (
                    <td key={i} className="r">
                      {amount == null ? "–" : fmtAud(amount)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className={`lp-sec${spotted("notes")}`} aria-label="Notes" data-block="notes">
        <Editable
          readOnly={ro}
          label="the notes"
          editing={editing === "notes"}
          onEdit={() => setEditing("notes")}
          editor={<NotesBox library={props.noteLibrary} picked={p.notes} busy={busy} onCancel={() => setEditing(null)} onSave={(notes) => save({ notes })} />}
        >
          <h3 className="lp-ph">Notes</h3>
          {props.noteLibrary.filter((n) => n.always || p.notes.includes(n.key)).length === 0 && quiet("No notes on this proposal.")}
          {props.noteLibrary
            .filter((n) => n.always || p.notes.includes(n.key))
            .map((n) => (
              <div key={n.key} className="lp-note">
                <b>{n.heading}</b>
                <ul>
                  {n.lines.map((l, k) => (
                    <li key={k}>{l}</li>
                  ))}
                </ul>
              </div>
            ))}
        </Editable>
      </section>

      <section className="lp-sec" aria-label="Accepting this quote">
        <h3 className="lp-ph">Accepting this quote</h3>
        <div className="lp-sign">
          <div>Name</div>
          <div>Signature</div>
          <div>Date</div>
          <div>Option</div>
        </div>
      </section>
    </article>
  );
}

function NotesBox({ library, picked, busy, onSave, onCancel }: { library: QuoteNote[]; picked: string[]; busy: boolean; onSave: (keys: string[]) => void; onCancel: () => void }) {
  const [on, setOn] = useState(new Set(picked));
  return (
    <div className="lp-box">
      <ul className="lp-notepick">
        {library.map((n) => (
          <li key={n.key}>
            <label>
              <input
                type="checkbox"
                checked={n.always || on.has(n.key)}
                disabled={n.always}
                onChange={(e) =>
                  setOn((s) => {
                    const x = new Set(s);
                    if (e.target.checked) x.add(n.key);
                    else x.delete(n.key);
                    return x;
                  })
                }
              />
              {n.heading}
            </label>
          </li>
        ))}
      </ul>
      <div className="wb2-jqacts">
        <button type="button" className="pbtn ghost sm" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="pbtn ghost sm qp-go" disabled={busy} onClick={() => onSave([...on])}>
          Save
        </button>
      </div>
    </div>
  );
}

/** The breakdown's typed words with one row's changed, by "<option>:<row key>". */
function withRowWords(all: LinesProposal["breakdownWords"] | undefined, option: number, key: string, words: { name: string; detail: string }) {
  const out = { ...(all ?? {}) };
  out[`${option}:${key}`] = words;
  return out;
}

/* THE PRICE, BROKEN DOWN (Isaac, 30 November 2026, on 3569: "Client wants a
   breakdown of quote", then "1" to
   https://claude.ai/artifact/FigfyefNeEEcHLGPrm1zso): in place of Your
   choices, where the panel's switch is on. Each row its name, the line under
   it and its figure, typed over where it sits; then each choice, its
   alternatives at their whole price, the one in the price ticked; then the
   total as ticked. The figures are the build's (breakdown.ts). */
function BreakdownSection({
  b,
  option,
  readOnly,
  spot,
  block,
  onSave,
}: {
  b: Breakdown;
  option: number;
  readOnly: boolean;
  spot: string;
  block: string;
  onSave: (key: string, words: { name: string; detail: string }) => void;
}) {
  return (
    <section className={`lp-chs lp-bd${spot}`} aria-label={`Option ${option + 1}'s price breakdown`} data-block={block}>
      <h4 className="lp-oh">Price breakdown</h4>
      <ul className="lp-bdl">
        {b.rows.map((r) => (
          <li key={r.key}>
            <span>
              <Typed className="lp-bdn" value={r.name} label={`The name of the ${r.name} row`} readOnly={readOnly} onSave={(name) => onSave(r.key, { name, detail: r.detail })} />
              <Typed
                className="lp-bdd"
                value={r.detail}
                label={`What's in the ${r.name} row`}
                empty={readOnly ? undefined : "Not written yet."}
                readOnly={readOnly}
                onSave={(detail) => onSave(r.key, { name: r.name, detail })}
              />
            </span>
            <em>{fmtAud(r.cents)}</em>
          </li>
        ))}
      </ul>
      {b.choices.map((c) => (
        <div key={c.key} className="lp-chg" role="group" aria-label={c.name}>
          <Typed className="lp-bdc" value={c.name} label={`The name of the ${c.name} choice`} readOnly={readOnly} onSave={(name) => onSave(choiceRow(c.key), { name, detail: "" })} />
          <ul>
            {c.alts.map((a, j) => (
              <li key={j} className={j === c.inPrice ? "on" : undefined}>
                <i className={j === c.inPrice ? "lp-tick on" : "lp-tick"} aria-hidden="true" />
                <span>{a.name}</span>
                <em>{a.cents != null ? fmtAud(a.cents) : ""}</em>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="lp-chtot">
        <span>{b.choices.length ? "Your total, as ticked" : "Total"}</span>
        <b>
          {fmtAud(b.totalCents)} <small>+ GST</small>
        </b>
      </div>
    </section>
  );
}
