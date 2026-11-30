"use client";

/* WAGES FROM XERO, on the Team step (Isaac, 30 November 2026, "Yes, build
   it" to https://claude.ai/artifact/RXJeZCNBuFe5obpF3q8yrX).

   One line above the team while Xero has something to give, and under each
   wage what Xero pays. The press links everyone Xero's payroll has by the
   same email and gives each one with no wage here Xero's hourly rate; a toast
   says how many, with Undo. A wage already set here stays, with Xero's under
   it and one button to take it. Before this it took Link on Integrations and
   Use Xero's on Pay and holidays, a person at a time.

   Xero's rates are read once, when the calculator opens: one call a person,
   so not again on every return to this step. */

import React from "react";
import { adoptWage, readXeroWages, takeXeroWages, undoXeroWages, type XeroWageRow } from "@/app/actions/xero-links";
import { Button } from "@/components/parts/button";
import { StateWord } from "@/components/parts/state";
import { useToast } from "@/components/parts/toast";
import type { StaffMember } from "./engine";
import { listed } from "./format";

/** A wage with its cents only when it has some: $46, $47.20. */
export const wage = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

export type XeroWages = {
  rows: Map<string, XeroWageRow>;
  /** People given Xero's rate this visit, so their row says so. */
  filled: Set<string>;
  error: string | null;
  busy: boolean;
  take: () => void;
  adoptOne: (id: string) => void;
};

const UNREACHED = "Couldn't reach Xero. Try again in a moment.";

/** `setWages` puts new wages on the live team without saving anything: the
    team is read from Team on every load, and the cards now hold them. */
export function useXeroWages(on: boolean, setWages: (w: Record<string, number | null>) => void): XeroWages | null {
  const toast = useToast();
  const [rows, setRows] = React.useState<Map<string, XeroWageRow> | null>(null);
  const [filled, setFilled] = React.useState<Set<string>>(() => new Set());
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!on) return;
    let live = true;
    readXeroWages().then(
      v => { if (!live) return; if (v.ok) setRows(new Map(v.rows.map(r => [r.staffProfileId, r]))); else setError(v.error); },
      () => { if (live) setError(UNREACHED); },
    );
    return () => { live = false; };
  }, [on]);

  const relink = (ids: string[], linked: boolean) => setRows(m => {
    if (!m) return m;
    const next = new Map(m);
    for (const id of ids) { const r = next.get(id); if (r) next.set(id, { ...r, linked }); }
    return next;
  });
  const mark = (ids: string[], add: boolean) => setFilled(f => {
    const next = new Set(f);
    for (const id of ids) { if (add) next.add(id); else next.delete(id); }
    return next;
  });

  const take = () => {
    setBusy(true);
    setError(null);
    takeXeroWages().then(r => {
      setBusy(false);
      if (!r.ok) { setError(r.error); return; }
      const ids = r.wages.map(w => w.staffProfileId);
      setWages(Object.fromEntries(r.wages.map(w => [w.staffProfileId, w.rate])));
      relink(r.linked, true);
      mark(ids, true);
      const n = r.wages.length;
      toast({
        text: n > 0 ? `${n} ${n === 1 ? "wage" : "wages"} from Xero` : `${r.linked.length} linked to Xero`,
        undo: () => {
          undoXeroWages({ linked: r.linked, wages: ids }).then(u => {
            if (!u.ok) { setError(u.error); return; }
            setWages(Object.fromEntries(ids.map(id => [id, null])));
            relink(r.linked, false);
            mark(ids, false);
          }, () => setError(UNREACHED));
        },
      });
    }, () => { setBusy(false); setError(UNREACHED); });
  };

  const adoptOne = (id: string) => {
    const rate = rows?.get(id)?.xero;
    if (rate == null) return;
    setBusy(true);
    setError(null);
    adoptWage(id).then(r => {
      setBusy(false);
      if (!r.ok) { setError(r.error); return; }
      setWages({ [id]: rate });
      mark([id], true);
    }, () => { setBusy(false); setError(UNREACHED); });
  };

  if (!on) return null;
  return { rows: rows ?? new Map(), filled, error, busy, take, adoptOne };
}

const firstName = (p: StaffMember) => p.name.split(" ")[0] ?? p.name;
const differs = (a: number, b: number) => Math.abs(a - b) >= 0.01;

/** What Xero says under a person's wage, when it says anything. */
export function xeroNote(x: XeroWages | null, p: StaffMember): string | null {
  const row = x?.rows.get(String(p.id));
  if (!row || row.xero == null) return null;
  if (x!.filled.has(String(p.id)) && !differs(p.hourly_wage, row.xero)) return "From Xero";
  if (!(p.hourly_wage > 0) || differs(p.hourly_wage, row.xero)) return `Xero pays ${wage(row.xero)}`;
  return null;
}

/** The one line above the team. Nothing while Xero is being read or has
    nothing to give. */
export function XeroWagesLine({ x, staff, className }: { x: XeroWages | null; staff: StaffMember[]; className?: string }) {
  if (!x) return null;
  if (x.error) {
    return <div className="rc-review"><StateWord tone="wrong">Xero</StateWord><p>{x.error}</p></div>;
  }
  const mine = staff.flatMap(p => { const r = x.rows.get(String(p.id)); return r && r.xero != null ? [{ p, xero: r.xero }] : []; });
  const empty = mine.filter(m => !(m.p.hourly_wage > 0));
  if (empty.length > 0) {
    const names = empty.map(m => m.p.name);
    return (
      <div className="rc-review">
        <p><b>{`Xero's payroll has ${mine.length} of your team.`}</b>{` ${listed(names)} ${names.length === 1 ? "has" : "have"} no wage here.`}</p>
        <Button kind="xero" size={32} onClick={x.take} disabled={x.busy}>{x.busy ? "Taking Xero's wages" : "Use Xero's wages"}</Button>
      </div>
    );
  }
  const apart = mine.find(m => differs(m.p.hourly_wage, m.xero));
  if (apart) {
    return (
      <div className={className ? `rc-review ${className}` : "rc-review"}>
        <p><b>{apart.p.name} is <span className="rc-pay">{wage(apart.p.hourly_wage)}</span> here and <span className="rc-pay">{wage(apart.xero)}</span> in Xero.</b> A wage set here stays until you choose Xero&apos;s.</p>
        <Button size={32} onClick={() => x.adoptOne(String(apart.p.id))} disabled={x.busy}>{`Use Xero's for ${firstName(apart.p)}`}</Button>
      </div>
    );
  }
  return null;
}
