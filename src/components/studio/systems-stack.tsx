"use client";

/* SYSTEMS AS SCREENS, DRAWN AS A PHONE'S (the next flow; the bar and panel
   mock, https://claude.ai/artifact/66ykUj2YGgQ1Y5DWWyWKa1, then "Yes, build
   it", 21 November 2026, after Isaac: "pretend the right panel is an iphone
   screen", "look hard into what needs to be there and what doesnt").

   The column holds only what you use while designing: what to pick up and
   drop on the plan, what each zone is still missing, and the one thing you
   clicked. Drawing is the toolbar's, never a button here. A screen's one
   action sits top right in blue words (Add system, Edit); actions in a list
   are rows in blue; nothing is labelled over a group, no line of description
   sits under a name, and a button says only what it does (Build system),
   never "Next:", as Help teaches the order (20 November 2026). Rooms are
   zones, as the toolbar's Zone tool and Help say them. */

import { Fragment, useEffect, useState, type CSSProperties, type DragEvent } from "react";
import type { DesignDocument } from "@/lib/studio/document";
import { canLeaveOut } from "@/lib/studio/left-out";
import type { QuotedOption } from "@/lib/studio/from-quote";
import type { DataPack } from "@/lib/studio/packs/schema";
import type { SizingBasis } from "@/lib/studio/loads";
import { KIND_WORD, systemKind, systemZones, unclaimedZones, zoneIdsOf } from "@/lib/studio/zones";
import { brandName } from "@/lib/studio/verdict";
import { roomLoadKw, type RoomObj } from "@/lib/studio/loads-room";
import { cardStatus, systemProblems } from "@/lib/studio/status";
import { equipmentList, installAnswers, installQuestions, NOT_SURE, type InstallQuestion } from "@/lib/studio/install";
import { stillQuoted } from "@/lib/studio/install-from-quote";
import { systemAir } from "@/lib/studio/airflow";
import { kwWords, systemRows, zonesLoadKw, type UnitRow, type ZoneRow } from "@/lib/studio/system-rows";
import type { TrayItem } from "@/lib/studio/builder";
import { Switch, Tick } from "@/components/parts/tick";
import { canJoin, joinRefusal } from "@/lib/studio/room-edit";
import { Icon } from "@/components/shell/icon";
import { RACK_DRAG, type PlacingUnit } from "./canvas";
import { StackDot, StackGroup, StackHead, StackRow, StackScreen, StackSection } from "./stack";
import { VariationButton } from "./variation-menu";
import { nameForApart, type ApartFind } from "@/lib/studio/buildings";
import { floorDisplayName } from "@/lib/studio/plans";
import { allocationsOf, hasAllocations, roomsServed } from "@/lib/studio/allocations";
import { ConfirmDialog } from "@/components/parts/dialog";

const kwText = kwWords;
const zonesWord = (n: number) => (n === 1 ? "1 zone" : `${n} zones`);

/** a status tone in the stack's words */
const toneOf = (tone: string): "good" | "look" | "bad" | undefined =>
  tone === "ok" || tone === "good" ? "good" : tone === "bad" ? "bad" : tone === "warn" || tone === "look" ? "look" : undefined;

const Lead = ({ icon, colour }: { icon: string; colour?: string | null }) => (
  <span className={`ds-stack-lead${colour ? " unit" : ""}`} style={colour ? ({ "--ds-unit": colour } as CSSProperties) : undefined} aria-hidden="true">
    <Icon name={icon} size={18} />
  </span>
);

