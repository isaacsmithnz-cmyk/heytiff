import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase-server";
import { can, getDbRole } from "@/lib/permissions-server";
import type { Capability } from "@/lib/permissions";
import type { MobileCtx } from "@/lib/mobile/auth";
import type { Sm8Press } from "@/lib/integrations/sm8-press";
import { getSm8Timezone } from "@/lib/workboard/query";
import { todayInZone } from "@/lib/workboard/dates";
import { staffIdFor } from "@/lib/workboard/projects-query";
import { readBookInContext, bookJobIn, takeBackBooking, makeWorkOrder, markUnsuccessful, reopenQuote } from "@/app/actions/booking-sm8";
import { changeSchedule, type ScheduleChange } from "@/lib/mobile/schedule-change";
import { comingBookingsOf, sm8StaffOfCard } from "@/lib/workboard/note-move-read";
import { bookingsThatFit, type MoveBooking } from "@/lib/workboard/note-move";
import { saveJobNote, removeJobNote } from "@/app/actions/job-notes";
import { makeTasks, deleteTask } from "@/app/actions/dashboard";
import { createNewJob } from "@/app/actions/job-new";
import { siteMatchOf } from "@/lib/email/proposal-server";
import { doSkill, undoSkill, type SkillCtx } from "@/lib/workboard/note-skills-file";
import type { ProposedSkill, SkillMade } from "@/lib/workboard/note-skills";
import { jobHref } from "@/lib/shell/links";
import { addUsed, dayFor } from "@/lib/mobile/used";
import { unitOfItem, type Ready } from "@/lib/mobile/used-plan";
import { currentItemsByCode } from "@/lib/quotes/price-book-server";
import { addLine, changeLine, undoChange } from "@/lib/quotes/lines-server";
import { cardLines, type Card } from "./cards";
import { lineAlreadyOn, placeFor } from "./quote-add";
import { bookCosts, quoteNow } from "./quote-door";
import { undoFrom, undoToken, type ActUndo } from "./undo-token";

/* APPROVE: A CARD, WRITTEN — server only, run as the person who pressed it
   (the phone's route wraps it in actAsPhoneUser, so every action's own
   session gate, can() and ServiceM8 press are theirs).

   Each kind goes through the writer the app already has for it, behind
   that writer's own gate, so a card can do nothing the person couldn't do
   with a press (Isaac, 2 December 2026, "Yes build" to the cards): Book
   in's press for a booking, the Schedule's change for a move or a take-off,
   the job's notes, Tasks, New job, Make work order, and Tiff's skills
   (lib/workboard/note-skills-file's doSkill) for what was used, time, leave,
   blocked-out time, a contact and the site's info.

   The words after come from what the write did, never from the model. What
   Undo needs comes back signed (undo-token), for the phone to send back. A
   new job, a stage and a contact have none: ServiceM8 can't take those back,
   which is why each is a card to approve in the first place. */

export type Approved =
  | {
      ok: true;
      line: string;
      undo: string | null;
      open?: string;
      /** A new job's: the job it made, for its next step to be tried again on. */
      made?: { uuid: string; number: string | null; client: string | null; address: string | null };
      /** A new job's next step (its booking), done after it on the same Approve. */
      then?: Approved;
    }
  | { ok: false; error: string };

type Who = { orgId: string; userId: string };
type Run = Who & { staffId: string | null; tz: string; today: string; skill: SkillCtx };

const secret = () => {
  const s = process.env.AUTH0_SECRET ?? "";
  return s ? `tiff-act-undo:${s}` : "";
};

const no = (error: string): Approved => ({ ok: false, error });

/** A press id of Book in's shape, the same for the same approval, so a second
    tap that crossed the first in flight is the same press. */
