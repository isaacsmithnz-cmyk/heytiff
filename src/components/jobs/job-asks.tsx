"use client";

import { useState } from "react";
import { Button } from "@/components/parts/button";
import { Field, TextArea } from "@/components/parts/field";
import { Tray } from "@/components/parts/tabs";
import { Icon } from "@/components/shell/icon";
import {
  HOW,
  answerLine,
  askWhere,
  sayerFor,
  sayersFor,
  type AskHow,
  type JobAsk,
} from "@/lib/jobs/job-asks";
import { JobSection } from "./job-section";

/* TO ASK, BESIDE THE BRIEF (join 3; Isaac, 29 November 2026: "Yes, build
   it" to https://claude.ai/artifact/VgSpkqaXqanqa159Az1E7y, boards 2 to 4).
   One numbered list of what's still to ask on the job, the supplied scope's
   questions and the brief's as one (lib/jobs/job-asks.ts), each with who can
   answer it and the sheet it rests on. Answer opens it in place: the answer
   in your words, who said it and how. Saved, it's a tick, the answer in
   bold, and who said it, how and when, with Change; the toast's Undo takes
   it back. The brief takes it at its next read, and Tiff reads it as she
   quotes. Orange, as what's waiting on someone is. */

export type AskGiven = { text: string; said: string; how: AskHow };

export function JobAsks({
  asks,
  onAnswer,
  zone,
}: {
  asks: readonly JobAsk[];
  onAnswer?: (ask: JobAsk, answer: AskGiven) => Promise<boolean>;
  zone?: string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [said, setSaid] = useState("");
  const [how, setHow] = useState<AskHow>("call");
  const [saving, setSaving] = useState(false);
  if (asks.length === 0) return null;
  const left = asks.filter((a) => !a.answer).length;
  const done = asks.length - left;
  const begin = (a: JobAsk) => {
    setOpen(a.key);
    setText(a.answer?.text ?? "");
    setSaid(a.answer?.said ?? sayerFor(a.who));
    setHow(a.answer?.how ?? "call");
  };
  const save = (a: JobAsk) => {
    if (!onAnswer || !text.trim()) return;
    setSaving(true);
    void onAnswer(a, { text: text.trim(), said, how })
      .then((ok) => {
        if (ok) setOpen(null);
      })
      .finally(() => setSaving(false));
  };
  /* each open ask its number, in the list's order */
  const openKeys = asks.filter((a) => !a.answer).map((a) => a.key);
  return (
    <JobSection
      name="To ask"
      line={[`${left} open`, done ? `${done} answered` : ""]
        .filter(Boolean)
        .join(", ")}
      icon="chat"
      hue="orange"
      className="jsc-asks"
    >
      <ul className="pt-rows" aria-label="To ask">
        {asks.map((a) => {
          const editing = open === a.key;
          const number = a.answer ? null : openKeys.indexOf(a.key) + 1;
          const form = editing ? (
            <span className="jsc-askform">
              <Field label="The answer">
                <TextArea
                  rows={3}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  disabled={saving}
                />
              </Field>
              <span className="jsc-asktwo">
                <Field label="Who said it">
                  <Tray
                    ariaLabel="Who said it"
                    options={sayersFor(a.who).map((s) => ({
                      value: s,
                      label: s,
                    }))}
                    value={said}
                    onChange={setSaid}
                    disabled={saving}
                  />
                </Field>
                <Field label="How">
                  <Tray
                    ariaLabel="How it was said"
                    options={HOW.map((h) => ({
                      value: h.value,
                      label: h.label,
                    }))}
                    value={how}
                    onChange={setHow}
                    disabled={saving}
                  />
                </Field>
              </span>
              <span className="jsc-askacts">
                <Button
                  size={36}
                  onClick={() => setOpen(null)}
                  disabled={saving}
                >
                  Cancel
                </Button>
                <Button
                  kind="main"
                  size={36}
                  onClick={() => save(a)}
                  disabled={saving || !text.trim()}
                >
                  Save the answer
                </Button>
              </span>
            </span>
          ) : null;
          return a.answer && !editing ? (
            <li
              key={a.key}
              className="pt-row pt-row--wrap jsc-ask jsc-ask--done"
            >
              <span className="pt-row-lead jsc-asktick">
                <Icon name="check" size={16} />
              </span>
              <span className="pt-row-text">
                <span className="pt-row-line">{a.q}</span>
                <span className="pt-row-name">{a.answer.text}</span>
                <span className="pt-row-line">
                  {answerLine(a.answer, zone)}
                </span>
              </span>
              {onAnswer && (
                <Button
                  kind="quiet"
                  size={32}
                  className="jsc-askbtn"
                  onClick={() => begin(a)}
                  disabled={open != null}
                >
                  Change
                </Button>
              )}
            </li>
          ) : (
            <li key={a.key} className="pt-row pt-row--wrap jsc-ask">
              <span className="pt-row-lead jsc-askn">
                {a.answer ? <Icon name="check" size={16} /> : number}
              </span>
              <span className="pt-row-text">
                <span className="pt-row-name jsc-askq">{a.q}</span>
                <span className="pt-row-line">
                  {[a.who, askWhere(a)].filter(Boolean).join(". ")}
                </span>
                {form}
              </span>
              {!editing && onAnswer && (
                <Button
                  size={32}
                  className="jsc-askbtn"
                  onClick={() => begin(a)}
                  disabled={open != null}
                >
                  Answer
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </JobSection>
  );
}