export function SystemsList({
  doc,
  pack,
  basis,
  onOpen,
  onAddSystem,
  onOpenRooms,
  onAddVariant,
  onSwitchVariant,
  onRenameVariant,
  onLeaveOut,
  quoted = [],
  onAddQuoted,
  apart = [],
  onMakeBuilding,
  onKeepApart,
  onOpenBuildings,
}: {
  /** parts of a floor standing apart from the rest of it (buildings.ts) */
  apart?: ApartFind[];
  onMakeBuilding?: (f: ApartFind) => void;
  onKeepApart?: (f: ApartFind) => void;
  onOpenBuildings?: () => void;
  doc: DesignDocument;
  pack: DataPack | null;
  basis: SizingBasis;
  onOpen: (id: string) => void;
  /** the job's quote's options not in the design yet (from-quote.ts) */
  quoted?: QuotedOption[];
  onAddQuoted?: (o: QuotedOption) => void;
  /** these zones off the design, kept (left-out.ts) */
  onLeaveOut: (ids: string[]) => void;
  onAddSystem: () => void;
  onOpenRooms: () => void;
  onAddVariant: () => void;
  onSwitchVariant: (id: string) => void;
  onRenameVariant: (label: string) => void;
}) {
  const free = unclaimedZones(doc);
  const zones = doc.objects.filter((o) => o.type === "room").length;
  const leavable = free.filter((z) => canLeaveOut(doc, z.id));
  return (
    <StackScreen label="Systems">
      <StackHead name="Systems" nav={{ label: "Add system", onPress: onAddSystem }} />
      {onAddQuoted &&
        quoted.map((o) => (
          <StackGroup key={o.index}>
            <StackRow wrap lead={<span className="ds-stack-quote" aria-hidden="true">&ldquo;</span>} name={o.name} />
            {o.outdoor && <StackRow name="Outdoor" value={o.outdoor.model ?? o.outdoor.code} />}
            {o.heads.map((h, i) => (
              <StackRow
                key={i}
                name={h.roomName ?? h.room}
                value={h.roomId ? (h.model ?? h.code) : "No zone on the plan"}
                tone={h.roomId && h.model ? undefined : "look"}
              />
            ))}
            <StackRow blue lead={<Lead icon="plus" />} name="Add to the design" onPress={() => onAddQuoted(o)} />
          </StackGroup>
        ))}
      {/* WHAT THE PLANS HAVE THAT THE DESIGN HASN'T (the building mock, board 2):
          a part of a floor standing apart, to be a building of its own */}
      {onMakeBuilding &&
        apart.map((f) => {
          const floor = doc.floors.find((x) => x.id === f.floorId);
          return (
            <StackGroup key={`${f.floorId}:${f.zoneIds[0]}`}>
              <StackRow wrap lead={<Lead icon="home" />} name={nameForApart(f)} sub={f.names.join(", ")} />
              <StackRow wrap name={`On the house's ${floor ? floorDisplayName(floor) : "floor"}`} sub={`${f.apartM} m clear of the rest of it`} tone="look">
                {onKeepApart ? (
                  <button type="button" className="ds-stack-navact" onClick={() => onKeepApart(f)}>
                    Keep it there
                  </button>
                ) : null}
              </StackRow>
              <StackRow blue lead={<Lead icon="plus" />} name="Make it a building" onPress={() => onMakeBuilding(f)} />
            </StackGroup>
          );
        })}
      {doc.systems.length > 0 && (
        <StackGroup>
          {doc.systems.map((sys) => {
            const kind = systemKind(doc, sys);
            const n = systemZones(doc, sys.id).length;
            const status = cardStatus(doc, pack, basis, sys);
            const type = kind === "empty" ? "Not built" : KIND_WORD[kind];
            return (
              <StackRow
                key={sys.id}
                wrap
                lead={<StackDot colour={sys.colour} />}
                name={sys.name}
                sub={`${type}, ${zonesWord(n)}`}
                value={status.text}
                tone={toneOf(status.tone)}
                chevron
                onPress={() => onOpen(sys.id)}
              />
            );
          })}
        </StackGroup>
      )}
      {free.length > 0 && (
        <StackGroup>
          <StackRow
            wrap
            clamp
            name={`${zonesWord(free.length)} on no system`}
            sub={free.map((z) => String(z.props.name ?? "Zone")).join(", ")}
          >
            {leavable.length > 0 ? (
              <button type="button" className="ds-stack-navact" onClick={() => onLeaveOut(leavable.map((z) => z.id))}>
                Leave out
              </button>
            ) : null}
          </StackRow>
        </StackGroup>
      )}
      <StackGroup>
        <StackRow name="Zones" value={String(zones)} chevron onPress={onOpenRooms} />
        {onOpenBuildings ? <StackRow name="Buildings" value={doc.buildings?.length ? String(doc.buildings.length + 1) : "House"} chevron onPress={onOpenBuildings} /> : null}
        <StackRow name="Options">
          <VariationButton doc={doc} onAddVariant={onAddVariant} onSwitchVariant={onSwitchVariant} onRenameVariant={onRenameVariant} />
        </StackRow>
      </StackGroup>
    </StackScreen>
  );
}

