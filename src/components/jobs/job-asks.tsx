"use client";

import { useState } from "react";
import { Button } from "@/components/parts/button";
import { Field, TextArea } from "@/components/parts/field";
import { Tray } from "@/components/parts/tabs";
import { Icon } from "@/components/shell/icon";
import {
  HOW,
  answerLine,
  askedLine,
  askWhere,
  replyLine,
  sayerFor,
  sayersFor,
  toAskBy,
  whoWord,
  type AskHow,
  type JobAsk,
} from "@/lib/jobs/job-asks";
import type { AskEmailDraft } from "@/app/actions/job-asks";
import { AskEmail, type AskEmailSend } from "./ask-email";
import { StateWord } from "@/components/parts/state";
import { JobSection } from "./job-section";

/* TO ASK, BESIDE THE BRIEF (join 3; Isaac, 29 November 2026: "Yes, build
   it" to https://claude.ai/artifact/VgSpkqaXqanqa159Az1E7y, boards 2 to 4).
   One numbered list of what's still to ask on the job, the supplied scope's
   questions and the brief's as one (lib/jobs/job-asks.ts), each with who can
   answer it and the sheet it rests on. Answer opens it in place: the answer
   in your words, who said it and how. Saved, it's a tick, the answer in
   bold, and who said it, how and when, with Change; the toast's Undo takes
   it back. The brief takes it at its next read, and Tiff reads it as she
   quotes. Orange, as what's waiting on someone is.

   ASKING THEM (slice 3, board 5): under the list, Ask the architect, one
   button for each person with asks open and not yet asked, opens the email
   of them, drafted (ask-email.tsx); sent, each says when it was asked and to
   whom, and stays open to answer.

   TAKE THE ANSWER (slice 4, board 5b): once a reply's filed on the job and
   Tiff's read it, the ask it answers says so, and Take the answer opens it
   with her reading of the reply filled in, by email, to save as Answer would. */

/** Asking by email, where the person may send from the job. */
export type AskByEmail = {
  load: (who: string) => Promise<AskEmailDraft | null>;
  /** what went wrong, or null once it's sent */
  send: (who: string, input: AskEmailSend) => Promise<string | null>;
};

export type AskGiven = { text: string; said: string; how: AskHow };

export function JobAsks({
  asks,
  onAnswer,
  asking,
  zone,
}: {
  asks: readonly JobAsk[];
  onAnswer?: (ask: JobAsk, answer: AskGiven) => Promise<boolean>;
  asking?: AskByEmail;
  zone?: string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [emailing, setEmailing] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [said, setSaid] = useState("");
  const [how, setHow] = useState<AskHow>("call");
  const [saving, setSaving] = useState(false);
  if (asks.length === 0) return null;
  const left = asks.filter((a) => !a.answer).length;
  const done = asks.length - left;
  const begin = (a: JobAsk) => {
    setOpen(a.key);
    const reply = a.answer ? null : (a.reply ?? null);
    setText(a.answer?.text ?? reply?.text ?? "");
    setSaid(a.answer?.said ?? sayerFor(a.who));
    setHow(a.answer?.how ?? (reply ? "email" : "call"));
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
  const groups = asking ? toAskBy(asks) : [];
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
                {a.asked && (
                  <span className="pt-row-line">{askedLine(a.asked, zone)}</span>
                )}
                {a.reply && !a.answer && !editing && (
                  <span className="pt-row-line jsc-askreply">
                    <StateWord tone="look">{replyLine(a.reply, zone)}</StateWord>
                  </span>
                )}
                {form}
              </span>
              {!editing && onAnswer && (
                <Button
                  size={32}
                  className="jsc-askbtn"
                  onClick={() => begin(a)}
                  disabled={open != null}
                >
                  {a.reply ? "Take the answer" : "Answer"}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {groups.length > 0 && (
        <div className="jsc-askfoot">
          {groups.map((g) => (
            <Button key={g.who} size={32} onClick={() => setEmailing(g.who)} disabled={emailing != null}>
              {`Ask ${whoWord(g.who)} (${g.asks.length})`}
            </Button>
          ))}
        </div>
      )}
      {asking && emailing && (
        <AskEmail
          heading={`Ask ${whoWord(emailing)}`}
          load={() => asking.load(emailing)}
          onSend={async (input) => {
            const why = await asking.send(emailing, input);
            if (!why) setEmailing(null);
            return why;
          }}
          onCancel={() => setEmailing(null)}
        />
      )}
    </JobSection>
  );
}
