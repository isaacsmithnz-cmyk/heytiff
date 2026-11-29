"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/parts/button";
import { Dialog } from "@/components/parts/dialog";
import { Field, TextArea, TextInput } from "@/components/parts/field";
import { Loading, Wrong } from "@/components/parts/states";
import { Tick } from "@/components/parts/tick";
import { readAddresses } from "@/lib/compliance/papers";
import type { AskEmailDraft } from "@/app/actions/job-asks";

/* ASK THE ARCHITECT, DRAFTED (join 3, slice 3, board 5a of
   https://claude.ai/artifact/VgSpkqaXqanqa159Az1E7y). The email of one
   person's open asks, as the job's documents' email is drawn
   (documents-send.tsx): To, the people on the job's filed emails and then
   its contacts, each a tick, and anyone else typed; then the subject and
   the message, drafted and the person's to change. Nothing goes until Send,
   and a letter half written isn't lost to a stray press on the page. */

export type AskEmailSend = {
  keys: string[];
  to: string[];
  subject: string;
  message: string;
};

export function AskEmail({
  heading,
  load,
  onSend,
  onCancel,
}: {
  heading: string;
  load: () => Promise<AskEmailDraft | null>;
  onSend: (input: AskEmailSend) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<AskEmailDraft | null>(null);
  const [failed, setFailed] = useState(false);
  const [to, setTo] = useState<ReadonlySet<string>>(new Set());
  const [other, setOther] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const formId = useId();
  const toId = useId();

  /* one read per opening, held from mount (documents-send.tsx's reason) */
  const loadAtMount = useRef(load);
  useEffect(() => {
    let live = true;
    loadAtMount
      .current()
      .then((d) => {
        if (!live) return;
        if (!d) return setFailed(true);
        setDraft(d);
        setSubject(d.subject);
        setMessage(d.message);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, []);

  const send = async () => {
    if (busy || !draft) return;
    const typed = readAddresses(other);
    if (typed.bad.length > 0)
      return setErr(`${typed.bad[0]} isn't an email address.`);
    const all = [
      ...to,
      ...typed.ok.filter(
        (a) => ![...to].some((t) => t.toLowerCase() === a.toLowerCase()),
      ),
    ];
    if (all.length === 0) return setErr("Say who it's going to.");
    setBusy(true);
    setErr(null);
    const why = await onSend({
      keys: draft.asks.map((a) => a.key),
      to: all,
      subject,
      message,
    }).catch(() => "The email didn't send. Try again in a minute.");
    setBusy(false);
    if (why) setErr(why);
  };

  return (
    <Dialog
      heading={heading}
      width={720}
      onClose={onCancel}
      dismissable={false}
      foot={
        <>
          <Button disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            kind="main"
            type="submit"
            form={formId}
            disabled={busy || !draft || !draft.ready}
            aria-busy={busy || undefined}
          >
            {busy ? "Sending the email" : "Send"}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="wb2-mail"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {failed ? (
          <Wrong
            word="Couldn't start the email"
            means="Close this and open it again."
          />
        ) : draft === null ? (
          <Loading what="Finding who to send it to" />
        ) : (
          <>
            <div className="wb2-mailto" role="group" aria-labelledby={toId}>
              <span id={toId} className="pt-field-label">
                To
              </span>
              {draft.people.length > 0 && (
                <ul className="pt-rows">
                  {draft.people.map((p) => (
                    <li key={p.email} className="pt-row wb2-mailwho">
                      <Tick
                        checked={to.has(p.email)}
                        onChange={(on) =>
                          setTo((cur) => {
                            const next = new Set(cur);
                            if (on) next.add(p.email);
                            else next.delete(p.email);
                            return next;
                          })
                        }
                        label={
                          <span className="wb2-cpname">
                            <b>{p.name ?? p.email}</b>
                            <span>
                              {p.name
                                ? `${p.email}, ${p.role.charAt(0).toLowerCase()}${p.role.slice(1)}`
                                : p.role}
                            </span>
                          </span>
                        }
                      />
                    </li>
                  ))}
                </ul>
              )}
              <TextInput
                value={other}
                onChange={(e) => setOther(e.target.value)}
                placeholder={
                  draft.people.length > 0
                    ? "Someone else's email"
                    : "Their email"
                }
                aria-label="Email addresses"
                inputMode="email"
              />
            </div>
            <Field label="Subject">
              <TextInput
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </Field>
            <Field label="Message">
              <TextArea
                rows={12}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </Field>
            {!draft.ready && (
              <p className="wb2-mailnote">
                Email isn&apos;t set up on this deployment, so nothing can be
                sent from it.
              </p>
            )}
          </>
        )}
        {err && <p className="wb2-mailerr">{err}</p>}
      </form>
    </Dialog>
  );
}
