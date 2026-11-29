"use client";

import { useId, useState } from "react";
import type { ChoiceView } from "@/lib/quotes/choices";
import type { QuoteLine } from "@/lib/quotes/lines";
import { systemRowWords } from "@/lib/quotes/line-visit";
import { Dialog } from "@/components/parts/dialog";
import { Button } from "@/components/parts/button";
import { Field, TextInput } from "@/components/parts/field";
import { Tick } from "@/components/parts/tick";
import { StateWord } from "@/components/parts/state";
import { Icon } from "@/components/shell/icon";
import { signed } from "./quote-rail";

/* THE CUSTOMER'S CHOICES, IN BREAKDOWN (Isaac, 29 November 2026: "Yes,
   build it" to the Breakdown board, after quote 3569's six options: "a
   better way to streamline selection of grill plus or minus, selection of
   unit size plus or minus… build out your own quote. Just by ticking
   things, it will plus or minus the cost"). Between Line items and This
   option: the label with a quiet blue Add a choice on its right, and a card
   of rows, one a choice, 56 high: its name, what's in the price and how
   many others, and on the right what each other does to the price. Pressed,
   a row opens to its alternatives, the one in the price ticked in blue
   (rule 32) and saying so, each other its difference; pressing one puts it
   in the price. The list ends with Add another. A choice is made, and later
   changed, in a dialog (rule 36): its name, what's in the price, and the
   build's lines to tick, grouped as Line items groups them.

   The page holds the state and does the pressing (quote-lines-face.tsx);
   this draws it. Its figures are the price's (choices.ts, priced by pricing
   the option again with each swapped in). */

/** "Ventmann double slots in the price, or 2 others" */
export const underWords = (c: ChoiceView) => {
  const others = c.alts.length - 1;
  const inName = c.alts[c.inPrice]?.name ?? "";
  return others === 0 ? `${inName} in the price` : `${inName} in the price, or ${others} ${others === 1 ? "other" : "others"}`;
};

export function ChoicesCard({
  choices,
  diffs,
  busy,
  open,
  onOpen,
  onPick,
  onAdd,
  onAddAlt,
  onChange,
}: {
  /** the open option's choices, in their order */
  choices: readonly ChoiceView[];
  /** each alternative's difference from the build, by choice key; absent while it's priced */
  diffs: Readonly<Record<string, readonly number[]>> | null;
  busy: boolean;
  /** the choice open, by key */
  open: string | null;
  onOpen: (key: string | null) => void;
  onPick: (c: ChoiceView, alt: number) => void;
  onAdd: () => void;
  onAddAlt: (c: ChoiceView) => void;
  onChange: (c: ChoiceView) => void;
}) {
  const head = useId();
  const fig = (c: ChoiceView, i: number) => {
    const d = diffs?.[c.key]?.[i];
    return d == null ? "" : signed(d);
  };
  return (
    <>
      <div className="qx-head qx-headrow">
        <h2 id={head}>Choices</h2>
        <button type="button" className="qx-qb" disabled={busy} onClick={onAdd}>
          Add a choice
        </button>
      </div>
      {choices.length > 0 && (
        <div className="qx-card qx-rows" role="group" aria-labelledby={head}>
          {choices.map((c) => {
            const on = open === c.key;
            const others = c.alts.flatMap((_, i) => (i === c.inPrice ? [] : [fig(c, i)])).filter(Boolean);
            return [
              <button key={c.key} type="button" className="qx-row qx-two" aria-expanded={on} onClick={() => onOpen(on ? null : c.key)}>
                <span className="qx-nm">
                  <b>{c.name}</b>
                  <small>{underWords(c)}</small>
                </span>
                <span className="qx-r">{others.join(", ")}</span>
                <span className="qx-ch" aria-hidden="true">
                  <Icon name={on ? "chevD" : "chevR"} size={16} />
                </span>
              </button>,
              on ? (
                <div key={`${c.key}-alts`} className="qx-alts" role="group" aria-label={`${c.name}, to pick from`}>
                  {c.alts.map((a, i) => {
                    const inPrice = i === c.inPrice;
                    return (
                      <button
                        key={a.name}
                        type="button"
                        className="qx-alt"
                        aria-pressed={inPrice}
                        disabled={busy}
                        onClick={() => {
                          if (!inPrice) onPick(c, i);
                        }}
                      >
                        <span className={inPrice ? "qx-disc on" : "qx-disc"} aria-hidden="true">
                          {inPrice && <Icon name="check" size={12} />}
                        </span>
                        <span className="qx-nm">
                          <b>{a.name}</b>
                          {a.lines.length > 0 && <small>{a.lines.join(", ")}</small>}
                        </span>
                        <span className={inPrice ? "qx-fig in" : "qx-fig"}>{inPrice ? "In the price" : fig(c, i)}</span>
                      </button>
                    );
                  })}
                  <div className="qx-altfoot">
                    <button type="button" className="qx-qb" disabled={busy} onClick={() => onAddAlt(c)}>
                      Add another
                    </button>
                    <button type="button" className="qx-qb" disabled={busy} onClick={() => onChange(c)}>
                      Change the choice
                    </button>
                  </div>
                </div>
              ) : null,
            ];
          })}
        </div>
      )}
    </>
  );
}