function pressIdOf(key: string): string {
  const h = createHash("sha256").update(`tiff-act:${key}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const plusMinutes = (hhmm: string, m: number) => {
  const t = Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) + m;
  const c = Math.min(Math.max(t, 0), 23 * 60 + 59);
  return `${String(Math.floor(c / 60)).padStart(2, "0")}:${String(c % 60).padStart(2, "0")}`;
};

const ampm = (hhmm: string) => {
  const h = Number(hhmm.slice(0, 2));
  return `${h % 12 || 12}:${hhmm.slice(3, 5)} ${h < 12 ? "AM" : "PM"}`;
};

const stamp = (day: string, hhmm: string) => `${day} ${hhmm}:00`;
const minutesBetween = (a: string, b: string) => Math.round((Date.parse(b.replace(" ", "T") + "Z") - Date.parse(a.replace(" ", "T") + "Z")) / 60_000);

async function scheduleCtx(r: Who): Promise<MobileCtx> {
  const [role, manage] = await Promise.all([getDbRole(), can("workboard_manage")]);
  return { userId: r.userId, orgId: r.orgId, role, caps: new Set<Capability>(["workboard", ...(manage ? (["workboard_manage"] as const) : [])]), orgIds: [r.orgId] };
}

/** `press`: the person's ServiceM8 press, minted by the route that checked them (the phone's, from its token). */
async function runOf(who: Who, press: Sm8Press | null): Promise<Run> {
  const [staffId, tz] = await Promise.all([staffIdFor(who.orgId, who.userId), getSm8Timezone(who.orgId)]);
  const zone = tz ?? "Australia/Sydney";
  return { ...who, staffId, tz: zone, today: todayInZone(zone), skill: { orgId: who.orgId, userId: who.userId, staffId, press } };
}

/** The job and the people on a card, as the business has them now. */
async function checked(c: Card, orgId: string): Promise<string | null> {
  if (c.job) {
    const { data } = await supabaseAdmin.from("sm8_jobs").select("uuid").eq("org_id", orgId).eq("uuid", c.job.uuid).maybeSingle();
    /* a job just made (a new job's booking tried again) is known from its write before the mirror has it */
    const made = data
      ? null
      : await supabaseAdmin.from("sm8_writes").select("id").eq("org_id", orgId).eq("kind", "job").eq("remote_uuid", c.job.uuid).limit(1).maybeSingle();
    if (!data && !made?.data) return "That job isn't in your jobs any more.";
  }
  const ids = (c.people ?? []).map((p) => p.id);
  if (ids.length) {
    const { data } = await supabaseAdmin.from("staff_profiles").select("id").eq("org_id", orgId).in("id", ids);
    if ((data ?? []).length !== new Set(ids).size) return "Someone on that card isn't on the team.";
  }
  return null;
}

const NEEDS_JOB = new Set(["book", "move", "cancel", "note", "status", "used", "time", "contact", "site_info", "quote_add"]);

type Signed = (u: ActUndo | null) => string | null;

/** A booking for `people` on a job, through Book in's own press. */
async function bookOn(c: Card, jobUuid: string, people: { id: string; name: string }[], who: Who, key: string, signed: Signed): Promise<Approved> {
  if (!c.day || !c.start) return no("A booking needs a day and a start.");
  if (!people.length) return no("Who's it for?");
  const staff: string[] = [];
  for (const p of people) {
    const u = await sm8StaffOfCard(who.orgId, p.id);
    if (!u) return no(`${p.name || "You"} ${p.name ? "isn't" : "aren't"} linked to a ServiceM8 staff member, so nothing was booked.`);
    staff.push(u);
  }
  const ctx = await readBookInContext({ jobUuid, days: [c.day] });
  if (!ctx.ok) return no(ctx.error);
  const res = await bookJobIn({
    jobUuid,
    pressId: pressIdOf(key),
    seen: { jobEditDate: ctx.job.editDate, readAt: ctx.readAt },
    makeWorkOrder: false,
    bookings: staff.map((staffUuid) => ({ staffUuid, day: c.day!, start: c.start!, minutes: c.minutes ?? 60 })),
  });
  if (!res.ok) return no(res.error);
  return { ok: true, line: ctx.trial ? "Trial run: checked, nothing went to ServiceM8" : "Booked in ServiceM8", undo: signed({ do: "book", job: jobUuid, rows: res.rowIds }) };
}

/** A new job's booking, on the job it just made: its people checked as any card's are, and nothing tried
    before ServiceM8 has the job (the phone's Try again books it on that job once it's there). */
async function thenBooking(b: Card, made: { uuid: string }, landed: boolean, who: Who, key: string, signed: Signed, r: Run): Promise<Approved> {
  if (!landed) return no("The job is still on its way to ServiceM8, so you aren't booked yet. Try again books you on it.");
  const bad = await checked({ ...b, job: undefined }, who.orgId);
  if (bad) return no(bad);
  const people = b.people?.length ? b.people : r.staffId ? [{ id: r.staffId, name: "" }] : [];
  return bookOn(b, made.uuid, people, who, `${key}:then`, signed);
}

/** Approve one card: write it, say what was written, hand back its Undo. */
export async function approveCard(c: Card, who: Who, press: Sm8Press | null, key: string): Promise<Approved> {
  if (NEEDS_JOB.has(c.kind) && !c.job) return no("That card has no job on it.");
  const bad = await checked(c, who.orgId);
  if (bad) return no(bad);
  const r = await runOf(who, press);
  const signed = (u: ActUndo | null) => (u && secret() ? undoToken(u, who, secret()) : null);
  const people = c.people?.length ? c.people : r.staffId ? [{ id: r.staffId, name: "" }] : [];

  switch (c.kind) {
    case "book":
      return bookOn(c, c.job!.uuid, people, who, key, signed);

    case "move":
    case "cancel": {
      const found = await theBooking(c, r);
      if ("error" in found) return no(found.error);
      const b = found.booking;
      let change: ScheduleChange;
      if (c.kind === "cancel") change = { do: "off", activity: b.uuid };
      else {
        const day = c.day ?? b.start.slice(0, 10);
        const start = c.start ?? b.start.slice(11, 16);
        const length = c.minutes ?? Math.max(15, minutesBetween(b.start, b.end));
        change = { do: "time", activity: b.uuid, start: stamp(day, start), end: stamp(day, plusMinutes(start, length)) };
      }
      const res = await changeSchedule(await scheduleCtx(who), r.skill.press, { change, tell: true });
      if (!res.ok) return no(res.error);
      const verb = c.kind === "cancel" ? "Taken off" : "Moved";
      return { ok: true, line: res.state === "trial" ? `Trial run: ${verb.toLowerCase()}, nothing went to ServiceM8` : `${verb} in ServiceM8${res.state === "waiting" ? ", on its way" : ""}`, undo: signed(res.undo ? { do: "schedule", change: res.undo } : null) };
    }

    case "note": {
      if (!c.text) return no("The note has no words.");
      const note = await saveJobNote(c.job!.uuid, c.text);
      return { ok: true, line: "Note on the job", undo: signed({ do: "note", id: note.id }) };
    }

    case "reminder":
    case "task": {
      if (!c.text) return no(`The ${c.kind} has no words.`);
      const ids: string[] = [];
      for (const p of people.length ? people : [{ id: "", name: "" }]) {
        const res = await makeTasks({
          text: c.text,
          /* one card, one task: a list she heard stays one list, whole (the notes and wrap-up mock, board S4) */
          whole: true,
          jobUuid: c.job?.uuid ?? null,
          dueDate: c.day ?? null,
          dueTime: c.day && c.start ? ampm(c.start) : null,
          forStaffId: p.id || null,
        });
        if (!res.ok) return no(res.error);
        ids.push(...res.taskIds);
      }
      /* a reminder rings AT its time; a task's time is when it's due BY */
      if (c.kind === "reminder" && c.start) await supabaseAdmin.from("tasks").update({ remind_kind: null }).eq("org_id", who.orgId).in("id", ids);
      return { ok: true, line: c.kind === "reminder" ? "Reminder set" : "Task made", undo: signed({ do: "tasks", ids }) };
    }

    case "status": {
      const job = c.job!.uuid;
      const s = (c.status ?? "").toLowerCase();
      if (s === "completed") return skillStep(r, { kind: "job_status", to: "completed" }, c, signed);
      const res =
        s === "work order" ? await makeWorkOrder({ jobUuid: job, pressId: pressIdOf(key) })
        : s === "unsuccessful" ? await markUnsuccessful({ jobUuid: job, pressId: pressIdOf(key) })
        : s === "quote" ? await reopenQuote({ jobUuid: job, pressId: pressIdOf(key) })
        : null;
      if (!res) return no("That isn't a stage a job can go to.");
      return res.ok ? { ok: true, line: `Going to ServiceM8 as ${c.status}`, undo: null } : no(res.error);
    }

    case "new_job": {
      const client = c.existingClient?.name ?? c.client ?? "";
      if (!c.existingClient && !client && !c.address) return no("Who's the job for, and where?");
      /* on the client's site at that address, or a new site under the client: a site named on the card must still be theirs */
      if (c.existingClient && c.site?.uuid) {
        const { data } = await supabaseAdmin
          .from("sm8_companies")
          .select("uuid")
          .eq("org_id", who.orgId)
          .eq("uuid", c.site.uuid)
          .eq("parent_company_uuid", c.existingClient.uuid)
          .eq("active", 1)
          .maybeSingle();
        if (!data) return no(`That site isn't ${c.existingClient.name}'s any more. Ask Tiff again.`);
      }
      if (c.existingClient && c.site && !c.site.uuid && !c.address) return no("Where's the new site?");
      const site = c.address ? await siteMatchOf(who.orgId, c.address).catch(() => null) : null;
      const res = await createNewJob({
        client: c.existingClient
          ? c.site?.uuid
            ? { kind: "existing", uuid: c.site.uuid }
            : c.site
              ? { kind: "site", parentUuid: c.existingClient.uuid, address: c.address ?? "" }
              : { kind: "existing", uuid: c.existingClient.uuid }
          : { kind: "new", name: client || c.address || "", address: c.address ?? "" },
        jobAddress: site?.address ?? c.address ?? "",
        description: c.text ?? "",
        categoryUuid: null,
        contact: null,
        pressId: pressIdOf(key),
        clientName: client,
        via: "tiff",
        next: null,
      });
      if (!res.ok) return no(res.error);
      const made = { uuid: res.jobUuid, number: res.line.number, client: c.existingClient?.name ?? (client || null), address: c.address ?? null };
      /* New job makes a Quote; a card for work to do goes on to a Work Order */
      let line = "Made in ServiceM8 as a Quote";
      if ((c.status ?? "").toLowerCase() === "work order") {
        const wo = await makeWorkOrder({ jobUuid: res.jobUuid, pressId: pressIdOf(`${key}:wo`) });
        line = wo.ok ? "Made in ServiceM8 as a Work Order" : `Made in ServiceM8 as a Quote. It didn't go to a Work Order: ${wo.error}`;
      }
      /* then its booking, on the job just made, once ServiceM8 has it; a booking that doesn't go leaves the job made */
      const then = c.then?.kind === "book" ? await thenBooking(c.then, made, res.sm8Url !== null, who, key, signed, r) : undefined;
      return { ok: true, line, undo: null, open: jobHref(res.jobUuid), made, ...(then ? { then } : {}) };
    }

    case "quote_add": {
      /* ON THE QUOTE, AS ITS OWN PAGE WRITES IT (lines-server): each thing read again from the price book, placed
         beside what's like it, and one the option has already raises that line (Isaac, 8 December 2026, "Yes, my picks") */
      const options = c.quote?.options ?? [];
      const items = (c.items ?? []).filter((i) => i.qty && i.qty > 0);
      if (!options.length) return no("Which option does it go on?");
      if (items.length !== (c.items ?? []).length || !items.length) return no("Say how many or how long for each first.");
      if ((c.items ?? []).some((i) => !i.code && i.choices?.length)) return no("Pick which one for each first.");
      if (!(await can("workboard"))) return no("You can't change quotes.");
      const now = await quoteNow(who.orgId, c.job!.uuid);
      if (!now) return no("That job's quote has no lines any more.");
      if (now.accepted) return no("That quote has been accepted since, so a change now is a variation. Make it on the quote page.");
      if (options.some((o) => !now.options.some((x) => x.index === o))) return no("That option isn't on the quote any more. Ask Tiff again.");
      const costs = await bookCosts(who.orgId, items.map((i) => ({ what: i.what, code: i.code ?? null, supplierKey: i.supplierKey ?? null, unit: i.unit })));
      const changes: number[] = [];
      for (const o of options) {
        for (const i of items) {
          const t = { what: i.what, code: i.code ?? null, supplierKey: i.supplierKey ?? null, unit: i.unit };
          const on = lineAlreadyOn(t, now.lines, o);
          const res = on
            ? await changeLine(who.orgId, c.job!.uuid, on.id, on.version, { qty: on.qty + i.qty! }, who.userId, `Said to Tiff: ${i.said ?? i.what}`)
            : await addLine(
                who.orgId,
                c.job!.uuid,
                {
                  optionIndex: o,
                  ...placeFor(t, now.lines, o),
                  name: i.what,
                  code: i.code ?? null,
                  supplierKey: i.supplierKey ?? null,
                  kind: "material",
                  qty: i.qty,
                  unit: i.unit === "m" ? "m" : "",
                  costCents: i.code ? (costs.get(`${i.supplierKey}:${i.code}`) ?? 0) : 0,
                  source: i.code ? "said" : "unknown",
                  why: i.code ? `Said to Tiff: ${i.said ?? i.what}` : "Not in the price book",
                },
                who.userId,
                "Said to Tiff",
              );
          if (!res.ok) {
            /* part way: take back what went on, so the quote is as it was */
            for (const id of [...changes].reverse()) await undoChange(who.orgId, c.job!.uuid, id, who.userId).catch(() => null);
            return no(res.reason);
          }
          if (res.changeId != null) changes.push(res.changeId);
        }
      }
      const after = await quoteNow(who.orgId, c.job!.uuid).catch(() => null);
      const total = options.map((o) => after?.options[o]?.incGstCents).filter((x): x is number => x != null);
      const line = `Added to the quote${total.length === 1 ? `. Now $${Math.round(total[0]! / 100).toLocaleString("en-AU")}` : ""}`;
      return { ok: true, line, undo: signed({ do: "quote", job: c.job!.uuid, changes }), open: jobHref(c.job!.uuid) };
    }

    case "used": {
      /* written as the phone's Used writes it (addUsed), each item as the price book has it: a book item's unit is
         read again from the book (unitOfItem), never taken from the card, as the Used route does for units "book" */
      const items = c.items ?? [];
      if (!items.length) return no("Nothing on the card was used.");
      const short = items.find((i) => !i.qty);
      if (short) return no(`${short.unit === "m" ? "How long" : "How many"} for ${short.what}?`);
      const codes = [...new Set(items.flatMap((i) => (i.code ? [i.code] : [])))];
      const book = codes.length ? await currentItemsByCode(who.orgId, codes).catch(() => []) : [];
      const ready: Ready[] = items.map((i) => {
        const item = i.code ? (book.find((b) => b.code === i.code && b.supplierKey === i.supplierKey) ?? book.find((b) => b.code === i.code)) : undefined;
        return {
          said: i.said ?? i.what,
          name: item?.name ?? i.what,
          qty: i.qty!,
          unit: i.code ? unitOfItem(item ? { name: item.name, uom: item.uom } : { name: i.what, uom: null }) : i.unit === "m" ? "m" : null,
          supplierKey: i.code ? (i.supplierKey ?? null) : null,
          code: i.code ?? null,
          choices: i.code ? null : (i.choices ?? null),
        };
      });
      const day = await dayFor(who.orgId, r.today);
      if (!day) return no("The job's Used list for today couldn't be opened.");
      const res = await addUsed(await scheduleCtx(who), c.job!.uuid, day, items.map((i) => i.said ?? i.what).join("; "), ready);
      if (!res.added.length) {
        const a = res.asks[0];
        return no(a ? `${a.name} is on the job's Used already (${a.had}${a.unit ? ` ${a.unit}` : ""}). Change it there if it's more.` : "Nothing was put on the job's Used.");
      }
      const line = res.added.length < ready.length ? "Partly on the job's Used: some were there already" : "On the job's Used";
      const made: SkillMade = { index: 0, kind: "used", line, undo: { do: "used", job: c.job!.uuid, ids: res.added.map((l) => l.id) }, undone: false };
      return { ok: true, line, undo: signed({ do: "skills", made: [made] }) };
    }

    case "time": {
      if (people.some((p) => p.id !== r.staffId)) return no("Tiff can add only your own time for now. Add theirs from their timesheet.");
      if (c.day && c.day !== r.today) return no("Tiff can add time for today only for now. Add other days from your timesheet.");
      if (!c.minutes) return no("How long?");
      const s: ProposedSkill = c.start ? { kind: "time_on_job", from: c.start, until: plusMinutes(c.start, c.minutes) } : { kind: "time_on_job", from: "", until: "", minutes: c.minutes };
      return skillStep(r, s, c, signed);
    }

    case "leave": {
      if (!c.day) return no("Which day does it start?");
      const k = (c.text ?? "").toLowerCase();
      const leave = /sick/.test(k) ? "sick" : /unpaid/.test(k) ? "unpaid" : /personal|carer/.test(k) ? "personal" : "annual";
      const p = people[0];
      return skillStep(r, { kind: "leave", whoHint: p?.name ?? "", whoId: p?.id ?? null, leave, fromDay: c.day, toDay: c.untilDay ?? c.day, part: "day", why: "" }, c, signed);
    }

    case "block_out": {
      if (!c.day || !c.start || !c.minutes) return no("Blocking out needs a day, a start and how long.");
      const made: SkillMade[] = [];
      for (const [i, p] of people.entries()) {
        const step = await doSkill(
          r.skill,
          { kind: "block_out", whoHint: p.name, whoId: p.id, day: c.day, start: c.start, end: plusMinutes(c.start, c.minutes), what: c.text ?? "" },
          i,
          { kind: "none" },
          { ...opts(r, c), who: p.name },
        );
        if (!step.made) return made.length ? { ok: true, line: `Partly blocked out. ${step.line}`, undo: signed({ do: "skills", made }) } : no(step.line);
        made.push(step.made);
      }
      return { ok: true, line: "Blocked out", undo: signed({ do: "skills", made }) };
    }

    case "contact": {
      if (!c.contact) return no("Whose contact?");
      const step = await doSkill(r.skill, { kind: "job_contact", name: c.contact.name, phone: c.contact.phone ?? "", email: c.contact.email ?? "", role: c.contact.role ?? "" }, 0, { kind: "job", id: c.job!.uuid }, opts(r, c));
      /* doSkill says a contact in words: "wasn't added" is the refusal */
      return /wasn't added|isn't on one/.test(step.line) ? no(step.line) : { ok: true, line: "Contact on the job", undo: null };
    }

    case "site_info":
      if (!c.text) return no("What's to keep for the site?");
      return skillStep(r, { kind: "site_note", text: c.text }, c, signed);
  }
}