/* THE UNIT ITSELF, NOT THE ROW (Isaac, 20 November 2026: "its hard to
   place with it being the whole card"). The plan draws the armed unit under
   the pointer at its real size, turned to the wall it nears, with its air
   (canvas.tsx, the placement ghost); the browser's own picture of the row
   rode over it. A blank one in its place leaves the unit alone. */
const BLANK =
  typeof Image === "undefined"
    ? null
    : Object.assign(new Image(), { src: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" });

/* A unit row's drag: the unit armed on its way out, as the rack's was, so a
   drop anywhere on the plan puts it down (the canvas commits what's armed) */
function useDrag(onArmPlace: (p: PlacingUnit | null) => void) {
  const [held, setHeld] = useState<string | null>(null);
  const dragOf = (tray: TrayItem | null) =>
    tray
      ? {
          onDragStart: (e: DragEvent<HTMLElement>) => {
            if (e.dataTransfer) {
              e.dataTransfer.setData("text/plain", tray.model);
              e.dataTransfer.setData(RACK_DRAG, JSON.stringify(tray.placing));
              e.dataTransfer.effectAllowed = "copy";
              if (BLANK) e.dataTransfer.setDragImage?.(BLANK, 0, 0);
            }
            setHeld(tray.allocationId);
            onArmPlace(tray.placing);
          },
          onDragEnd: () => {
            setHeld(null);
            onArmPlace(null);
          },
        }
      : undefined;
  return { held, dragOf };
}

export function SystemScreen({
  doc,
  pack,
  basis,
  systemId,
  claiming,
  onBack,
  onOpenRoom,
  onAddZones,
  onClaimDone,
  onBuild,
  onInstall,
  onAir,
  onArmPlace,
  onPlaceAll,
  onToggleZone,
  combine = null,
  onCombine,
  onJoin,
  litRoomId = null,
  quote = null,
}: {
  doc: DesignDocument;
  pack: DataPack | null;
  basis: SizingBasis;
  systemId: string;
  /** ON THE QUOTE (the units mock, board 4): the option that holds it, what
      it comes to there (null without money), where the customer is, and
      the quote to open; null while the job's quote hasn't got it */
  quote?: { option: string; value: string | null; customer: string; href: string } | null;
  /** the zone picked on the plan while this system is open: its row lit */
  litRoomId?: string | null;
  /** its zones being picked: the zones with a switch each */
  claiming: boolean;
  onBack: () => void;
  onOpenRoom: (id: string) => void;
  onAddZones: () => void;
  onClaimDone: () => void;
  onBuild: () => void;
  onInstall: () => void;
  onAir: () => void;
  onArmPlace: (p: PlacingUnit | null) => void;
  /** every head still to place, in its zone's middle */
  onPlaceAll?: () => void;
  /** a zone switched on or off this system */
  onToggleZone: (zoneId: string, on: boolean) => void;
  /** Combine on the system's zones: the zones ticked, in order; null while it is off */
  combine?: readonly string[] | null;
  onCombine?: (ticks: string[] | null) => void;
  onJoin?: () => void;
}) {
  const { held, dragOf } = useDrag(onArmPlace);
  const [installOpen, setInstallOpen] = useState(false);
  const sys = doc.systems.find((s) => s.id === systemId);
  if (!sys) return null;
  const kind = systemKind(doc, sys);
  if (installOpen && pack && kind !== "empty") {
    return <InstallList doc={doc} pack={pack} systemId={systemId} onBack={() => setInstallOpen(false)} onOpen={onInstall} />;
  }
  /* a system with no units yet is its zones, picked with a switch each */
  if (kind === "empty" || claiming) {
    return (
      <SystemZones
        doc={doc}
        systemId={systemId}
        built={kind !== "empty"}
        onBack={onBack}
        onBuild={onBuild}
        onDone={onClaimDone}
        onToggleZone={onToggleZone}
        combine={combine}
        onCombine={onCombine}
        onJoin={onJoin}
      />
    );
  }
  const zones = systemZones(doc, sys.id);
  const problems = systemProblems(doc, pack, basis, sys);
  const rows = systemRows(doc, pack, basis, sys);
  const asked = pack ? equipmentList(doc, pack, sys) : null;
  const hasAir = pack ? systemAir(doc, pack, sys).length > 0 : false;
  const load = zonesLoadKw(zones.map((z) => roomLoadKw(doc, z)));
  const brand = pack && sys.brand ? brandName(pack, sys.brand) : null;

  const unitRow = (name: string, unit: UnitRow, key: string) => (
    <StackRow
      key={key}
      lead={<Lead icon="unit" colour={unit.missing === "To place" ? null : sys.colour} />}
      name={name}
      sub={unit.model}
      value={unit.missing ?? undefined}
      tone={unit.missing ? "look" : undefined}
      drag={dragOf(unit.tray)}
      held={held === unit.allocationId}
      onPress={unit.tray ? () => onArmPlace(unit.tray!.placing) : undefined}
    />
  );
  const zoneRow = (r: ZoneRow, i: number) => (
    <StackRow
      key={`${r.zoneId}:${i}`}
      lead={<Lead icon="unit" colour={r.unit && r.missing !== "To place" ? sys.colour : null} />}
      name={r.name}
      sub={
        r.unit ? (
          <>
            {r.unit.model}
            {r.of ? `, ${r.of.index} of ${r.of.count}` : ""}
            {r.fit ? (
              <>
                , <span className="ds-stack-look">{r.fit.toLowerCase()}</span>
              </>
            ) : null}
          </>
        ) : undefined
      }
      value={r.missing ?? undefined}
      tone={r.missing ? "look" : undefined}
      lit={r.zoneId === litRoomId}
      held={!!r.unit && held === r.unit.allocationId}
      drag={r.unit ? dragOf(r.unit.tray) : undefined}
      chevron={!r.unit?.tray}
      onPress={r.unit?.tray ? () => onArmPlace(r.unit!.tray!.placing) : () => onOpenRoom(r.zoneId)}
    />
  );

  return (
    <StackScreen label={sys.name}>
      <StackHead back="Systems" onBack={onBack} name={sys.name} nav={{ label: "Edit", onPress: onBuild }} />
      {/* every red thing, a row each: what fails the combination, then
          each zone short (the head's one line said only the first) */}
      {problems.length > 0 && (
        <StackGroup>
          {problems.map((p, i) => (
            <StackRow key={i} danger lead={<Lead icon="x" />} name={p.text} sub={p.why} chevron onPress={onBuild} />
          ))}
        </StackGroup>
      )}
      <StackGroup>
        <StackRow name={KIND_WORD[kind]} sub={brand ?? undefined} />
        <StackRow name="Heat load" sub={zonesWord(zones.length)} value={kwText(load)} strong />
      </StackGroup>
      <StackGroup>
        {rows.outdoor && unitRow("Outdoor", rows.outdoor, "outdoor")}
        {rows.ducted && unitRow("Ducted unit", rows.ducted, "ducted")}
        {rows.zones.map(zoneRow)}
        {/* Place all, over Add zones, while a head is still to place: each in
            its zone's middle, then the outdoor on the pointer (the 3570 walk,
            10 December 2026) */}
        {onPlaceAll && rows.zones.some((r) => r.unit && r.missing === "To place") && (
          <StackRow
            blue
            lead={<Lead icon="unit" />}
            name="Place all"
            onPress={() => {
              onPlaceAll();
              const next = rows.outdoor?.missing === "To place" ? rows.outdoor : rows.ducted?.missing === "To place" ? rows.ducted : null;
              if (next?.tray) onArmPlace(next.tray.placing);
            }}
          />
        )}
        <StackRow blue lead={<Lead icon="plus" />} name="Add zones" onPress={onAddZones} />
      </StackGroup>
      {quote && (
        <>
          <StackSection>On the quote</StackSection>
          <StackGroup>
            <StackRow name={quote.option} value={quote.value ?? undefined} chevron onPress={() => window.open(quote.href, "_blank", "noopener")} />
            <StackRow name="Customer" value={quote.customer} />
          </StackGroup>
        </>
      )}
      <StackGroup>
        {hasAir && <StackRow name="Air" chevron onPress={onAir} />}
        <StackRow name="Install details" value={asked ? `${asked.answered} of ${asked.total}` : ""} chevron onPress={() => setInstallOpen(true)} />
      </StackGroup>
    </StackScreen>
  );
}

/* A ZONE ON ANOTHER SYSTEM, SWITCHED ON HERE, IS ASKED FIRST (the 3570 walk,
   10 December 2026: the Kitchen/Family zone and its two heads left system C
   without a word, and only Undo brought them back). The question says where
   it is and what goes with it: a unit serving it alone moves with it, one
   serving a group of the old system's zones stays there. */
export function MoveZoneAsk({
  doc,
  zoneId,
  from,
  to,
  onMove,
  onClose,
}: {
  doc: DesignDocument;
  zoneId: string;
  from: string;
  to: string;
  onMove: () => void;
  onClose: () => void;
}) {
  const fromSys = doc.systems.find((s) => s.id === from);
  const toSys = doc.systems.find((s) => s.id === to);
  const zone = doc.objects.find((o) => o.id === zoneId);
  if (!fromSys || !toSys || !zone) return null;
  const name = String(zone.props.name ?? "Zone");
  const units = hasAllocations(fromSys)
    ? allocationsOf(fromSys).filter((a) => {
        const served = roomsServed(a);
        return a.role === "idu" && a.model && served.length === 1 && served[0] === zoneId;
      }).length
    : 0;
  return (
    <ConfirmDialog
      heading={`Move ${name} to ${toSys.name}?`}
      confirm="Move zone"
      cancel={`Keep it on ${fromSys.name}`}
      danger={false}
      onConfirm={onMove}
      onClose={onClose}
    >
      {units === 0
        ? `It is on ${fromSys.name}.`
        : `It is on ${fromSys.name}, and ${units === 1 ? "its unit goes" : `its ${units} units go`} with it.`}
    </ConfirmDialog>
  );
}

/* A SYSTEM'S ZONES, A SWITCH EACH (Isaac, 21 November 2026: "maybe a blue
   switch as its a mouse"). Every zone on the plan, the biggest load first; a
   switch saves itself, so a zone switched on is on the system at once and
   lights on the plan, where clicking a zone switches it too. A zone on
   another system says so, and switching it on asks before it moves it
   (MoveZoneAsk). The heat load is the
   zones switched on, so you stop when it suits one outdoor. The small zones
   are one row until it's opened.

   COMBINE, HERE AS ON ZONES (Isaac, 30 November 2026: "can you also put
   that button in the system builder", then "both as long as they dont
   clash" to https://claude.ai/artifact/KciD8TKqC9bwDDf9gaZVgh): at the top
   right of the head, a tick in place of each switch, the plan ticking too,
   and Combine makes the ticked one zone. Its ticks are this screen's own,
   apart from Zones', and end when the screen goes. */
const SMALL_KW = 1;
/* ZONES UNDER THEIR FLOOR (the 3570 walk, 10 December 2026: the list ran by
   load over all three floors, so Theatre on the second floor sat between
   Master bed and Retreat on the first). Each floor's zones by load, the
   floors from the ground up; one floor has no heading, as there is nothing
   to tell apart. */
type ZoneLoad = { z: RoomObj; kw: number | null };
function byFloor(doc: DesignDocument, list: ZoneLoad[]): { key: string; name: string | null; zones: ZoneLoad[] }[] {
  const floors = [...doc.floors].sort((a, b) => a.level - b.level);
  const groups = floors
    .map((f) => ({ key: f.id, name: floorDisplayName(f), zones: list.filter((x) => x.z.floorId === f.id) }))
    .filter((g) => g.zones.length > 0);
  const lost = list.filter((x) => !floors.some((f) => f.id === x.z.floorId));
  if (lost.length) groups.push({ key: "none", name: "No floor", zones: lost });
  return groups.length > 1 ? groups : [{ key: "all", name: null, zones: list }];
}

export function SystemZones({
  doc,
  systemId,
  built,
  onBack,
  onBuild,
  onDone,
  onToggleZone,
  combine = null,
  onCombine,
  onJoin,
}: {
  doc: DesignDocument;
  systemId: string;
  built: boolean;
  onBack: () => void;
  onBuild: () => void;
  onDone: () => void;
  onToggleZone: (zoneId: string, on: boolean) => void;
  /** the zones ticked to combine, in order; null while Combine is off */
  combine?: readonly string[] | null;
  /** Combine pressed ([]), a tick changed, or Cancel (null) */
  onCombine?: (ticks: string[] | null) => void;
  onJoin?: () => void;
}) {
  const [allOpen, setAllOpen] = useState(false);
  const sys = doc.systems.find((s) => s.id === systemId);
  /* the zones on as the screen opened stand first (a new system's lived-in
     rooms), so switching one off doesn't send it down the list */
  const [first] = useState(() => new Set(sys ? zoneIdsOf(sys) : []));
  /* the screen gone (another system open, Zones, the plan's own screens),
     its ticks go with it, so nothing is ticked out of sight */
  useEffect(() => () => onCombine?.(null), [onCombine]);
  if (!sys) return null;
  const mine = new Set(zoneIdsOf(sys));
  const ownerOf = (id: string) => doc.systems.find((s) => s.id !== sys.id && zoneIdsOf(s).includes(id)) ?? null;
  const all = doc.objects
    .filter((o): o is RoomObj => o.type === "room")
    .map((z) => ({ z, kw: roomLoadKw(doc, z) }))
    .sort((a, b) => Number(first.has(b.z.id)) - Number(first.has(a.z.id)) || (b.kw ?? 0) - (a.kw ?? 0));
  const isShown = (x: ZoneLoad) => allOpen || mine.has(x.z.id) || (x.kw ?? 0) >= SMALL_KW;
  const on = all.filter((x) => mine.has(x.z.id));
  const load = zonesLoadKw(on.map((x) => x.kw));
  if (combine && onCombine) {
    const ticked = combine.filter((id) => all.some((x) => x.z.id === id));
    const joinable = ticked.length >= 2 && canJoin(doc, ticked);
    const refused = joinRefusal(doc, ticked);
    const tick = (id: string, v: boolean) => onCombine(v ? [...ticked.filter((x) => x !== id), id] : ticked.filter((x) => x !== id));
    return (
      <StackScreen
        label="Combine zones"
        foot={
          <button type="button" className="ds-stack-main" disabled={!joinable} onClick={onJoin}>
            {ticked.length >= 2 ? `Combine ${ticked.length} zones` : "Combine"}
          </button>
        }
      >
        {/* Combine stays on until Done, so bed after robe is one go (the
            3570 walk, 10 December 2026: five bedrooms and their robes took
            five goes) */}
        <StackHead name={sys.name} nav={{ label: "Done", onPress: () => onCombine(null) }} />
        {refused ? (
          <StackGroup>
            <StackRow danger name={refused} />
          </StackGroup>
        ) : null}
        {byFloor(doc, all).map((g) => (
          <Fragment key={g.key}>
            {g.name ? <StackSection>{g.name}</StackSection> : null}
            <StackGroup>
              {g.zones.map(({ z, kw }) => {
                const owner = ownerOf(z.id);
                const name = String(z.props.name ?? "Zone");
                return (
                  <StackRow
                    key={z.id}
                    lead={<Tick checked={ticked.includes(z.id)} onChange={(v) => tick(z.id, v)} label={<span className="sr-only">{name}</span>} />}
                    name={name}
                    sub={owner ? `On ${owner.name}` : undefined}
                    value={kwText(kw)}
                  />
                );
              })}
            </StackGroup>
          </Fragment>
        ))}
      </StackScreen>
    );
  }
  return (
    <StackScreen
      label={sys.name}
      foot={
        built ? (
          <button type="button" className="ds-stack-second" onClick={onDone}>
            Done
          </button>
        ) : on.length > 0 ? (
          <button type="button" className="ds-stack-main" onClick={onBuild}>
            Build system
          </button>
        ) : null
      }
    >
      <StackHead
        back="Systems"
        onBack={onBack}
        name={sys.name}
        nav={onCombine && all.length >= 2 ? { label: "Combine", onPress: () => onCombine([]) } : undefined}
      />
      <StackGroup>
        <StackRow name="Heat load" sub={zonesWord(on.length)} value={kwText(load) || "0.0 kW"} strong />
      </StackGroup>
      {byFloor(doc, all).map((g) => {
        const shown = g.zones.filter(isShown);
        const small = g.zones.filter((x) => !isShown(x));
        return (
          <Fragment key={g.key}>
            {g.name ? <StackSection>{g.name}</StackSection> : null}
            <StackGroup>
              {shown.map(({ z, kw }) => {
                const owner = ownerOf(z.id);
                const name = String(z.props.name ?? "Zone");
                return (
                  <StackRow key={z.id} name={name} sub={owner ? `On ${owner.name}` : undefined} value={kwText(kw)}>
                    <Switch checked={mine.has(z.id)} onChange={(v) => onToggleZone(z.id, v)} label={<span className="sr-only">{name}</span>} />
                  </StackRow>
                );
              })}
              {small.length > 0 && (
                <StackRow
                  name={`${small.length} more, ${kwText(zonesLoadKw(small.map((x) => x.kw))) || "0.0 kW"}`}
                  sub={small.map((x) => String(x.z.props.name ?? "Zone")).join(", ")}
                  chevron
                  onPress={() => setAllOpen(true)}
                />
              )}
            </StackGroup>
          </Fragment>
        );
      })}
    </StackScreen>
  );
}

/* INSTALL DETAILS, A ROW A QUESTION (the bar and panel mock, "Yes, build
   it", 21 November 2026): each question by its short name, its answer under
   it, and Quoted while the answer is still the quote's
   (install-from-quote.ts), or To answer in orange. A row opens the
   questions, as Install details always has, to answer or change it. */
const SHORT: Record<string, string> = {
  "outdoor-sits": "Outdoor",
  "outdoor-drain": "Outdoor's water",
  controls: "Controls",
  "head-fixings": "Heads fix to",
  condensate: "Condensate",
  "electrical-work": "Electrical",
  "branch-joints": "Branches",
};

/** a word in lower case where it isn't a name (Wi-Fi, PAR-41MAA stay as
    they are) */
const lowerFirst = (s: string) => (/^[A-Z][a-z]+\b(?!-[A-Z])/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/** a question's answer in words: its ticked options, each with its own
    follow-ups' answers after it ("On a wall, heavy-duty bracket"), and a
    second option reading on in lower case ("Gravity, outside and pump") */
function answerWords(q: InstallQuestion, answers: Record<string, string[]>): string {
  const ticks = answers[q.id] ?? [];
  if (ticks.includes(NOT_SURE)) return "Not sure yet";
  return q.options
    .filter((o) => ticks.includes(o.id))
    .map((o) => {
      const more = (o.followUps ?? []).map((f) => answerWords(f, answers)).filter(Boolean);
      return [o.label, ...more.map(lowerFirst)].join(", ");
    })
    .map((w, i) => (i ? lowerFirst(w) : w))
    .join(" and ");
}

function InstallList({
  doc,
  pack,
  systemId,
  onBack,
  onOpen,
}: {
  doc: DesignDocument;
  pack: DataPack;
  systemId: string;
  onBack: () => void;
  onOpen: () => void;
}) {
  const sys = doc.systems.find((s) => s.id === systemId);
  if (!sys) return null;
  const answers = installAnswers(doc, sys);
  const quoted = (sys.settings.installQuoted ?? {}) as Record<string, unknown>;
  return (
    <div className="ds-install">
    <StackScreen label="Install details">
      <StackHead back={sys.name} onBack={onBack} name="Install details" />
      <StackGroup>
        {installQuestions(doc, pack, sys).map((q) => {
          const words = answerWords(q, answers);
          const fromQuote = !!words && stillQuoted(quoted[q.id], answers[q.id]);
          return (
            <StackRow
              key={q.id}
              name={SHORT[q.id] ?? q.text}
              sub={words || undefined}
              value={words ? (fromQuote ? "Quoted" : undefined) : "To answer"}
              tone={words ? undefined : "look"}
              chevron
              onPress={onOpen}
            />
          );
        })}
      </StackGroup>
    </StackScreen>
    </div>
  );
}
