"use client";

import Link from "next/link";
import { useContext, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Icon } from "./icon";
import { Chevron } from "../logo";
import { PLACES, STILL_TO_MOVE, YOURS, placeOn, placesFor, type Place } from "./places";
import { useCommandPalette } from "./command-palette-context";
import { WindowsContext, useRecords } from "@/components/records/records-context";
import { NewJobForm } from "@/components/making/new-job-form";
import { TaskForm, type TaskJob } from "@/components/making/task-form";
import { NoteForm } from "@/components/making/note-form";
import { pageName, pageNamesServerSnapshot, pageNamesSnapshot, subscribePageNames } from "./page-names";
import { pinsServerSnapshot, pinsSnapshot, seedPins, subscribePins } from "./pins-store";
import { pinKey, type Pin } from "@/lib/pins/pins";
import type { RecordRef } from "@/lib/records/ref";
import { jobPageHref } from "@/lib/shell/links";
import { Initials } from "@/components/parts/initials";
import { Menu, type MenuItem } from "@/components/parts/menu";
import type { Role } from "@/lib/roles-shared";
import type { Capability } from "@/lib/permissions";
import { firstSettingsHref, settingsViewerOf } from "@/lib/settings/sections";

export type ShellUser = {
  name: string;
  roleLabel: string;
  initials: string;
  /** org role — for the role-intrinsic Settings entry */
  role: Role | null;
  /** resolved capabilities; drives what the sidebar offers. Routes gate themselves too. */
  caps: readonly Capability[];
  /** a vehicle is assigned to them: Your vehicle shows under their name */
  hasVehicle?: boolean;
};

/* THE SIDEBAR (docs/design.md rules 1 and 3 to 7). Ink, top to bottom:
   the mark, New, Search, the places, Pinned and Recents, and your name.
   A rail of icons 64 wide, each name beside its icon when you point at it
   (Isaac, 23 November 2026, the denser job page). It never opens out, so it
   has no control for that (rule 27). */
export function Sidebar({ user, newJob = false, pins = [] }: { user: ShellUser; newJob?: boolean; pins?: readonly Pin[] }) {
  seedPins(pins);
  const pathname = usePathname();
  const viewer = { caps: new Set(user.caps), role: user.role, hasVehicle: !!user.hasVehicle };
  const places = placesFor(PLACES, viewer);
  const moving = placesFor(STILL_TO_MOVE, viewer);
  const { open: openSearch } = useCommandPalette();

  return (
    <aside className="side fr-side" aria-label="Sidebar">
      {/* the mark shows the front page, as it reads signed in (app/about) */}
      <Link href="/about" className="fr-brand" aria-label="HeyTiff, the front page">
        <Chevron size={24} decorative />
        <span className="fr-wm">HeyTiff</span>
      </Link>

      <NewButton newJob={newJob} />

      <button type="button" className="fr-row fr-search" onClick={openSearch}>
        <Icon name="search" size={18} />
        <span className="fr-lbl">Search</span>
      </button>

      <nav className="fr-places" aria-label="Places">
        {places.map((p) => (
          <PlaceRow key={p.key} place={p} on={placeOn(p, pathname)} />
        ))}
        {moving.length > 0 && <div className="fr-hair" role="separator" />}
        {moving.map((p) => (
          <PlaceRow key={p.key} place={p} on={placeOn(p, pathname)} />
        ))}
      </nav>

      <Pinned />
      <Recents />

      <YourName user={user} viewer={viewer} />
    </aside>
  );
}

/* No number beside Home or any place (Isaac, 20 October: "We don't want
   numbers there"); what waits is on Home itself. */
function PlaceRow({ place, on }: { place: Place; on: boolean }) {
  return (
    <WarmLink href={place.href} className={`fr-row${on ? " on" : ""}`} aria-current={on ? "page" : undefined}>
      <Icon name={place.icon} size={18} />
      <span className="fr-lbl">{place.label}</span>
    </WarmLink>
  );
}

/* THE SCREEN IS FETCHED WHILE THE POINTER RESTS ON ITS ROW (Isaac,
   2 December 2026: "check how to improve loading between web screens").
   A row in view fetches only the frame and Tiff's mark (dashboard/loading),
   so a click waited for the whole screen to be drawn on the server. Resting
   on a row now fetches the whole screen, so the click shows it at once, and
   wakes a sleeping server before the click rather than after. Only the row
   under the pointer: leaving it goes back to the frame alone, so a save,
   which has every link in view fetched again, never redraws every screen. */
function WarmLink({ onMouseEnter, onMouseLeave, ...props }: ComponentProps<typeof Link>) {
  const [warm, setWarm] = useState(false);
  return (
    <Link
      {...props}
      prefetch={warm ? true : null}
      onMouseEnter={(e) => {
        setWarm(true);
        onMouseEnter?.(e);
      }}
      onMouseLeave={(e) => {
        setWarm(false);
        onMouseLeave?.(e);
      }}
    />
  );
}

/* NEW (rules 3 and 44): a white disc and the word. Job, Task and Note are
   made here, the same on every page (Note, 24 October 2026: your own note,
   kept in My notes; making/note-form). It fills in only the record you're on:
   opened on a job's page, a task is for that job, and you can clear it, so
   from anywhere else it's a general task (Isaac, 18 October). A quote is
   made on its job, through Add. Job is the New job form (making/new-job-form), the board's too, offered where
   ServiceM8 takes new jobs from this workspace. The panel is dark and
   square where it leaves the sidebar. */