const opts = (r: Run, c: Card) => ({ today: r.today, jobLabel: c.job?.number ? `#${c.job.number}` : null, receipt: null, who: c.people?.[0]?.name ?? "" });

async function skillStep(r: Run, s: ProposedSkill, c: Card, signed: (u: ActUndo | null) => string | null): Promise<Approved> {
  const step = await doSkill(r.skill, s, 0, c.job ? { kind: "job", id: c.job.uuid } : { kind: "none" }, opts(r, c));
  /* a status to Completed says itself, with nothing made: "is going to" is the yes */
  if (!step.made) return /is going to ServiceM8/.test(step.line) ? { ok: true, line: step.line.replace(/\.$/, ""), undo: null } : no(step.line);
  return { ok: true, line: step.line.replace(/\.$/, ""), undo: signed(step.made.undo ? { do: "skills", made: [step.made] } : null) };
}

/** The one booking a move or a take-off is about: the person's, on the card's
    job, on the day and at the time it is now. */
async function theBooking(c: Card, r: Run): Promise<{ booking: MoveBooking } | { error: string }> {
  const p = c.people?.[0] ?? (r.staffId ? { id: r.staffId, name: "" } : null);
  if (!p) return { error: "Whose booking is it?" };
  const staffUuid = await sm8StaffOfCard(r.orgId, p.id);
  if (!staffUuid) return { error: `${p.name || "You"} ${p.name ? "isn't" : "aren't"} linked to a ServiceM8 staff member.` };
  const all = await comingBookingsOf(r.orgId, staffUuid, p.name, r.today);
  if (!all) return { error: "The bookings couldn't be read just now. Try again in a moment." };
  const onJob = all.filter((b) => b.jobUuid.toLowerCase() === c.job!.uuid.toLowerCase());
  const fit = bookingsThatFit({ words: "", fromDay: c.fromDay ?? "", fromStart: c.fromStart ?? "", fromPart: "day" }, onJob);
  if (fit.length === 0) return { error: `There's no coming booking for ${p.name || "you"} on that job${c.fromDay ? " then" : ""}.` };
  if (fit.length > 1) return { error: `${p.name || "You"} ${p.name ? "has" : "have"} ${fit.length} bookings on that job. Say which day and time.` };
  return { booking: fit[0]! };
}