/** What the choice dialog saves: the choice's name, what's in the price,
    the rows ticked; on a change, each other alternative's name, or null to
    take it off. */
export type ChoiceAsk = { name: string; inName: string; lineIds: string[]; others: { alt: number; was: string; name: string | null }[] };

/** ADD A CHOICE, or change one: its name, what's in the price now, and the
    build's lines to tick, grouped by system and group as Line items has
    them. A line in another choice isn't offered: a line is in one at most. */
export function ChoiceDialog({
  choice,
  lines,
  busy,
  onSave,
  onRemove,
  onClose,
  error = null,
}: {
  /** why the last press didn't save, said in the dialog it was pressed in */
  error?: string | null;
  /** the choice changed; null makes one */
  choice: ChoiceView | null;
  /** the open option's lines */
  lines: readonly QuoteLine[];
  busy: boolean;
  onSave: (ask: ChoiceAsk) => void;
  onRemove?: () => void;
  onClose: () => void;
}) {
  const mine = lines.filter((l) => !l.choice || l.choice === choice?.key);
  const [name, setName] = useState(choice?.name ?? "");
  const [inName, setInName] = useState(choice ? (choice.alts[choice.inPrice]?.name ?? "") : "");
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(choice ? mine.filter((l) => l.choice === choice.key).map((l) => l.id) : []));
  const [others, setOthers] = useState(() => (choice ? choice.alts.flatMap((a, i) => (i === choice.inPrice ? [] : [{ alt: i, was: a.name, name: a.name as string | null }])) : []));
  /* Remove asks once: the other alternatives go with it */
  const [removing, setRemoving] = useState(false);
  const systems = [...new Set(mine.map((l) => l.system))];
  const named = systems.some(Boolean);
  const flip = (id: string, on: boolean) =>
    setTicked((was) => {
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const ready = !!name.trim() && !!inName.trim() && others.every((o) => o.name == null || !!o.name.trim());
  const save = () => onSave({ name: name.trim(), inName: inName.trim(), lineIds: mine.filter((l) => ticked.has(l.id)).map((l) => l.id), others });
  const otherCount = choice ? choice.alts.length - 1 : 0;
  return (
    <Dialog
      heading={choice ? `Change ${choice.name}` : "Add a choice"}
      width={560}
      onClose={onClose}
      foot={
        removing ? (
          <>
            <span className="qc-cdlg-ask">{otherCount > 0 ? `${otherCount === 1 ? "Its other alternative goes" : `Its ${otherCount} other alternatives go`} with it. The build keeps what's in the price.` : "The build keeps what's in the price."}</span>
            <Button kind="quiet" disabled={busy} onClick={() => setRemoving(false)}>
              Cancel
            </Button>
            <Button kind="danger" disabled={busy} onClick={onRemove}>
              Remove the choice
            </Button>
          </>
        ) : (
          <>
            {choice && onRemove && (
              <Button kind="delete" className="qc-cdlg-off" disabled={busy} onClick={() => setRemoving(true)}>
                Remove the choice
              </Button>
            )}
            <Button kind="quiet" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button kind="main" disabled={busy || !ready} onClick={save}>
              {choice ? "Save the choice" : "Add the choice"}
            </Button>
          </>
        )
      }
    >
      <div className="ql-vbody qc-cdlg">
        {error && (
          <p role="alert">
            <StateWord tone="wrong">{error}</StateWord>
          </p>
        )}
        <Field label="The choice">
          <TextInput value={name} disabled={busy} data-autofocus onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="In the price now">
          <TextInput value={inName} disabled={busy} onChange={(e) => setInName(e.target.value)} />
        </Field>
        {others.map((o) =>
          o.name == null ? null : (
            <div key={o.was} className="qc-cdlg-alt">
              <Field label="Or instead">
                <TextInput value={o.name} disabled={busy} aria-label={`The alternative ${o.was}`} onChange={(e) => setOthers((all) => all.map((x) => (x.alt === o.alt ? { ...x, name: e.target.value } : x)))} />
              </Field>
              <Button kind="delete" disabled={busy} aria-label={`Take ${o.was} off`} onClick={() => setOthers((all) => all.map((x) => (x.alt === o.alt ? { ...x, name: null } : x)))}>
                Remove
              </Button>
            </div>
          ),
        )}
        <section className="qc-cdlg-lines" aria-label="Its lines in the price">
          <h3>Its lines in the price</h3>
          {mine.length === 0 && <p>No lines on this option yet.</p>}
          {systems.map((sys) => {
            const rows = mine.filter((l) => l.system === sys);
            const groups = [...new Set(rows.map((l) => l.group))];
            return (
              <div key={sys || "_"} className="qc-cdlg-sys">
                {named && <h4>{systemRowWords(sys, rows, named).name}</h4>}
                {groups.map((g) => (
                  <div key={g} className="qc-cdlg-grp" role="group" aria-label={g}>
                    <h5>{g}</h5>
                    {rows
                      .filter((l) => l.group === g)
                      .map((l) => (
                        <Tick key={l.id} label={l.qty > 1 && !l.unit ? `${l.qty} ${l.name}` : l.name} checked={ticked.has(l.id)} disabled={busy} onChange={(on) => flip(l.id, on)} />
                      ))}
                  </div>
                ))}
              </div>
            );
          })}
        </section>
      </div>
    </Dialog>
  );
}

/** ADD ANOTHER: an alternative's name; it starts as a copy of what's in the
    price, and is changed once it's put in the price. */
export function AltDialog({
  choice,
  busy,
  onSave,
  onClose,
  error = null,
}: {
  choice: ChoiceView;
  busy: boolean;
  onSave: (name: string) => void;
  onClose: () => void;
  error?: string | null;
}) {
  const [name, setName] = useState("");
  const taken = choice.alts.some((a) => a.name.trim().toLowerCase() === name.trim().toLowerCase());
  return (
    <Dialog
      heading={`Add to ${choice.name}`}
      width={400}
      onClose={onClose}
      foot={
        <>
          <Button kind="quiet" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button kind="main" disabled={busy || !name.trim() || taken} onClick={() => onSave(name.trim())}>
            Add the alternative
          </Button>
        </>
      }
    >
      <div className="ql-vbody">
        {error && (
          <p role="alert">
            <StateWord tone="wrong">{error}</StateWord>
          </p>
        )}
        <Field label="Its name" error={taken ? `${choice.name} has one of that name.` : null}>
          <TextInput value={name} disabled={busy} data-autofocus onChange={(e) => setName(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}