function NewButton({ newJob }: { newJob: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  const names = useSyncExternalStore(subscribePageNames, pageNamesSnapshot, pageNamesServerSnapshot);
  const [open, setOpen] = useState(false);
  const [making, setMaking] = useState<"job" | "task" | "note" | null>(null);
  const items: MenuItem[] = [
    ...(newJob ? [{ key: "job", label: "Job", lead: <Icon name="folder" size={16} /> }] : []),
    { key: "task", label: "Task", lead: <Icon name="listCheck" size={16} /> },
    { key: "note", label: "Note", lead: <Icon name="note" size={16} /> },
  ];
  /* a job's page and its quote; a project's page is under Jobs too, and is not a job */
  const onJob = pathname.match(/^\/dashboard\/jobs\/(?!projects(?:[/?#]|$))([^/?#]+)/);
  const job: TaskJob | null = onJob
    ? { uuid: decodeURIComponent(onJob[1]), label: pageName(names, pathname)?.label ?? "This job" }
    : null;
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="fr-new"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="fr-newdisc" aria-hidden>
          <Icon name="plus" size={14} />
        </span>
        <span className="fr-lbl">New</span>
      </button>
      <Menu
        anchor={ref}
        open={open}
        onClose={() => setOpen(false)}
        onSelect={(key) => {
          setOpen(false);
          if (key === "job" || key === "task" || key === "note") setMaking(key);
        }}
        items={items}
        label="New"
        tone="ink"
        align="out"
      />
      {making === "job" && <NewJobForm onClose={() => setMaking(null)} />}
      {making === "task" && <TaskForm job={job} onClose={() => setMaking(null)} />}
      {making === "note" && <NoteForm onClose={() => setMaking(null)} />}
    </>
  );
}

const KIND_ICON = { job: "folder", visit: "calendar", agreement: "file" } as const;

/* ONE ROW OF PINNED OR RECENTS. A job is a page now (step 5), so its row is
   a link to it, and it lights while you're on it; a visit and an agreement
   still open their card over the page you're on. */
function RecordRow({ record: rec, name, sub, pathname }: { record: RecordRef; name: string; sub: string | null; pathname: string }) {
  const { open } = useRecords();
  const body = (
    <>
      <Icon name={KIND_ICON[rec.kind]} size={16} />
      <span className="fr-lbl">
        {name}
        {sub ? `, ${sub}` : ""}
      </span>
    </>
  );
  if (rec.kind === "job") {
    const href = jobPageHref(rec.id);
    const on = pathname === href;
    return (
      <WarmLink href={href} className={`fr-row fr-rec${on ? " on" : ""}`} aria-current={on ? "page" : undefined}>
        {body}
      </WarmLink>
    );
  }
  return (
    <button type="button" className="fr-row fr-rec" onClick={() => open(rec)}>
      {body}
    </button>
  );
}

/* PINNED (rule 6): what you keep, newest first, from your Pin on a record. */
function Pinned() {
  const pins = useSyncExternalStore(subscribePins, pinsSnapshot, pinsServerSnapshot);
  const pathname = usePathname();
  if (pins.length === 0) return null;
  return (
    <section className="fr-group" aria-label="Pinned">
      <h2 className="fr-grouphead">Pinned</h2>
      {pins.map((p) => (
        <RecordRow key={pinKey(p.ref)} record={p.ref} name={p.title} sub={p.sub} pathname={pathname} />
      ))}
    </section>
  );
}

/* RECENTS (rule 6): the records opened lately, newest first. */
function Recents() {
  const host = useContext(WindowsContext);
  const pathname = usePathname();
  const recent = host?.recent ?? [];
  if (recent.length === 0) return null;
  return (
    <section className="fr-group" aria-label="Recents">
      <h2 className="fr-grouphead">Recents</h2>
      {recent.map((r) => (
        <RecordRow key={r.key} record={r.ref} name={r.title} sub={r.sub} pathname={pathname} />
      ))}
    </section>
  );
}

type YourNameProps = {
  user: ShellUser;
  viewer: { caps: ReadonlySet<Capability>; role: Role | null; hasVehicle?: boolean };
};

/* YOUR NAME (rule 7): at the foot. Your card, timesheet, leave, expense
   claims, your vehicle (when you have one) and notes, Reports and
   Settings, then Sign out. Report bug is the bug in the top bar
   (components/shell/report-bug). */
function YourName({ user, viewer }: YourNameProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  /* Settings opens on the first section this viewer holds, straight
     there: its own address only sends you on, a second trip to the server */
  const settingsHref = firstSettingsHref(settingsViewerOf(viewer.role, viewer.caps));
  const yours = placesFor(YOURS, viewer).map((p) =>
    p.key === "settings" && settingsHref ? { ...p, href: settingsHref } : p,
  );
  const items: MenuItem[] = [
    ...yours.map((p) => ({ key: p.key, label: p.label, lead: <Icon name={p.icon} size={16} /> })),
    { key: "signout", label: "Sign out", lead: <Icon name="logout" size={16} /> },
  ];
  const choose = (key: string) => {
    setOpen(false);
    /* Sign out is a real navigation: the auth route clears the session */
    if (key === "signout") window.location.assign("/auth/logout");
    else {
      const p = yours.find((y) => y.key === key);
      if (p) router.push(p.href);
    }
  };
  return (
    <div className="fr-me">
      <button
        ref={ref}
        type="button"
        className="fr-metrig"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Initials name={user.name} size={32} />
        <span className="fr-mewho">
          <b>{user.name}</b>
          <em>{user.roleLabel}</em>
        </span>
        <Icon name="chevUD" size={16} />
      </button>
      <Menu anchor={ref} open={open} onClose={() => setOpen(false)} onSelect={choose} items={items} label="Your name" matchWidth />
    </div>
  );
}