/** Undo one approval, from the token it handed back. */
export async function undoApproved(token: unknown, who: Who, press: Sm8Press | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const u = undoFrom(token, who, secret());
  if (!u) return { ok: false, error: "That can't be undone any more." };
  const r = await runOf(who, press);
  switch (u.do) {
    case "quote": {
      /* each line change taken back, the last first */
      for (const id of [...(Array.isArray(u.changes) ? (u.changes as number[]) : [])].reverse()) {
        const res = await undoChange(who.orgId, String(u.job), Number(id), who.userId);
        if (!res.ok) return { ok: false, error: res.reason };
      }
      return { ok: true };
    }
    case "book": {
      for (const rowId of Array.isArray(u.rows) ? (u.rows as string[]) : []) {
        const res = await takeBackBooking({ jobUuid: String(u.job), rowId });
        if (!res.ok) return { ok: false, error: res.error };
      }
      return { ok: true };
    }
    case "schedule": {
      const res = await changeSchedule(await scheduleCtx(who), r.skill.press, { change: u.change as ScheduleChange, tell: true });
      return res.ok ? { ok: true } : { ok: false, error: res.error };
    }
    case "note": {
      const res = await removeJobNote(String(u.id));
      return res.ok ? { ok: true } : { ok: false, error: res.error };
    }
    case "tasks": {
      for (const id of Array.isArray(u.ids) ? (u.ids as string[]) : []) {
        const res = await deleteTask(id);
        if (!res.ok) return { ok: false, error: res.error };
      }
      return { ok: true };
    }
    case "skills": {
      for (const m of Array.isArray(u.made) ? (u.made as SkillMade[]) : []) {
        const err = await undoSkill(r.skill, m);
        if (err) return { ok: false, error: err };
      }
      return { ok: true };
    }
    default:
      return { ok: false, error: "That can't be undone." };
  }
}

/** A key for one approval when the phone sends none. */
export const approvalKey = (c: Card) => `${c.id}:${cardLines(c).join("|")}:${randomUUID()}`;
