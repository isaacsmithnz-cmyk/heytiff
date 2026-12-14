"use client";

import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { Icon } from "@/components/shell/icon";
import { Tooltip } from "@/components/parts/tooltip";
import type { OrgBrand } from "@/lib/org/brand";
import type { JobSearch } from "./job-search";
import type { JobLists } from "./job-picker";
export type { JobSearch, JobLists };
import {
  createDesign,
  newId,
  startedAgain,
  type DesignDocument,
  type DesignObject,
  type DesignSettings,
  type DesignVariantRef,
  type Point,
} from "@/lib/studio/document";
import { DEFAULT_FLOOR_HEIGHT_M, setFloorHeight } from "@/lib/studio/graph";
import { NOTE_INKS } from "@/lib/studio/notes";
import { CLIMATE_ZONES, sizingCapacityKw, type SizingBasis } from "@/lib/studio/loads";
import { effectiveClimateZone, effectiveBuildingType } from "@/lib/studio/summary";
import { pruneObjects, reconcileAttachedRuns, removedRoomIds } from "@/lib/studio/attach";
import { seatDuctsOnUnits } from "@/lib/studio/unit-plenum";
import {
  browserDesignStore,
  designFileName,
  exportDesignJson,
  SyncedDesignStore,
  type DesignStore,
  type DesignSummary,
} from "@/lib/studio/store";
import {
  noteAlive,
  noteBoot,
  setBuildStamp,
  noteGesture,
  readTrail,
} from "@/lib/studio/reload-breadcrumb";
import { noteKeptDesign, noteKeptJobAnswered } from "./studio-keeper";
import { RemoteDesignStore } from "@/lib/studio/remote-store";
import { History } from "@/lib/studio/history";
import {
  StudioCanvas,
  ALL_LAYERS_ON,
  DEFAULT_DRAW,
  isRunTool,
  type AirComponentKind,
  type ArmedComponent,
  type CanvasTool,
  type DrawOptions,
  type LayerFlags,
  type PlacingUnit,
  type ZoomApi,
} from "./canvas";
import { useWheelMode, setWheelMode } from "./wheel-mode";
import type { WheelMode } from "@/lib/studio/wheel";
import { useHintsOn, setHintsOn } from "./hints";
import { setPipeUnits, usePipeUnits } from "./pipe-units";
import { SchematicView } from "./vrf-schematic";
import { useArmedInk, setArmedInk } from "./note-ink";
import { pairPipeSizes } from "@/lib/studio/components";
import { ductsFollowGrille } from "@/lib/studio/duct-draw";
import { AirScreen, ComponentPalette, DEFAULT_AIR, GrilleHud, OutdoorWhereBar, PlenumHud, SpaceBar, UnitWhereBar, type AirState } from "./air-tools";
import { inSubfloor, planeOfOutdoor, planeOfWhere, underFloorFit, unitWhere, HANGERS_MM } from "@/lib/studio/unit-where";
import { addSpace, areaM2 as spaceAreaM2, askedSubfloor, canAdd, fitWords, floorFor, mentionWords, outlineOf, patchSpace, removeSpace, spaceOf, subfloorFromReading, SPACE_LEVEL, SPACE_NAME, type SpaceKind, type SubfloorAsk } from "@/lib/studio/floor-spaces";
import { FloorSpaceOverlay } from "./floor-space-overlay";
import { GRILLE_SIZES, clampSupply, grilleMount, grilleSize, grilleSplit, grilleStream, grilleStyle, halfOf, isGrille, respotSplitRuns, supplyAtWidth, type Grille } from "@/lib/studio/grilles";
import { claimZone, newSystem, startLikeLast, toggleZone, zoneIdsOf } from "@/lib/studio/zones";
import { doneBlockers, systemFindings } from "@/lib/studio/verdict";
import { SystemsPanel } from "./systems-panel";
import { canLeaveOut, leaveOut, putBack } from "@/lib/studio/left-out";
import { addQuotedOption, canAddQuoted, quotedInDesign, quotedOptions, type QuotedLine } from "@/lib/studio/from-quote";
import { MoveZoneAsk, SystemScreen, SystemsList } from "./systems-stack";
import { BuildingScreen, BuildingsScreen, MoveZonesScreen } from "./buildings-stack";
import { BuildingKeeper } from "./building-keeper";
import { addBuilding, addFloorTo, apartOn, buildingsOf, floorRowName, floorWord, HOUSE, keepApart, levelWords, makeBuilding, moveZones, nameForApart, tidyBuildings } from "@/lib/studio/buildings";
import { AirPanel, type AirShow } from "./air-panel";
import { airRows, airTags } from "@/lib/studio/air-view";
import { SetupPanel } from "./setup-panel";
import { pastPrint, sheetUnitOf } from "@/lib/studio/figure-bounds";
import { RoomPanel, RoomsPanel } from "./rooms-panel";
import { foundOn, joinOnSystem, joinRooms, keepFound, markOnScale, readyFloor, readyFromPlans, splitZone } from "@/lib/studio/room-edit";
import { partsOf } from "@/lib/studio/zone-parts";
import type { Suggestion } from "@/lib/studio/rooms-from-reading";
import { RISER_PAINT } from "@/lib/studio/duct-size";
import { StudioFlowContext, useStudioFlow, type StudioFlow } from "./flow";
import { ClearDesignDialog } from "./clear-design-dialog";
import { QuoteTakes } from "./quote-takes";
import type { QuoteOnDesign } from "@/lib/quotes/design-units-server";
import { cents2 } from "@/lib/quotes/quote-sum";
import { clearKeeping, keptLabelOf } from "@/lib/studio/clear-design";
import { measuredForJob, setupNeeds, shareAcrossSet } from "@/lib/studio/plan-set";
import { InstallQuestions } from "./install-questions";
import { isAirCapable, moduleFor } from "@/lib/studio/modules";
import { SystemBuilder, ZoneStanding } from "./system-builder";
import { deleteZone, placeAll, releaseSystem, releaseZones, moveZone, removeZone, unclaimWithoutPack } from "@/lib/studio/builder";
import { roomAtPoint, roomCoverage, roomsServedBy, systemPairKw } from "@/lib/studio/coverage";
import { nextMoveZones, type NextMove } from "@/lib/studio/next-move";
import { StudioHelp } from "./studio-help";
import type { RoomObj } from "@/lib/studio/loads-room";
import { PlansPanel } from "./plans-panel";
import { StepPrompt } from "./step-prompt";
import {
  floorDisplayName,
  formatLevel,
  orphanedRefs,
  RemotePlanImages,
  sharedPlanRefs,
  splitFloorOffSheet,
  type PlanImages,
} from "@/lib/studio/plans";
import { SummaryView } from "./summary/summary";
import { useOrgBrand } from "./summary/use-org-brand";
import type { SimReady } from "./summary/sim-card";
import { buildSimModel } from "@/lib/studio/sim";
import {
  isFloorApproved,
  setFloorApproval,
  simApprovalState,
} from "@/lib/studio/sim-approval";
import { RoomModal } from "./room-modal";
import { ReferenceViewer } from "./reference-viewer";
import { SimPresentMode } from "./sim-present";
import { SimRuntime } from "@/lib/studio/sim-runtime";
import { flatAddress, type JobPrefill, type StudioJobHit } from "@/lib/studio/job-link";
import { Fade } from "@/components/parts/fade";
import { suggestedRooms, withChecks, type PlanReading } from "@/lib/studio/reading";
import { designFromPlans, type JobPlanRead } from "@/lib/jobs/plans";
import { PLAN_POLL_MS } from "@/lib/jobs/plans-client";
import { plansInDesign, withJobPlans } from "@/lib/studio/job-plan-floors";
import { newerPlan, planUpdate, sheetsChanged, updatePlans, type PlanUpdate } from "@/lib/studio/update-plans";
import { NewerPlansRow, NewPlansDialog, UpdatePlansDialog, type NewPlansState } from "./update-plans-dialog";
import { LinkJobDialog } from "./summary/job-attach";
import { PlansDialog, type ChosenFloors } from "@/components/workboard/board/plans-dialog";
/* the job's Scope column loads as it is opened: it carries Tiff's
   conversation hook, which the Studio has no other need of */
const ScopeColumn = dynamic(() => import("./scope-column").then((m) => m.ScopeColumn), { ssr: false });
import type { DataPack, IndoorUnit } from "@/lib/studio/packs/schema";
import type { LibraryManifest } from "@/lib/studio/packs/library";
import { designBrands, joinPacks, NO_PACK } from "@/lib/studio/packs/merge";
import { Button } from "@/components/parts/button";
import { ConfirmDialog } from "@/components/parts/dialog";
import { AskTiffPill } from "@/components/notes/tiff-button";
import Link from "next/link";
import { openInTab, subscribeTabs, tabsServerSnapshot, tabsSnapshot } from "@/components/shell/open-tabs";
import { jobPageHref } from "@/lib/shell/links";
import { aDialogHasTheKeys } from "@/lib/studio/keys";
import { useNoteScopeScreen } from "@/components/notes/note-context";
import { TIFF_APPLY, type TiffApply } from "@/lib/brain/ask-client";
import type { RoofReading } from "@/lib/studio/reading";
import { DesignHome } from "./home";
import type { JobPlanFixes } from "./new-design";
import { RoomsFromPlan } from "./rooms-from-plan";
import { ALL_FLOORS, View3D, type About3D, type Look3D, type Pick3D } from "./view-3d";
import { sceneOf, type Scene3D } from "@/lib/studio/scene3d";
import "./studio.css";

/* The sim flag never changes after load, so there is nothing to subscribe to —
   this store is read once and then quiet. Both functions are module-level
   constants: useSyncExternalStore re-reads whenever the subscribe or snapshot
   identity changes, so defining them inline would re-read every render. */
const subscribeNever = () => () => {};
const readSimFlag = (): boolean => {
  try {
    return (
      process.env.NEXT_PUBLIC_STUDIO_SIM === "1" ||
      window.localStorage.getItem("studio.sim") === "1"
    );
  } catch {
    return false; // storage unavailable (private mode, blocked cookies)
  }
};


/* server actions load lazily so jsdom tests never parse the auth0 runtime —
   same pattern as remote-store.ts */
const packActions = () => import("@/app/actions/studio-packs");
const studioActions = () => import("@/app/actions/studio");

/* Design Studio — Stage 0: shell mount, home + new-design flow, workflow
   stepper, autosaving document, per-stage empty states. The canvas engine,
   plans pipeline and system modules land in Stages 1+ on top of this frame. */

/* Four screens, three tabs: Plans (step 0) lives behind the menu's "Edit
   plans"; Design (1), Schematic (3) and Summary (2) are the tab switcher.
   On Plans no tab lights up. The Schematic is the VRF pipework as a diagram
   (vrf-schematic.tsx), between the drawing it is read off and the sheet. */
const TABS = [
  { step: 1, label: "Design" },
  { step: 3, label: "Schematic" },
  { step: 2, label: "Summary" },
] as const;

/* screen-swap timings — see throughSwap(). Must stay in step with the .2s
   exit transitions on `.dstudio.swapping .ds-home-stack` in studio.css: the
   leaving screen has to be fully gone before the swap lands. */
const SWAP_OUT_MS = 200;
/* failed-save retry: doubles from 5s to a 60s ceiling. Long enough that a
   session-long outage keeps being retried, slow enough never to be a poll. */
const RETRY_BASE_MS = 5_000;
const RETRY_MAX_MS = 60_000;
const SWAP_PAINT_MS = 16; // one frame, so the arriving screen has a state to animate from
/* how long Start again and Delete design wait on a save already on its way
   before going ahead without it */
const SETTLE_MAX_MS = 15_000;

/* menu Export — the .heytiff-design.json download; round-trips through the
   Home screen's "Import design file" (openDesignJson) */
function downloadDesign(doc: DesignDocument) {
  const url = URL.createObjectURL(
    new Blob([exportDesignJson(doc)], { type: "application/json" })
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = designFileName(doc);
  a.click();
  URL.revokeObjectURL(url);
}

/** test/harness seam — defaults to the auth-gated server action. Loads one
    brand's pack, the newest installed. */
export type PackLoader = (brand: string) => Promise<{
  pack: DataPack;
  version: string;
} | null>;

/** test/harness seam — defaults to the auth-gated server action */


export function Studio({
  flow = "current",
  store,
  planImages,
  packLoader,
  sm8Jobs,
  jobSearch,
  jobLists,
  openDesignId,
  forJob,
  jobPlans,
  buildStamp,
  brand: servedBrand,
  library,
  planReader,
  jobPlanFixes = JOB_PLAN_FIXES,
}: {
  /** Tiff's plan reader; the server's in the app, a stand-in in tests */
  planReader?: PlanReader;
  /** New design's Settle N first on the job's own plans; the job card's actions in the app, stand-ins in tests */
  jobPlanFixes?: JobPlanFixes;
  store?: DesignStore;
  planImages?: PlanImages;
  packLoader?: PackLoader;
  /** ServiceM8 is connected AND this person may read the client book — the
      route decides both. Off means the new-design step never mentions it. */
  sm8Jobs?: boolean;
  jobSearch?: JobSearch;
  /** New design's Recent and All jobs; a host with its own job search brings its own, or none */
  jobLists?: JobLists;
  /** `?design=<id>` — open this design instead of landing on Home. What a
      link from the Workboard's job sheet arrives with. */
  openDesignId?: string;
  /** `?job=<id>` with no design on it yet — the quote's Design step (Isaac,
      28 October 2026): New design opens on the job, READ ON THE SERVER by
      the route, its street for the name and nothing to search for. */
  forJob?: JobPrefill;
  /** the job's plans (lib/jobs/plans.ts), READ ON THE SERVER by the route
      with `forJob`: New design offers them in the drop zone's place */
  jobPlans?: JobPlanRead[];
  /** Which build this tab is running, READ ON THE SERVER by the route. Only
      the reload breadcrumb uses it: it is how a tab that came back on a
      DIFFERENT deployment can say so, rather than guessing from the page. */
  buildStamp?: string;
  /** The business's letterhead, READ ON THE SERVER by the route. Held here
      rather than in the Summary sheet that renders it, because here is where
      it can be in hand before the sheet is opened — the logo is primed into
      the browser cache from the moment a design is, and the sheet's first
      paint already carries its frame. Absent (the tests), the hook asks for
      it itself. */
  brand?: OrgBrand;
  /** What the studio can design with — brand, system, series, model — READ
      ON THE SERVER by the route (packs/library.ts). Home lists it and says
      what arrived since this browser last looked. Absent (the tests, the
      harness), Home has no library door at all. */
  library?: LibraryManifest;
  /** the shipping flow, or the reworked one under test (flow.tsx) */
  flow?: StudioFlow;
}) {
  // the store is browser-only; create it lazily so SSR prerender never touches
  // it. Server rows are the source of truth; localStorage is the crash buffer.
  const storeRef = useRef<DesignStore | null>(null);
  /* Written long-hand, not `??=`: React Compiler 1.0 cannot lower a `??=`
     assignment and gives up on the WHOLE component when it meets one. */
  const getStore = useCallback(() => {
    if (storeRef.current === null) {
      storeRef.current =
        store ??
        new SyncedDesignStore(new RemoteDesignStore(), browserDesignStore());
    }
    return storeRef.current;
  }, [store]);
  const planImagesInst = useMemo(
    () => planImages ?? new RemotePlanImages(),
    [planImages]
  );
  /* the brands a system can be built in: every installed pack, as the
     library lists them, in its order */
  const brandChoices = useMemo(() => library?.brands.map((b) => ({ id: b.id, name: b.name })), [library]);

  /* THE LETTERHEAD IS HELD AT THE TOP, not by the sheet that prints it. Held
     here it is in hand — and its logo already fetched — before Summary is
     ever pressed, which is the difference between a document that opens
     branded and one that opens plain and then reshapes around a frame. */
  const brand = useOrgBrand(servedBrand);

  /* null = the list has not answered yet. THREE STATES, not two: loading,
     empty, and no-matches. Collapsing the first into the second is how the
     home screen came to say "No designs yet" to somebody with three. */
  const [recents, setRecents] = useState<DesignSummary[] | null>(null);
  const [doc, setDoc] = useState<DesignDocument | null>(null);
  const [step, setStep] = useState(0);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "local">(
    "saved"
  );
  /** how long to wait before the next automatic retry (see the effect below) */
  const retryIn = useRef(RETRY_BASE_MS);
  /* menu New lands on Home with the new-design wizard already open; so does
     a studio opened on a job (`forJob`) */
  const [homeAutoNew, setHomeAutoNew] = useState(Boolean(forJob));
  /* the job it was opened on, until answered: a design started on it, or
     the New design dialog closed (studio-keeper.tsx) */
  const [jobAsk, setJobAsk] = useState<JobPrefill | null>(forJob ?? null);

  const [swapping, setSwapping] = useState(false);
  /* true only while the OLD screen is leaving. The well's colour keys off this so
     it can start dissolving the moment you leave the canvas, instead of holding
     on until the swap lands. */
  const [exiting, setExiting] = useState(false);

  const refreshRecents = useCallback(() => {
    const store = getStore();
    /* paint what this machine already knows FIRST — a localStorage read — and
       let the merged answer replace it when the server gets back. Only a
       machine that has never opened a design here sees the loading state at
       all, and then it is telling the truth. */
    if (store.listLocal)
      void store.listLocal().then((local) => {
        if (local.length > 0) setRecents((cur) => cur ?? local);
      });
    void store.list().then(setRecents);
  }, [getStore]);

  useEffect(() => {
    refreshRecents();
  }, [refreshRecents]);

  /* Run a screen swap as a hand-off rather than a cross-fade: the leaving screen
     clears out, then the arriving one comes in. `swapping` drives both sides in
     studio.css — the start screen sinks downward and rises back from below, the
     editor fades.

     `prepare` (the load/save) runs DURING the exit, so the travel time is real
     work: by the time the start screen has sunk away, the design is loaded and
     the canvas can arrive already populated. `apply` then mounts the new screen
     in its "away" state, and one paint beat later `swapping` drops so it has a
     frame to animate in from. */
  const swapTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    const timers = swapTimers.current;
    return () => timers.forEach(clearTimeout);
  }, []);
  const throughSwap = useCallback(
    async <T,>(prepare: () => T | Promise<T>, apply: (value: T) => void) => {
      const wait = (ms: number) =>
        new Promise<void>((r) => {
          swapTimers.current.push(setTimeout(r, ms));
        });
      setSwapping(true);
      setExiting(true);
      /* A `finally` would say this once, but React Compiler 1.0 cannot lower
         a try with a finalizer and gives up on the WHOLE component when it
         meets one — so the two cleanup lines are spelled out on both exits
         instead. Keep them in step. */
      try {
        const [value] = await Promise.all([prepare(), wait(SWAP_OUT_MS)]);
        apply(value);
        setExiting(false); // same commit as the swap: the old screen is gone
        await wait(SWAP_PAINT_MS);
      } catch (e) {
        setSwapping(false); // always bring the screen back, even if the load throws
        setExiting(false);
        throw e;
      }
      setSwapping(false);
      setExiting(false);
    },
    []
  );

  /* A scale measured by hand in a design made from a job's plan goes onto
     the plan: one set of plans, on the job (14 November 2026). */
  const scaleSeen = useRef<DesignDocument | null>(null);
  useEffect(() => {
    const prev = scaleSeen.current;
    scaleSeen.current = doc;
    if (!sm8Jobs || !doc || !prev) return;
    for (const m of measuredForJob(prev, doc)) savePlanScaleOnJob(m.planId, m.page, m.mmPerPx);
  }, [doc, sm8Jobs]);

  /* Every mutation flows through here so updatedAt always bumps and the
     autosave below sees one consistent object. */
  const mutate = useCallback((fn: (d: DesignDocument) => DesignDocument) => {
    setSaveState("saving");
    setDoc((d) => {
      if (!d) return d;
      const next = fn(d);
      return {
        ...next,
        meta: { ...next.meta, updatedAt: new Date().toISOString() },
      };
    });
  }, []);

  /* ── THE SAVE GATE: Start again and Delete design ──
     Every save of the open design goes through here, so neither can be undone
     by a save that was already on its way. A server save can't be called
     back once it has left, so the ones in flight are counted, and Start
     again waits for them to land before its own goes; anything still holding
     the content it cleared (a document older than the moment it was pressed)
     is dropped. A deleted design is never written again, here or in the
     crash buffer. */
  const inFlight = useRef(new Set<Promise<void>>());
  const restarts = useRef(new Map<string, { at: string; settled: Promise<unknown> }>());
  const deleted = useRef(new Set<string>());
  const stale = useCallback((d: DesignDocument) => {
    if (deleted.current.has(d.id)) return true;
    const mark = restarts.current.get(d.id);
    return Boolean(mark && d.meta.updatedAt < mark.at);
  }, []);
  /* the saves on their way now, landed or failed, or the cap */
  const settleSaves = useCallback(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cap = new Promise<void>((r) => {
      timer = setTimeout(r, SETTLE_MAX_MS);
    });
    return Promise.race([Promise.allSettled([...inFlight.current]), cap]).then(() => clearTimeout(timer));
  }, []);
  const saveDoc = useCallback(
    async (d: DesignDocument) => {
      if (stale(d)) return;
      const mark = restarts.current.get(d.id);
      if (mark) await mark.settled;
      if (stale(d)) return; // started again, or deleted, while it waited
      const p = getStore().save(d);
      inFlight.current.add(p);
      const done = () => {
        inFlight.current.delete(p);
      };
      p.then(done, done);
      return p;
    },
    [getStore, stale]
  );
  const stashDoc = useCallback(
    (d: DesignDocument) => {
      if (!stale(d)) void getStore().stash?.(d);
    },
    [getStore, stale]
  );

  /* Autosave: every change hits the local crash buffer immediately, then a
     debounced full save goes to the server. If the server is unreachable the
     design is still safe locally — the indicator says so. */
  useEffect(() => {
    if (!doc) return;
    stashDoc(doc);
    const t = setTimeout(() => {
      void saveDoc(doc)
        .then(() => {
          retryIn.current = RETRY_BASE_MS;
          setSaveState("saved");
        })
        .catch(() => setSaveState("local"));
    }, 600);
    return () => clearTimeout(t);
  }, [doc, saveDoc, stashDoc]);

  /* A failed save retries ITSELF. Nothing did before: the debounce only fires
     on the next edit, so a design saved while the connection was down could
     sit local long after the network came back, with the amber pill the only
     hint and a click the only cure.

     Two triggers. `online` is the fast one — the browser telling us the
     connection is back — and it retries at once and resets the wait. The
     backoff is the honest one, because `online` lies both ways: it doesn't
     fire for a server that was down rather than a network that was, and it
     fires on a captive portal that goes nowhere. Doubling from 5s to a 60s
     ceiling keeps trying for a session-long outage without ever becoming a
     poll. */
  const latestDoc = useRef(doc);
  useEffect(() => {
    latestDoc.current = doc;
  }, [doc]);

  useEffect(() => {
    if (saveState !== "local") return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    /* An automatic attempt does NOT flip the pill to "Saving…". Partly because
       a flicker every few seconds is noise for a fact that hasn't changed —
       the design IS still saved locally — and partly because it would end this
       effect mid-flight (the state is its own dependency) and take the retry
       schedule with it. Each failure arms the next attempt from inside the
       same effect instead. A save the USER asked for still reports itself. */
    const attempt = () => {
      const d = latestDoc.current;
      if (stopped || !d) return;
      void saveDoc(d)
        .then(() => {
          if (stopped) return;
          retryIn.current = RETRY_BASE_MS;
          setSaveState("saved");
        })
        .catch(() => {
          if (stopped) return;
          retryIn.current = Math.min(retryIn.current * 2, RETRY_MAX_MS);
          timer = setTimeout(attempt, retryIn.current);
        });
    };

    timer = setTimeout(attempt, retryIn.current);
    const onOnline = () => {
      retryIn.current = RETRY_BASE_MS;
      clearTimeout(timer);
      attempt();
    };
    window.addEventListener("online", onOnline);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("online", onOnline);
    };
  }, [saveState, saveDoc]);

  /* Tiff reading the plans of the design just started: while she reads, and what she read */
  const [readingNow, setReadingNow] = useState<{ id: string; state: "reading" | "read" | "failed"; rooms: number } | null>(null);
  const readPlans = useCallback(
    async (id: string) => {
      setReadingNow({ id, state: "reading", rooms: 0 });
      const mark = restarts.current.get(id);
      const reading = await (planReader ?? readPlansOnServer)(id);
      /* the design was started again (or deleted) while she read: what she
         read was the plans it no longer has */
      if (restarts.current.get(id) !== mark || deleted.current.has(id)) return;
      if (!reading) {
        setReadingNow({ id, state: "failed", rooms: 0 });
        return;
      }
      setReadingNow({ id, state: "read", rooms: roomsRead(reading) });
      /* kept on the design: the open one through the same pipeline as every
         edit, or straight into the store when another design is open by now */
      if (latestDoc.current?.id === id) {
        mutate((d) => (d.id === id ? subfloorFromReading({ ...d, reading: withChecks(reading, d) }) : d));
      } else {
        const stored = await getStore().load(id).catch(() => null);
        if (stored) await saveDoc(subfloorFromReading({ ...stored, reading: withChecks(reading, stored) })).catch(() => {});
      }
    },
    [planReader, mutate, getStore, saveDoc]
  );

  const jobSearchFn = useCallback(
    (q: string) => (jobSearch ?? ((t: string) => studioActions().then((a) => a.searchStudioJobs(t))))(q),
    [jobSearch]
  );
  /* New design's Recent and All jobs, from the same actions as the search */
  const jobListsFn = useMemo<JobLists | undefined>(
    () =>
      jobLists ??
      (jobSearch
        ? undefined
        : {
            recent: (ids) => studioActions().then((a) => a.readStudioJobs(ids)),
            list: (from, limit) => studioActions().then((a) => a.listStudioJobs(from, limit)),
          }),
    [jobLists, jobSearch]
  );

  const openDesign = useCallback((d: DesignDocument) => {
    deleted.current.delete(d.id); // back, e.g. from a file: it saves again
    setDoc(d);
    // reopen straight into the canvas so you resume where you were working —
    // blank designs always, and any plan design that already has floors built.
    // Only a plan design with nothing set up yet starts on Plans (upload → pick
    // → stack); once floors exist, Plans is a place you step *back* to, not into.
    setStep(d.meta.mode === "blank" || d.floors.length > 0 ? 1 : 0);
  }, []);

  /* ── arriving on a named design (`?design=<id>`, e.g. from a job sheet) ──

     Runs once, on mount, and only when nothing is open — never a swap, because
     there is no screen to leave: the studio opens ON the design rather than
     landing on Home and then travelling.

     A design that isn't there — deleted, or another org's id typed in — is
     said out loud rather than silently dropping you on Home wondering whether
     the link was broken or you were. */
  const [openFailed, setOpenFailed] = useState(false);
  /* nothing to say about the URL until an arrival has settled — see the sync
     effect below, which must not clear the very id it is being asked to open */
  const [arrived, setArrived] = useState(!openDesignId);
  /* ── MID-ARRIVAL: the reload's blank beat ──
     `doc` is null until the named design has loaded, and the screen below
     renders `doc ? Editor : Home` — so an arrival used to paint the INDEX
     first, list of designs and all, and drop the editor over it a moment
     later. On a reload that reads as "it lost my design", which is exactly
     how it was reported; the deep link was working the whole time and the
     flash was the entire bug (Isaac, 2026-08-26).

     Held blank rather than given a skeleton of its own: the store is
     local-first, so on the reload this exists for the beat is short, and the
     editor fading up out of nothing is the same motion as opening a design
     from the index. A failed id is NOT an arrival any more — `arrived` turns
     true either way — so Home still gets to say the link was dead. */
  const arriving = Boolean(openDesignId) && !arrived;
  const openedOnce = useRef(false);
  useEffect(() => {
    /* `arrived` too: the studio is kept alive behind other tabs
       (studio-keeper.tsx), and coming back re-runs this effect after its
       cleanup let a re-run through; once the arrival has settled, the link
       has been answered and the design open now is whatever was chosen
       since */
    if (!openDesignId || openedOnce.current || arrived) return;
    openedOnce.current = true;
    let live = true;
    void getStore()
      .load(openDesignId)
      .catch(() => null)
      .then((d) => {
        if (!live) return;
        if (d) openDesign(d);
        else setOpenFailed(true);
        setArrived(true);
      });
    return () => {
      live = false;
      /* and let a re-run try again. The guard above is a ref, so it survives a
         teardown that the in-flight load does NOT: without this, a double
         mount (React StrictMode in dev, or any remount) leaves the first load
         cancelled by `live` and the second refused by the ref, and the design
         named in the URL silently never opens. */
      openedOnce.current = false;
    };
  }, [openDesignId, getStore, openDesign, arrived]);

  /* ── the URL says which design is open ──

     `?design=<id>` is how a job sheet links in, and it is also how this screen
     survives being reloaded. Everything the studio knows lives in client
     state, so with a bare `/dashboard/studio` in the address bar any reload —
     a refresh, a deploy landing, a session hiccup, anything that quietly
     reloads the tab mid-session — comes back to Home with the design you were
     drawing nowhere in sight and no hint in the URL that anything happened.
     With the id there, the same reload comes back to the design.

     It used to be STRIPPED on arrival, for a real reason poorly served: a
     parameter left behind after you closed a design would drag you back into
     it on the next refresh. Keeping it IN STEP answers that properly — it is
     removed when you go Home, which is the moment you actually left.

     `replaceState`, never a router navigation: only the query moves, and the
     App Router folds that change into its own URL without a server round trip
     (`linking-and-navigating.md`, "Native History API"). A push would stack a
     history entry per design opened, turning Back into a tour of everything
     you looked at; and a `router.replace` would re-run the page on the server
     — including its capability check — for a change the server needn't hear
     about at all. The PATH never moves: the shell keys its outlet on pathname,
     and writing that would remount this whole screen. */
  /* Named out here rather than read off `doc` inside the effect, for two
     reasons. The dependency is the ID, not the document: `doc` is a new object
     on every stroke, and the URL has nothing to say about any of them. And
     React Compiler 1.0 cannot lower a value block — an optional chain, a `??`,
     a ternary — inside a try/catch, and answers by giving up on the WHOLE
     component, silently: lint, build and tests look identical either way. The
     canvas hoists its setPointerCapture calls out of a try for the same
     reason, and says so at the top of that file. */
  const openId = doc ? doc.id : null;

  /* ── the breadcrumb: why did this tab reload? ──
     A full document load wipes everything above and drops you on Home, and
     until now it left no trace — which is exactly why "it jumps back to the
     studio home page mid-design" could only ever be answered with a shortlist
     of suspects. Each load now reads what the previous one looked like as it
     ended and writes down which kind of ending it was, so the NEXT occurrence
     names the cause instead of us reasoning about it. Local, no network.

     The alive-crumb is rewritten whenever the open design changes and again on
     the way out; the gesture listeners are what separate a reload the person
     asked for from one that simply happened to them. */
  /* the stamp as it was at mount — a document boots once, so the effect must
     not re-run, and a ref says that without silencing the dependency rule */
  const stampAtMount = useRef(buildStamp);
  /* once per studio, not per showing: kept alive behind other tabs, the
     studio's effects re-run each time it comes back, and that is not a boot */
  const bootNoted = useRef(false);
  useEffect(() => {
    if (!bootNoted.current) {
      bootNoted.current = true;
      setBuildStamp(stampAtMount.current);
      noteBoot();
    }
    window.__htDiag = readTrail;
    const gesture = () => noteGesture();
    window.addEventListener("pointerdown", gesture, { passive: true });
    window.addEventListener("keydown", gesture, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", gesture);
      window.removeEventListener("keydown", gesture);
    };
  }, []);
  useEffect(() => {
    noteAlive(openId, false);
    /* pagehide, not beforeunload: it fires for the back/forward cache and on
       mobile teardowns that never send beforeunload at all. */
    const bye = () => noteAlive(openId, true);
    window.addEventListener("pagehide", bye);
    return () => window.removeEventListener("pagehide", bye);
  }, [openId]);
  useEffect(() => {
    if (!arrived) return;
    /* told first, so the keeper and the address agree the moment the
       address changes */
    noteKeptDesign(openId);
    try {
      const here = new URL(window.location.href);
      // `get` already answers null when absent, so this needs no `??`
      if (here.searchParams.get("design") === openId) return;
      if (openId) here.searchParams.set("design", openId);
      else here.searchParams.delete("design");
      window.history.replaceState(null, "", `${here.pathname}${here.search}`);
    } catch {
      /* no history or URL in this environment — the design is still open */
    }
  }, [openId, arrived]);

  /* ── the job it was opened on, once answered ──
     A design started on it, or the New design dialog closed: the keeper
     hears it (Design it again on the job asks again), and `?job=` leaves the
     address, `&new` with it, so a reload or a redraw of the page never asks
     it twice. The keeper reads the job off the address (bug 120). */
  const askingJob = jobAsk !== null && openId === null;
  useEffect(() => {
    if (askingJob) return;
    noteKeptJobAnswered();
    try {
      const here = new URL(window.location.href);
      /* compared, not asked with `&&`: React Compiler won't lower a value
         block inside a try (see `openId` above) */
      const before = here.search;
      here.searchParams.delete("job");
      here.searchParams.delete("new");
      if (here.search === before) return;
      window.history.replaceState(null, "", `${here.pathname}${here.search}`);
    } catch {
      /* no history or URL in this environment */
    }
  }, [askingJob]);

  /* undo/redo restores an exact prior document — no updatedAt bump. Except
     Tiff's read: it lands outside the undo history, so a snapshot taken
     before it arrived has none, and restoring that snapshot used to throw
     a paid read away (Isaac, 29 October 2026: "I don't want to have to redo
     all of TIFF's things"). The read on the design now always stays. */
  const replaceDoc = useCallback((d: DesignDocument) => {
    setSaveState("saving");
    setDoc((cur) => (cur && cur.id === d.id && cur.reading && !d.reading ? { ...d, reading: cur.reading } : d));
  }, []);

  /* ── design variations: sibling documents sharing a variants[] roster ── */
  const addVariant = useCallback(async () => {
    if (!doc) return;
    const now = new Date().toISOString();
    const currentLabel = doc.meta.variantLabel ?? "Option 1";
    const existing: DesignVariantRef[] =
      doc.variants.length > 0 ? doc.variants : [{ id: doc.id, label: currentLabel }];
    const newDocId = newId("dsn");
    const nextLabel = `Option ${existing.length + 1}`;
    const allVariants = [...existing, { id: newDocId, label: nextLabel }];

    const updatedCurrent: DesignDocument = {
      ...doc,
      meta: { ...doc.meta, variantLabel: currentLabel, updatedAt: now },
      variants: allVariants,
    };
    const newDoc: DesignDocument = {
      ...doc,
      id: newDocId,
      meta: { ...doc.meta, variantLabel: nextLabel, createdAt: now, updatedAt: now },
      variants: allVariants,
    };

    await getStore().save(updatedCurrent);
    await getStore().save(newDoc);
    // older siblings (3rd+ option) need the fuller roster too
    await Promise.all(
      existing
        .filter((v) => v.id !== doc.id)
        .map(async (v) => {
          const sib = await getStore().load(v.id);
          if (sib) await getStore().save({ ...sib, variants: allVariants });
        })
    );
    setDoc(newDoc);
    refreshRecents();
  }, [doc, getStore, refreshRecents]);

  const switchVariant = useCallback(
    async (id: string) => {
      if (!doc || id === doc.id) return;
      await getStore()
        .save(doc)
        .catch(() => {});
      const d = await getStore().load(id);
      if (d) setDoc(d); // keep the current step — this is the same editing session
    },
    [doc, getStore]
  );

  const renameVariant = useCallback(
    async (label: string) => {
      if (!doc) return;
      const trimmed = label.trim();
      if (!trimmed || trimmed === doc.meta.variantLabel) return;
      const updatedVariants = doc.variants.map((v) =>
        v.id === doc.id ? { ...v, label: trimmed } : v
      );
      mutate((d) => ({
        ...d,
        meta: { ...d.meta, variantLabel: trimmed },
        variants: updatedVariants,
      }));
      await Promise.all(
        updatedVariants
          .filter((v) => v.id !== doc.id)
          .map(async (v) => {
            const sib = await getStore().load(v.id);
            if (sib) await getStore().save({ ...sib, variants: updatedVariants });
          })
      );
    },
    [doc, getStore, mutate]
  );

  /* leaving the editor: flush the debounce before going (the local buffer already
     has it) — this runs during the fade-out, then backToHome lands the swap */
  const flushSave = useCallback(async () => {
    if (doc) {
      await saveDoc(doc).catch(() => {});
    }
  }, [doc, saveDoc]);

  const backToHome = useCallback(
    (opts?: { autoNew?: boolean }) => {
      setHomeAutoNew(Boolean(opts?.autoNew));
      setDoc(null);
      refreshRecents();
    },
    [refreshRecents]
  );

  /* menu Save — the same pipeline as autosave, just on demand. The debounced
     save may fire again right after; the upsert is idempotent. */
  const saveNow = useCallback(() => {
    if (!doc) return;
    setSaveState("saving");
    void saveDoc(doc)
      .then(() => {
        retryIn.current = RETRY_BASE_MS;
        setSaveState("saved");
      })
      .catch(() => setSaveState("local"));
  }, [doc, saveDoc]);

  /* ── the menu's Start again and Delete design ── */
  const [asking, setAsking] = useState<"again" | "delete" | null>(null);
  /* a new editor for the design started again: no undo back into what it cleared */
  const [restartCount, setRestartCount] = useState(0);

  /* Confirmed: the design keeps its plans and rooms and loses what was
     added on them, saved behind any save already on its way, on the canvas. */
  const startAgain = useCallback(() => {
    const cur = latestDoc.current;
    if (!cur) return;
    const fresh = startedAgain(cur);
    restarts.current.set(cur.id, { at: fresh.meta.updatedAt, settled: settleSaves() });
    setReadingNow(null);
    setRestartCount((n) => n + 1);
    setSaveState("saving");
    setDoc(fresh);
    setStep(fresh.meta.mode === "blank" || fresh.floors.length > 0 ? 1 : 0);
  }, [settleSaves]);

  /* the next flow's Clear design: the same clearing, with the version kept as
     an option if asked, and Undo for as long as the toast is up */
  const clearDesign = useCallback(
    async (keep: boolean) => {
      const cur = latestDoc.current;
      if (!cur) return null;
      const now = new Date().toISOString();
      const place = (d: DesignDocument) => {
        restarts.current.set(d.id, { at: d.meta.updatedAt, settled: settleSaves() });
        setReadingNow(null);
        setRestartCount((n) => n + 1);
        setSaveState("saving");
        setDoc(d);
      };
      const plan = keep ? clearKeeping(cur, newId("dsn"), now) : null;
      const rosterOn = async (ids: DesignVariantRef[], variants: DesignVariantRef[]) => {
        await Promise.all(
          ids.map(async (v) => {
            const sib = await getStore().load(v.id);
            if (sib) await getStore().save({ ...sib, variants });
          })
        );
      };
      const others = cur.variants.filter((v) => v.id !== cur.id);
      if (plan) {
        await getStore().save(plan.kept);
        await rosterOn(others, plan.roster);
      }
      place(plan ? plan.cleared : startedAgain(cur, now));
      refreshRecents();
      return {
        kept: plan ? keptLabelOf(cur) : null,
        undo: () => {
          place({ ...cur, meta: { ...cur.meta, updatedAt: new Date().toISOString() } });
          if (plan) {
            void getStore()
              .remove(plan.kept.id)
              .catch(() => {});
            void rosterOn(others, cur.variants);
          }
          refreshRecents();
        },
      };
    },
    [settleSaves, getStore, refreshRecents]
  );

  /* A design deleted goes for good: none of its saves still on the way may
     put it back, in the store or the crash buffer. Home's Delete and the
     menu's both come here. */
  const removeDesign = useCallback(
    async (id: string) => {
      deleted.current.add(id);
      await settleSaves();
      await getStore()
        .remove(id)
        .catch(() => {});
    },
    [getStore, settleSaves]
  );

  /* New design from plans, and Start again, open the same way: saved, on
     the canvas, then Tiff reads the plans while the floors are calibrated
     (the Rooms page shows what she read once a floor has its scale) */
  const openFromPlans = useCallback(
    async (d: DesignDocument) => {
      await throughSwap(async () => {
        await saveDoc(d);
        return d;
      }, openDesign);
      void readPlans(d.id);
    },
    [throughSwap, saveDoc, openDesign, readPlans]
  );

  return (
    <StudioFlowContext.Provider value={flow}>
    <div className="page in">
      <div
        className={`dstudio${doc ? " editing" : ""}${
          swapping ? " swapping" : ""
        }${exiting ? " exiting" : ""}`}
      >
        {doc ? (
          <Editor
            key={restartCount}
            doc={doc}
            brand={brand}
            step={step}
            saveState={saveState}
            reading={readingNow && doc && readingNow.id === doc.id ? readingNow : null}
            onReadPlans={() => void readPlans(doc.id)}
            onStep={setStep}
            onMutate={mutate}
            onReplace={replaceDoc}
            onHome={() => throughSwap(flushSave, () => backToHome())}
            onNew={() => throughSwap(flushSave, () => backToHome({ autoNew: true }))}
            onSaveNow={saveNow}
            onStartAgain={() => setAsking("again")}
            onDelete={() => setAsking("delete")}
            onAddVariant={addVariant}
            onSwitchVariant={switchVariant}
            onRenameVariant={renameVariant}
            planImages={planImagesInst}
            packLoader={packLoader}
            brandChoices={brandChoices}
            loadVariant={(id) => getStore().load(id)}
          />
        ) : arriving ? null : (
          <DesignHome
            recents={recents}
            autoNew={homeAutoNew}
            sm8Jobs={sm8Jobs}
            jobSearch={jobSearchFn}
            jobLists={jobListsFn}
            openFailed={openFailed}
            library={library}
            planImages={planImagesInst}
            forJob={jobAsk ?? undefined}
            onForJobDone={() => setJobAsk(null)}
            onBlank={(name, job) => {
              setJobAsk(null);
              return throughSwap(async () => {
                const d = newDesignFor(name, "blank", job);
                await getStore().save(d);
                return d;
              }, openDesign);
            }}
            onPlans={(name, job, floors, planImport) => {
              setJobAsk(null);
              return openFromPlans({ ...newDesignFor(name, "plan", job), floors, planImport });
            }}
            onFromPlans={(name, job, plans) => {
              setJobAsk(null);
              /* the floors and Tiff's reading come with the job's plan
                 (lib/jobs/plans.ts): nothing is read again */
              const made = designFromPlans(plans);
              const d: DesignDocument = { ...newDesignFor(name, "plan", job), floors: made.floors, planImport: made.planImport, ...(made.buildings ? { buildings: made.buildings } : {}) };
              /* and it opens with its scale and its rooms on: the loads are there to look at */
              const withReading = made.reading ? readyFromPlans({ ...d, reading: withChecks(made.reading, d) }) : d;
              return throughSwap(async () => {
                await saveDoc(withReading);
                return withReading;
              }, openDesign).then(() => {
                if (!made.reading) void readPlans(d.id);
              });
            }}
            jobPlans={jobPlans ?? null}
            loadJobPlans={loadJobPlans}
            addJobPlan={addJobPlan}
            jobPlanFixes={jobPlanFixes}
            onOpen={(id) =>
              throughSwap(
                () => getStore().load(id),
                (d) => {
                  if (d) openDesign(d);
                }
              )
            }
            onDelete={async (id) => {
              await removeDesign(id);
              refreshRecents();
            }}
            onImport={(d) =>
              throughSwap(async () => {
                /* a file is the design as it stands, whatever Start again did before */
                restarts.current.delete(d.id);
                await getStore().save(d);
                return d;
              }, openDesign)
            }
          />
        )}
      </div>
      {doc && (
        <>
          {flow === "next" && asking === "again" && (
            <ClearDesignDialog doc={doc} onClose={() => setAsking(null)} onClear={clearDesign} />
          )}
          <ConfirmDialog
            open={flow !== "next" && asking === "again"}
            heading="Start this design again?"
            cancel="Keep the design"
            confirm="Start again"
            onConfirm={() => {
              setAsking(null);
              startAgain();
            }}
            onClose={() => setAsking(null)}
          >
            Its systems, units, pipe runs and notes are cleared. {doc.jobLink ? "It keeps its plans, its rooms, its name and its job." : "It keeps its plans, its rooms and its name."}
          </ConfirmDialog>
          <ConfirmDialog
            open={asking === "delete"}
            heading={`Delete ${doc.meta.name}?`}
            confirm="Delete design"
            onConfirm={() => {
              setAsking(null);
              const id = doc.id;
              void throughSwap(() => removeDesign(id), () => backToHome());
            }}
            onClose={() => setAsking(null)}
          >
            The design, its floors and its systems go for good.
          </ConfirmDialog>
        </>
      )}
    </div>
    </StudioFlowContext.Provider>
  );
}

/* Tiff's reading of a design's plans, from the server (api/studio/read-plans).
   Out here so the component never holds a try: null when it couldn't be had. */
export type PlanReader = (designId: string) => Promise<PlanReading | null>;
const readPlansOnServer: PlanReader = async (designId) => {
  try {
    const res = await fetch("/api/studio/read-plans", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ designId }),
    });
    const body = (await res.json()) as { ok: boolean; reading?: PlanReading };
    return body.ok && body.reading ? body.reading : null;
  } catch {
    return null;
  }
};

/* A scale measured in a design made from a job's plan, kept on the plan
   (plan-set.ts measuredForJob). Nothing waits on it: the design has its
   scale either way. */
const savePlanScaleOnJob = (planId: string, page: number, mmPerPx: number) =>
  void import("@/app/actions/job-plans").then((a) => a.savePlanScaleFromDesign(planId, page, mmPerPx)).catch(() => {});

/* The job's plans (lib/jobs/plans.ts), for New design. Out here, not in
   the component: the React Compiler takes no import() inside one. */
const loadJobPlans = (jobUuid: string) => import("@/app/actions/job-plans").then((a) => a.readPlansOnJob(jobUuid));
/** New design's Settle N first, on the job's own plans: an answer's floors
    on the pages it names, a page's picture and its scale, and the pages big */
const JOB_PLAN_FIXES: JobPlanFixes = {
  answer: (job, plan, chosen) => import("@/app/actions/job-plans").then((a) => a.chooseFloorsOnPlan(job, plan, chosen, "these")),
  page: (job, plan, n) => import("@/app/actions/job-plans").then((a) => a.pageForScale(job, plan, n)),
  scale: (job, plan, n, from, to, mm) => import("@/app/actions/job-plans").then((a) => a.setScaleOnPlan(job, plan, n, from, to, mm)),
  pages: (job, plan) => import("@/app/actions/job-plans").then((a) => a.pagesToView(job, plan)),
};
/** The floors chosen in the Plans dialog, kept on the job's plan. */
/** a height box in metres, as mm; blank or nothing = not known */
const metresToMm = (v: string): number | null => (v === "" || !(Number(v) > 0) ? null : Math.round(Number(v) * 1000));

/** A subfloor's height typed in a design that came off the job's plan: kept
    on that plan too, and the bar says so (floor-spaces.ts). The patch to make. */
function typedSpaceHeight(doc: DesignDocument, kind: SpaceKind, mm: number | null): { heightMm: number | null; said?: string } {
  const at = spaceOf(doc, kind);
  const planId = doc.planImport?.jobPlanId;
  if (kind !== "under" || !at || at.space.from !== "plans" || !doc.jobLink || !planId || mm == null) return { heightMm: mm };
  void import("@/app/actions/job-plans").then((a) => a.keepSubfloorOnPlan(doc.jobLink!.remoteId, planId, mm, doc.meta.name)).catch(() => {});
  return { heightMm: mm, said: `kept on ${doc.jobLink.jobNumber ? `job ${doc.jobLink.jobNumber}'s` : "the job's"} plans` };
}

const chooseJobPlanFloors = (jobUuid: string, planId: string, floors: Record<number, string>) =>
  import("@/app/actions/job-plans").then((a) => a.chooseFloorsOnPlan(jobUuid, planId, floors));

/** A file onto the job's Documents and into its Plans, as New design's Add
    plans takes one: the ids of the plans made, to start their reads. */
async function addJobPlan(jobUuid: string, file: File): Promise<{ ok: true; planIds: string[] } | { ok: false; error: string }> {
  const [{ fileOnJob }, { addPlansToJob }] = await Promise.all([import("@/lib/documents/file-on-job"), import("@/app/actions/job-plans")]);
  const up = await fileOnJob(file, jobUuid);
  if (!up.ok) return up;
  const added = await addPlansToJob(jobUuid, [{ documentId: up.documentId }]);
  return added.ok ? { ok: true, planIds: added.planIds } : added;
}

/** UPDATE PLANS FROM THE MENU: the new set onto the job's Plans and its read
    started. A design whose plans are its own, from before it had a job, has
    them put on the job first (as Link job does), so the new set is read
    against them: the plan they became is `lead`. */
async function newSetOntoJob(
  jobUuid: string,
  designId: string,
  file: File,
  ownPlans: boolean
): Promise<{ ok: true; planIds: string[]; lead: string | null } | { ok: false; error: string }> {
  const { kickPlanReads } = await import("@/lib/jobs/plans-client");
  let lead: string | null = null;
  if (ownPlans) {
    const moved = await import("@/app/actions/job-plans")
      .then((a) => a.linkPlansToJob(jobUuid, designId))
      .catch(() => ({ ok: false as const, error: "The design's plans couldn't be put on the job. Try again." }));
    if (!moved.ok) return moved;
    if (moved.toRead.length) kickPlanReads(moved.toRead);
    lead = moved.lead;
  }
  const added = await addJobPlan(jobUuid, file).catch(() => ({ ok: false as const, error: "The plan couldn't be added to the job. Try again." }));
  if (!added.ok) return added;
  kickPlanReads(added.planIds);
  return { ok: true, planIds: added.planIds, lead };
}

/** Files added to a design on a job go into the job's Plans as well, each
    read once there (#1448): what went wrong, or null. */
async function plansOntoJob(jobUuid: string, files: File[]): Promise<string | null> {
  const { kickPlanReads } = await import("@/lib/jobs/plans-client");
  for (const file of files) {
    const added = await addJobPlan(jobUuid, file).catch(() => ({ ok: false as const, error: "The plan couldn't be added to the job. Try again." }));
    if (!added.ok) return added.error;
    kickPlanReads(added.planIds);
  }
  return null;
}

/** How many rooms she suggests across the design. */
const roomsRead = (r: PlanReading) =>
  Object.values(r.floors).flat().reduce((n, sheet) => n + suggestedRooms(sheet).length, 0);

/* A new design, named, and on its job when it came from one. */
function newDesignFor(name: string, mode: "plan" | "blank", job?: JobPrefill): DesignDocument {
  return createDesign({
    name,
    mode,
    jobNumber: job?.jobNumber,
    client: job?.client,
    site: job?.site,
    job: job ? { remoteId: job.remoteId, jobNumber: job.jobNumber || null } : undefined,
  });
}

/* ═════════════ Editor ═════════════ */

/** Back to the design's job: its tab if one holds it, else a new tab, so
    the design keeps this one (Isaac, 21 October 2026: "open job and new tab
    button… so that you can quickly go back to the job if there isn't a tab
    already open for it"). */
function OpenJob({ jobUuid, jobNumber, inInfo = false }: { jobUuid: string; jobNumber: string | null; inInfo?: boolean }) {
  const { tabs } = useSyncExternalStore(subscribeTabs, tabsSnapshot, tabsServerSnapshot);
  const href = jobPageHref(jobUuid);
  /* the tab that holds the job goes on holding it, on the section it was left on */
  const held = tabs.find((t) => !t.blank && t.href.split("?")[0] === href);
  return (
    <Link
      href={held?.href ?? href}
      className={inInfo ? "ds-jobinfo-open" : "ds-save ds-reading-open"}
      onClick={() => void openInTab(href, `${window.location.pathname}${window.location.search}`)}
    >
      {inInfo ? (
        <>
          <Icon name="arrowUR" size={14} />
          Open job in new tab
        </>
      ) : jobNumber ? (
        `Open job ${jobNumber}`
      ) : (
        "Open the job"
      )}
    </Link>
  );
}

/* THE JOB, AS AN IPAD HEADS IT (Isaac, 22 November 2026: "imagine top bar
   was ipad", then "actions can be menu. suburb not needed, tapping a down
   arrow next to name shows job info and say open job in new tab", "mock it
   accuratley now" and "Yes, build it" to
   https://claude.ai/artifact/LRDHmN2N8ntSRqryrSyMUd). Its number in the job's
   colour and the client, one quiet button with a down arrow; pressed, the
   job: where it is, its Status and Category as the phone's job head has
   them, and Open job in new tab, so the design keeps this one. The words
   arrive once the job is read; until then it is the number and the client
   the design was made with. The read is out here, not in the component: the
   React Compiler takes no import() inside one. */
const readJobCard = (jobUuid: string): Promise<StudioJobHit | null> =>
  import("@/app/actions/studio")
    .then((a) => a.readStudioJobs([jobUuid]))
    .then((r) => r[0] ?? null)
    .catch(() => null);

function JobTitle({ jobUuid, jobNumber, client }: { jobUuid: string; jobNumber: string | null; client: string }) {
  const [read, setRead] = useState<StudioJobHit | null>(null);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    void readJobCard(jobUuid).then((hit) => {
      if (live) setRead(hit);
    });
    return () => {
      live = false;
    };
  }, [jobUuid]);
  /* shut by a press anywhere else, or Escape */
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const number = ((read ? read.jobNumber : null) ?? jobNumber ?? "").trim();
  const name = ((read ? read.clientName : null) ?? client).trim() || "Job";
  /* the street in bold, then the rest, as the phone's job head splits it:
     "4 Example Street" then ", Sampleton, NSW 2000" */
  const [street = "", ...after] = read?.address ? flatAddress(read.address).split(", ") : [];
  const rest = after.join(", ");
  const kind = (read?.kind ?? "").trim();
  const status = (read?.status ?? "").trim();
  return (
    <div className="ds-jobtitle" ref={boxRef}>
      <button
        type="button"
        className={`ds-jobtitle-btn jp-plate--${read?.hue ?? "grey"}${open ? " on" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {number ? <span className="jp-num ds-jobtitle-num">{number}</span> : null}
        <Fade className="ds-jobtitle-name">{name}</Fade>
        <span className="ds-jobtitle-chev" aria-hidden="true">
          <Icon name="chevD" size={16} />
        </span>
      </button>
      {open && (
        <div className="ds-jobinfo" role="dialog" aria-label={number ? `Job ${number}` : "The job"}>
          {street ? (
            <p className="ds-jobinfo-site">
              <b>{street}</b>
              {rest ? `, ${rest}` : ""}
            </p>
          ) : null}
          {status || kind ? (
            <div className="ds-jobinfo-facts">
              {status ? (
                <div>
                  <span>Status</span>
                  <b>{status}</b>
                </div>
              ) : null}
              {kind ? (
                <div>
                  <span>Category</span>
                  <b>{kind}</b>
                </div>
              ) : null}
            </div>
          ) : null}
          <OpenJob jobUuid={jobUuid} jobNumber={jobNumber} inInfo />
        </div>
      )}
    </div>
  );
}

function Editor({
  doc,
  brand,
  step,
  saveState,
  reading,
  onReadPlans,
  onStep,
  onMutate,
  onReplace,
  onHome,
  onNew,
  onSaveNow,
  onStartAgain,
  onDelete,
  onAddVariant,
  onSwitchVariant,
  onRenameVariant,
  planImages,
  packLoader,
  brandChoices,
  loadVariant,
}: {
  doc: DesignDocument;
  /** the business's letterhead, in hand from the route — see `Studio` */
  brand: OrgBrand;
  step: number;
  saveState: "saved" | "saving" | "local";
  /** Tiff reading this design's plans, while she reads and once she has */
  reading?: { state: "reading" | "read" | "failed"; rooms: number } | null;
  /** asks Tiff to read the design's plans (the 3D view's whole house) */
  onReadPlans: () => void;
  onStep: (i: number) => void;
  onMutate: (fn: (d: DesignDocument) => DesignDocument) => void;
  onReplace: (d: DesignDocument) => void;
  /** menu Open — Home IS the open-a-design screen */
  onHome: () => void;
  /** menu New — Home with the wizard auto-opened */
  onNew: () => void;
  /** menu Save — explicit flush of the autosave pipeline */
  onSaveNow: () => void;
  /** menu Start again and Delete design — each asks first (see `Studio`) */
  onStartAgain: () => void;
  onDelete: () => void;
  onAddVariant: () => void;
  onSwitchVariant: (id: string) => void;
  onRenameVariant: (label: string) => void;
  planImages: PlanImages;
  packLoader?: PackLoader;
  /** the brands installed, for a system's Brand field (the route's library) */
  brandChoices?: readonly { id: string; name: string }[];
  /** sibling variant docs for multi-option export (store-scoped) */
  loadVariant: (id: string) => Promise<DesignDocument | null>;
}) {
  /* inches or mm, the one choice the plan, the joints and the schematic read */
  const pipeUnits = usePipeUnits();
  /* the shipping flow, or the reworked one under test (flow.tsx) */
  const flow = useStudioFlow();
  /* ── undo/redo: record the outgoing document before every mutation ── */
  const historyRef = useRef(new History<DesignDocument>(50));
  /* what a duct on a unit lands on is the pack's say (unit-plenum.ts) */
  const packRef = useRef<DataPack | null>(null);
  const docRef = useRef(doc);
  useEffect(() => {
    docRef.current = doc;
  }, [doc]);

  /* refs can't be read during render — mirror can-undo/redo into state */
  const [hist, setHist] = useState({ undo: false, redo: false });
  const syncHist = useCallback(() => {
    setHist({
      undo: historyRef.current.canUndo,
      redo: historyRef.current.canRedo,
    });
  }, []);

  const mutate = useCallback(
    (fn: (d: DesignDocument) => DesignDocument) => {
      historyRef.current.record(docRef.current);
      /* the next flow: a scale or a north set on one floor reaches the rest
         of its set, so no floor of one drawing set asks twice */
      /* and a floor of a job's plan just given its scale gets its rooms marked */
      onMutate(flow === "next" ? (d) => seatDuctsOnUnits(markOnScale(d, shareAcrossSet(d, fn(d))), (model) => packRef.current?.indoor_units.find((u) => u.model === model)) : fn);
      syncHist();
    },
    [onMutate, syncHist, flow]
  );

  const undo = useCallback(() => {
    const prev = historyRef.current.undo(docRef.current);
    if (prev) onReplace(prev);
    syncHist();
  }, [onReplace, syncHist]);

  const redo = useCallback(() => {
    const next = historyRef.current.redo(docRef.current);
    if (next) onReplace(next);
    syncHist();
  }, [onReplace, syncHist]);

  /* ── design-stage state (active floor is derived, never synced) ── */
  const [pickedFloorId, setPickedFloorId] = useState<string | null>(null);
  const activeFloorId =
    pickedFloorId && doc.floors.some((f) => f.id === pickedFloorId)
      ? pickedFloorId
      : (doc.floors[0]?.id ?? null);
  const [tool, setTool] = useState<CanvasTool>("select");
  /** the zone Split zone was pressed on, while its line is drawn */
  const [cuttingZone, setCuttingZone] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /* the subfloor or roof space picked on the plan (floor-spaces.ts): its bar shows, its corners drag */
  const [pickedSpace, setPickedSpace] = useState<SpaceKind | null>(null);
  /* claim mode (the zones flow): the system whose zones are being clicked.
     It means something only while the claim tool is up — Esc lets go of the
     tool through the canvas, and that ends the claim with it. */
  const [claimingId, setClaimingId] = useState<string | null>(null);
  /* reference-sheets viewer — browse the uploaded plan set without placing it */
  const [refOpen, setRefOpen] = useState(false);

  /* EDIT PLANS on a design on a job opens the job's own plans (Isaac, 14
     November 2026: "you won't have two sets of plans by accident"), each
     page with its floor, ticked where the design uses them; saving keeps the
     floors on the job's plans and brings the design into line
     (job-plan-floors.ts). A design with plans of its own, dropped in before
     it had a job, keeps the Plans page it had. */
  const jobUuid = doc.jobLink?.remoteId ?? null;
  const onJobPlans = !!jobUuid && (!!doc.planImport?.jobPlanId || !doc.floors.some((f) => f.plans.length > 0));
  const [plansOpen, setPlansOpen] = useState<{ before: JobPlanRead[]; now: JobPlanRead[]; ticked: string[] } | null>(null);
  /* UPDATE PLANS (update-plans.ts): the job's plans, read as the design
     opens and whenever its tab is come back to, so a newer set on the job
     is said; the row's Update plans opens what it changed */
  const [jobPlans, setJobPlans] = useState<JobPlanRead[] | null>(null);
  useEffect(() => {
    if (!jobUuid || !onJobPlans) return;
    let live = true;
    const look = () =>
      void loadJobPlans(jobUuid)
        .then((plans) => {
          if (live && plans) setJobPlans(plans);
        })
        .catch(() => {});
    look();
    const back = () => {
      if (document.visibilityState === "visible") look();
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", back);
    };
  }, [jobUuid, onJobPlans]);
  const newer = jobPlans ? newerPlan(doc, jobPlans) : null;
  const changedSheets = newer ? sheetsChanged(newer) : 0;
  const [updating, setUpdating] = useState<PlanUpdate | null>(null);
  const openUpdate = () => {
    if (jobPlans && newer) setUpdating(planUpdate(docRef.current, jobPlans, newer));
  };
  /* Menu's Update plans: a newer set already on the job opens at once;
     else the new set is chosen, put on the job's Plans and read there, and
     what it changed opens when it's read (NewPlansDialog) */
  const [newPlans, setNewPlans] = useState<NewPlansState | null>(null);
  const [newPlanIds, setNewPlanIds] = useState<string[]>([]);
  const [linkingJob, setLinkingJob] = useState(false);
  const updateFromMenu = () => {
    if (jobPlans && newer) return openUpdate();
    setNewPlanIds([]);
    setNewPlans({ state: "choose" });
  };
  const chooseNewPlans = (file: File) => {
    if (!jobUuid) return;
    const designId = docRef.current.id;
    setNewPlans({ state: "reading", name: file.name });
    void newSetOntoJob(jobUuid, designId, file, !onJobPlans).then((r) => {
      if (!r.ok) return setNewPlans({ state: "failed", error: r.error });
      const lead = r.lead;
      if (lead) mutate((d) => (d.planImport ? { ...d, planImport: { ...d.planImport, jobPlanId: lead } } : d));
      setNewPlanIds(r.planIds);
    });
  };
  /* while the new set is read, the job's plans are asked again, as Edit
     plans does; read, it opens what it changed */
  const readingNew = newPlans?.state === "reading" && newPlanIds.length > 0;
  useEffect(() => {
    if (!readingNew || !jobUuid) return;
    const timer = window.setInterval(() => {
      void loadJobPlans(jobUuid)
        .then((plans) => {
          if (!plans) return;
          const mine = plans.filter((p) => newPlanIds.includes(p.id));
          if (mine.some((p) => p.state === "reading")) return;
          setJobPlans(plans);
          setNewPlanIds([]);
          const found = newerPlan(docRef.current, plans);
          if (!found) {
            const said = mine.map((p) => p.said).find(Boolean);
            return setNewPlans({ state: "failed", error: said ? `${said}, so there is nothing to compare.` : "The new plans have no floor plan to compare." });
          }
          setNewPlans(null);
          setUpdating(planUpdate(docRef.current, plans, found));
        })
        .catch(() => {});
    }, PLAN_POLL_MS);
    return () => window.clearInterval(timer);
  }, [readingNew, jobUuid, newPlanIds]);
  const takeUpdate = (ticked: Set<string>) => {
    if (!jobPlans || !updating) return;
    const up = { plan: updating.plan, was: updating.was, again: updating.again };
    mutate((d) => {
      const next = updatePlans(d, jobPlans, up, ticked);
      return next.reading ? { ...next, reading: withChecks(next.reading, next) } : next;
    });
    setUpdating(null);
  };
  const editPlans = () => {
    if (!onJobPlans || !jobUuid) return onStep(0);
    void loadJobPlans(jobUuid)
      .then((plans) => {
        if (!plans) return onStep(0);
        const drawings = plans.filter((p) => p.kind !== "spec");
        setPlansOpen({ before: drawings, now: drawings, ticked: plansInDesign(docRef.current, drawings) });
      })
      .catch(() => onStep(0));
  };
  /* while one is read, asked again, as the job's Plans does */
  const plansReading = !!plansOpen?.now.some((p) => p.state === "reading");
  useEffect(() => {
    if (!plansReading || !jobUuid) return;
    const timer = window.setInterval(() => {
      void loadJobPlans(jobUuid)
        .then((plans) => {
          if (plans) setPlansOpen((o) => (o ? { ...o, now: plans.filter((p) => p.kind !== "spec") } : o));
        })
        .catch(() => {});
    }, PLAN_POLL_MS);
    return () => window.clearInterval(timer);
  }, [plansReading, jobUuid]);
  const addPlansHere = async (files: File[]): Promise<string | null> => {
    if (!jobUuid) return null;
    const wrong = await plansOntoJob(jobUuid, files);
    const plans = await loadJobPlans(jobUuid).catch(() => null);
    if (plans) setPlansOpen((o) => (o ? { ...o, now: plans.filter((p) => p.kind !== "spec") } : o));
    return wrong;
  };
  const savePlansHere = async (chosen: ChosenFloors, ticked: string[]): Promise<string | null> => {
    if (!jobUuid || !plansOpen) return null;
    for (const [planId, floors] of Object.entries(chosen)) {
      const why = await chooseJobPlanFloors(jobUuid, planId, floors).catch(() => "The floors couldn't be saved. Try again.");
      if (why) return why;
    }
    const after = await loadJobPlans(jobUuid).catch(() => null);
    if (!after) return "The plans couldn't be read again. Try again.";
    const before = plansOpen.before;
    setJobPlans(after);
    /* a set left unticked here isn't offered again by Update plans */
    const passed = after.filter((p) => p.kind !== "spec" && !ticked.includes(p.id)).map((p) => p.id);
    mutate((d) => {
      const { doc: swapped, made } = withJobPlans(d, before, after.filter((p) => p.kind !== "spec"), ticked);
      const next = swapped.planImport ? { ...swapped, planImport: { ...swapped.planImport, passed } } : swapped;
      const checked = next.reading ? { ...next, reading: withChecks(next.reading, next) } : next;
      /* a floor a plan newly brings opens as the design did: scaled, its rooms marked */
      return made.reduce((x, id) => readyFloor(x, id), checked);
    });
    return null;
  };
  const hasReference = Boolean(doc.planImport?.sources?.length);
  /* canvas view state (transient, not persisted): layer visibility, plan
     grayscale, and the legend panel toggle */
  const [layers, setLayers] = useState<LayerFlags>(ALL_LAYERS_ON);
  const [grayscale, setGrayscale] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  /* the Design step's Plan / 3D switch (Isaac, 20 October 2026: "a button on
     design"), and what the 3D view shows */
  const [view3d, setView3d] = useState(false);
  const [look3d, setLook3d] = useState<Look3D>({ floor: ALL_FLOORS, apart: false, labels: true, layer: "roof", plans: true });
  /* asking Tiff while designing (Isaac, 20 October 2026: "can I fit a
     ducted unit in the roof void?"): she is told which design is open, so
     she reads that one (the registry's studio_design) */
  /* and which job it's for, so a note said over it lands on that job
     rather than asking which (bug 67, 21 November 2026) */
  useNoteScopeScreen({
    target: doc.jobLink ? { kind: "job", id: doc.jobLink.remoteId } : undefined,
    targetLabel: doc.jobLink?.jobNumber ? `job ${doc.jobLink.jobNumber}` : undefined,
    screenDetail: `the design "${doc.meta.name}" (id ${doc.id})`,
  });
  /* and she revises its 3D from the chat (Isaac, 20 October 2026, in place
     of the box under the picture): her revise_design_3d hands the corrected
     roof here, and it goes on through the history, so Undo takes it back */
  useEffect(() => {
    const take = (e: Event) => {
      const got = (e as CustomEvent<TiffApply>).detail;
      if (!got || got.designId !== docRef.current.id) return;
      if (got.target === "design-roof") {
        const roof = got.roof as RoofReading;
        mutate((d) => (d.reading ? { ...d, reading: { ...d.reading, roof } } : d));
      } else if (got.target === "design-subfloor") {
        /* the subfloor asked for in her chat (design_subfloor), made on
           the design as it stands, through the history */
        const ask = got.subfloor as SubfloorAsk;
        mutate((d) => {
          const made = askedSubfloor(d, ask);
          return made.ok ? made.doc : d;
        });
      }
    };
    window.addEventListener(TIFF_APPLY, take);
    return () => window.removeEventListener(TIFF_APPLY, take);
  }, [mutate]);

  /* ── fullscreen: the Workboard's display-mode pattern, ported ──
     The DOCUMENT goes fullscreen (never the studio element) because every
     studio overlay — unit browser, room modal, reference viewer, lightbox,
     guided prompts — portals to <body>; fullscreening anything deeper would
     hide them all. The shell is hidden by an attribute on <html>, not by
     unmounting it, so the canvas and every draft on it stay put. */
  const [fullscreen, setFullscreen] = useState(false);

  // Leaving browser fullscreen (Esc) leaves the mode — you must land back in
  // the app, not on a chromeless page in a window.
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setFullscreen(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  /* The editor says it is open, for the styles that dress the frame round
     the canvas. Unmount lifts it, so leaving the editor restores the frame
     on its own. (The sidebar's canvas-only collapse went with v2's rule 27:
     the sidebar doesn't fold.) */
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-ds-canvas", "on");
    return () => root.removeAttribute("data-ds-canvas");
  }, []);

  /* Cleanup runs on leaving the editor too (menu → New/Open unmounts it), so
     going Home can't strand you fullscreen with no chrome. */
  useEffect(() => {
    if (!fullscreen) return;
    const root = document.documentElement;
    root.setAttribute("data-ds-display", "on");
    return () => {
      root.removeAttribute("data-ds-display");
      if (document.fullscreenElement)
        void document.exitFullscreen?.()?.catch(() => {});
    };
  }, [fullscreen]);

  const toFullscreen = useCallback(() => {
    setFullscreen(true);
    /* A REJECTED request backs the mode out — being chromeless in a window is
       not what was asked for. A MISSING API doesn't: hiding the shell still
       buys the room, and the button is right there either way. */
    void document.documentElement
      .requestFullscreen?.()
      ?.catch(() => setFullscreen(false));
  }, []);

  /* simulation mode (Stage 12a, dev-flagged): the runtime is transient like
     the view state above — sim NEVER mutates the document. Held in STATE (not
     a ref) because present mode renders from it at the Editor level. */
  const [simRt, setSimRt] = useState<SimRuntime | null>(null);
  const simOn = simRt !== null;

  /* Whether the sim is offered at all — an env flag, or the localStorage
     opt-in. Read through useSyncExternalStore rather than set from an effect:
     localStorage does not exist on the server, so the value has to be `false`
     for the markup that gets hydrated and only then become true. That is
     exactly what the server-snapshot argument is for, and it avoids a mount
     render that says "off" followed by a second one that says "on". */
  const simFlag = useSyncExternalStore(subscribeNever, readSimFlag, () => false);

  /* guided calibration: opening an uncalibrated plan floor pops a "Calibrate
     the plan" step modal (DUCTR showCalibratePrompt) — once per floor, tracked
     so dismiss/skip doesn't re-nag. A confirmed scale then chains into the
     "Set north" step modal. */
  const [calibPrompt, setCalibPrompt] = useState(false);
  /* the next flow: Scale and north in the right column, opened by the pill
     and on its own while any floor of the set still needs either */
  const [setupOpen, setSetupOpen] = useState(false);
  /* THE JOB'S SCOPE, a column on the left of the plan (Isaac, 9 November
     2026: "a button in the design studio that you can refer back to while
     doing the design"; scope-column.tsx) */
  const [scopeOpen, setScopeOpen] = useState(false);
  /* the next flow: which screen of the right column is up */
  const [systemOpen, setSystemOpen] = useState(false);
  const [airOpen, setAirOpen] = useState(false);
  const [airShow, setAirShow] = useState<AirShow>("air");
  /* the Air screen's Add a grille: a count the canvas's bar arms on */
  const [airArm, setAirArm] = useState(0);
  const [northPrompt, setNorthPrompt] = useState(false);
  /* the Rooms page: the floor whose rooms Tiff read, open over the canvas */
  const [roomsFor, setRoomsFor] = useState<string | null>(null);
  /* the next flow: the Rooms column is open, and the rooms picked with
     Shift to join */
  const [roomsOpen, setRoomsOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  /* Zones' Combine: a tick on each zone, here or on the plan */
  const [combining, setCombining] = useState(false);
  /* a system's zones' Combine: the system and its ticks, null while off.
     Kept apart from Zones' picks, which open Zones (Isaac, 30 November
     2026: "both as long as they dont clash") */
  const [sysTicks, setSysTicks] = useState<{ systemId: string; ids: string[] } | null>(null);
  /* every room Tiff found on the plan, or the living spaces only */
  const [showAllFound, setShowAllFound] = useState(false);
  /* THE JOB'S BUILDINGS (buildings.ts): the Buildings screen ("list") or a
     building's, by its id; and the building whose floor zones are being
     ticked to move onto */
  const [bldgScreen, setBldgScreen] = useState<string | null>(null);
  const [movingInto, setMovingInto] = useState<string | null>(null);
  const promptedFloors = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (step !== 1 || !activeFloorId || flow === "next") return;
    const f = doc.floors.find((x) => x.id === activeFloorId);
    if (f && f.scaleMmPerUnit == null && !promptedFloors.current.has(activeFloorId)) {
      promptedFloors.current.add(activeFloorId);
      setCalibPrompt(true);
    }
  }, [step, activeFloorId, doc.floors, flow]);

  const activeFloor = doc.floors.find((f) => f.id === activeFloorId) ?? null;
  /* the next flow: Tiff's rooms on this floor not on the plan yet; the room
     picked on the plan; the Rooms column, open by hand, while rooms are
     picked to join, or on a floor with none yet and some found */
  const found = useMemo(
    () => (flow === "next" && activeFloorId ? foundOn(doc, activeFloorId) : undefined),
    [flow, doc, activeFloorId],
  );
  /* a room picked on the plan while a system is open stays in the system,
     its row lit: the click after dropping a unit that misses it lands on
     the room, and used to swap the system for the room (Isaac, 17 November
     2026, the options mock's item 2). Its row, or a double click, opens it. */
  const [heldRoomId, setHeldRoomId] = useState<string | null>(null);
  const pickedRoom =
    flow === "next" && !(systemOpen && heldRoomId === selectedId)
      ? (doc.objects.find((o) => o.id === selectedId && o.type === "room") ?? null)
      : null;
  const openRoom = (id: string | null) => {
    setHeldRoomId(null);
    setSelectedId(id);
  };
  /* parts of a floor standing apart from the rest of it, to be a building (buildings.ts) */
  const apart = useMemo(() => (flow === "next" ? apartOn(doc) : []), [flow, doc]);
  /* Move zones here: onto the floor of the building you're on, else its first */
  const into = movingInto ? buildingsOf(doc).find((b) => b.id === movingInto) : undefined;
  const moveFloorId = into ? (into.floors.find((f) => f.id === activeFloorId) ?? into.floors[0])?.id ?? null : null;
  const moveHere = (ids: string[]) => {
    if (!moveFloorId) return;
    const to = moveFloorId;
    mutate((d) => moveZones(d, ids, to) ?? d);
    setMovingInto(null);
    setPickedFloorId(to);
  };
  const showRooms =
    roomsOpen ||
    picked.length > 0 ||
    (!!found?.length && !doc.objects.some((o) => o.type === "room" && o.floorId === activeFloorId));

  /* ── systems (Stage 4): product packs, active system, armed placement ──
     THE BRANDS THE DESIGN NAMES (Isaac, 20 November 2026: "by default always
     selects Mitsubishi Electric. That shouldn't be on there"). A system is
     built in the brand the person chose for it; the Studio loads the pack of
     each brand its systems name, of one chosen in the builder before its
     first unit, and of the quote's, and the plan reads them as one
     (packs/merge.ts). A design with no brand yet has no pack. */
  const [loadedPacks, setLoadedPacks] = useState<Record<string, { pack: DataPack; version: string }>>({});
  const askedBrands = useRef(new Set<string>());
  const [wantedBrands, setWantedBrands] = useState<string[]>([]);
  const wantBrand = useCallback((b: string) => setWantedBrands((w) => (w.includes(b) ? w : [...w, b])), []);
  /* From the quote (from-quote.ts): the units the job's quote names, read
     once a design has its job; not where the pack is a test's */
  const quoteJob = doc.jobLink?.remoteId ?? null;
  const [quotedRead, setQuotedRead] = useState<{ job: string; lines: QuotedLine[]; accepted: number[]; names: Record<number, string>; brands: string[] } | null>(null);
  const namedBrands = designBrands(doc).join("\n");
  const quotedBrands = quotedRead && quotedRead.job === quoteJob ? quotedRead.brands.join("\n") : "";
  const brandsInPlay = useMemo(() => {
    const out: string[] = [];
    for (const b of [...namedBrands.split("\n"), ...wantedBrands, ...quotedBrands.split("\n")]) if (b && !out.includes(b)) out.push(b);
    return out;
  }, [namedBrands, wantedBrands, quotedBrands]);
  useEffect(() => {
    const load = packLoader ?? ((b: string) => packActions().then((a) => a.loadStudioPack(b)));
    for (const b of brandsInPlay) {
      if (askedBrands.current.has(b)) continue;
      askedBrands.current.add(b);
      load(b)
        .then((r) => {
          if (r) setLoadedPacks((cur) => ({ ...cur, [b]: r }));
        })
        .catch(() => {
          /* offline — proposals unavailable, drawing still works; asked again next time */
          askedBrands.current.delete(b);
        });
    }
  }, [brandsInPlay, packLoader]);
  const pack = useMemo(
    () => joinPacks(brandsInPlay.flatMap((b) => (loadedPacks[b] ? [loadedPacks[b].pack] : []))),
    [brandsInPlay, loadedPacks]
  );
  /** one brand's own pack: what a system of it is offered */
  const packFor = useCallback((b: string): DataPack | null => loadedPacks[b]?.pack ?? null, [loadedPacks]);
  const packVersion = pack?.meta.version ?? "2026.1";
  useEffect(() => {
    packRef.current = pack;
  }, [pack]);
  /* the next flow: each unit sits where its own kind sits, off the pack */
  const scene3d = useMemo(
    () =>
      view3d
        ? sceneOf(doc, flow === "next" && pack ? (model) => pack.indoor_units.find((u) => u.model === model) ?? null : undefined)
        : null,
    [view3d, doc, flow, pack]
  );
  const [activeSystemId, setActiveSystemId] = useState<string | null>(null);
  const [placing, setPlacing] = useState<PlacingUnit | null>(null);
  /* the system builder (spec: Studio System Builder) — open, and on which unit
     when Swap opened it. Every door to a system's units opens this. */
  const [builderOpen, setBuilderOpen] = useState<{
    focus: { systemId: string; allocationId: string } | null;
    /** the zones flow: the system being built */
    systemId?: string | null;
    /** a draft to start from (a zone moved onto a system that cannot take its units) */
    start?: DesignDocument;
    /** open on this zone: Add puts the next unit in it */
    zoneId?: string;
  } | null>(null);
  /* room being configured in the heat-load modal (Slice 2) */
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  /* room whose external walls the canvas should re-mark (from the modal) */
  const [remarkRoomId, setRemarkRoomId] = useState<string | null>(null);
  /* room whose SHAPE the canvas should unpin for editing (from the modal) */
  const [reshapeRoomId, setReshapeRoomId] = useState<string | null>(null);
  /* the effective active system: the picked one, else the first system. The
     pipe and riser tools draw for it. */
  const effectiveSystemId =
    activeSystemId && doc.systems.some((s) => s.id === activeSystemId)
      ? activeSystemId
      : (doc.systems[0]?.id ?? null);
  /* new each time another system opens, so the last one's ticks end
     (SystemZones lets them go as it closes) */
  const onSysCombine = useCallback(
    (ids: string[] | null) => setSysTicks(ids && effectiveSystemId ? { systemId: effectiveSystemId, ids } : null),
    [effectiveSystemId]
  );
  const tickOnSystem = useCallback(
    (id: string) =>
      setSysTicks((t) => (t ? { ...t, ids: t.ids.includes(id) ? t.ids.filter((x) => x !== id) : [...t.ids, id] } : t)),
    []
  );



  useEffect(() => {
    if (!quoteJob || packLoader) return;
    let on = true;
    studioActions()
      .then((a) => a.readQuotedUnits(quoteJob))
      .then((r) => {
        if (on) setQuotedRead({ job: quoteJob, ...r });
      })
      .catch(() => {
        /* no quote to offer: the panel is as it was */
      });
    return () => {
      on = false;
    };
  }, [quoteJob, packLoader]);
  /* ON THE QUOTE (the units mock, board 4): what the job's quote did with
     each of this design's systems, read as it opens, when its tab is come
     back to, and when the quote changed with it */
  const [quoteOn, setQuoteOn] = useState<{ job: string; design: string; on: QuoteOnDesign } | null>(null);
  const [quoteRev, setQuoteRev] = useState(0);
  useEffect(() => {
    if (!quoteJob || packLoader) return;
    let on = true;
    const look = () =>
      void studioActions()
        .then((a) => a.readQuoteOnDesign(quoteJob, doc.id))
        .then((r) => {
          if (on) setQuoteOn(r ? { job: quoteJob, design: doc.id, on: r } : null);
        })
        .catch(() => {});
    look();
    const back = () => {
      if (document.visibilityState === "visible") look();
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      on = false;
      document.removeEventListener("visibilitychange", back);
    };
  }, [quoteJob, packLoader, doc.id, quoteRev]);
  const quoteOnSystem = (systemId: string) => {
    if (!quoteOn || quoteOn.job !== quoteJob || quoteOn.design !== doc.id || !quoteJob) return null;
    const sys = quoteOn.on.systems[systemId];
    if (!sys) return null;
    return { option: quoteOn.on.option, value: sys.cents == null ? null : cents2(sys.cents), customer: quoteOn.on.customer, href: jobPageHref(quoteJob, "price") };
  };
  const quoted = useMemo(() => {
    if (!pack || !quotedRead || quotedRead.job !== quoteJob) return [];
    const all = quotedOptions(doc, pack, quotedRead.lines, quotedRead.accepted, quotedRead.names);
    /* the accepted ones where one is marked, else every option; one already
       in the design (a system of its name on its outdoor) is said no more */
    const shown = all.some((o) => o.accepted) ? all.filter((o) => o.accepted) : all;
    return shown.filter((o) => canAddQuoted(o) && !quotedInDesign(doc, o));
  }, [doc, pack, quotedRead, quoteJob]);

  /* arm (or null-disarm) unit placement — armed by dragging a unit card */
  const armPlace = useCallback((p: PlacingUnit | null) => {
    setPlacing(p);
    setTool(p ? "place" : "select");
  }, []);

  /* claim mode: Add zones on a system's card puts the plan here; a click on
     a zone gives it to the system or takes it back, one undo step each */
  const startClaim = useCallback((systemId: string) => {
    setClaimingId(systemId);
    setActiveSystemId(systemId);
    setPlacing(null);
    setTool("claim");
  }, []);
  const claiming = tool === "claim" ? claimingId : null;
  const onClaimToggle = useCallback(
    (roomId: string) => {
      /* the system's Combine is on: a zone clicked is ticked, not switched */
      if (sysTicks) return tickOnSystem(roomId);
      if (!claiming) return;
      mutate((d) => toggleZone(d, claiming, roomId));
    },
    [claiming, mutate, sysTicks, tickOnSystem]
  );

  /* the systems panel's doors (the zones flow) */
  /* a new system is a card waiting for its zones: its Add zones starts the
     picking, and the plan's corner says so (Isaac, 2026-09-23 — it had
     started on its own, and the card said Done over nothing). A claim still
     running for another system ends, so it never runs on out of sight. */
  const onAddSystem = useCallback((livedOnFloor?: string) => {
    /* built as the last one was: its brand, its kind, its head type */
    const like = startLikeLast(
      docRef.current,
      (brand, model) => packFor(brand)?.indoor_units.find((u) => u.model === model)?.form_factor ?? null
    );
    const made = newSystem(docRef.current, packVersion, like, typeof livedOnFloor === "string" ? livedOnFloor : undefined);
    mutate(() => made.doc);
    setTool((t) => (t === "claim" ? "select" : t));
    setActiveSystemId(made.systemId);
    return made.systemId;
  }, [mutate, packVersion, packFor]);
  const onBuildSystem = useCallback((systemId: string) => {
    setActiveSystemId(systemId);
    /* the builder ends zone picking: left on, the next click on the plan
       (placing a unit, say) quietly gave that zone to the system (walk of
       29 October 2026: the Hall joined System 1) */
    setTool((t) => (t === "claim" ? "select" : t));
    setSysTicks(null);
    setBuilderOpen({ focus: null, systemId });
  }, []);
  /* the install questions, one system at a time, from its card */
  const [installOpen, setInstallOpen] = useState<string | null>(null);
  const onInstallSystem = useCallback((systemId: string) => {
    setActiveSystemId(systemId);
    setInstallOpen(systemId);
  }, []);
  /* a zone dragged onto another card moves with its units; when they cannot
     be installed there, the builder opens on the move as a draft, Done off
     until it can, Discard changes the move undone */
  const onMoveZone = useCallback(
    (zoneId: string, from: string, to: string) => {
      /* no brand chosen yet: the claim moves, as a claim is all there is */
      if (!pack) {
        mutate((d) => {
          const off = unclaimWithoutPack(d, from, zoneId);
          return off ? claimZone(off, to, zoneId) : d;
        });
        return;
      }
      const next = moveZone(docRef.current, pack, zoneId, from, to);
      const target = next.systems.find((s) => s.id === to);
      if (target && doneBlockers(systemFindings(next, pack, target)).length) {
        setActiveSystemId(to);
        setTool((t) => (t === "claim" ? "select" : t));
        setBuilderOpen({ focus: null, systemId: to, start: next });
        return;
      }
      mutate(() => next);
    },
    [pack, mutate]
  );
  const onClaimZone = useCallback(
    (zoneId: string, to: string) => mutate((d) => claimZone(d, to, zoneId)),
    [mutate]
  );
  /** a zone on another system switched on here, waiting on its question */
  const [moving, setMoving] = useState<{ zoneId: string; from: string; to: string } | null>(null);
  const onRemoveZone = useCallback(
    (zoneId: string, from: string) => {
      /* no brand chosen yet: the claim goes, as a claim is all there is */
      mutate((d) => (pack ? removeZone(d, pack, from, zoneId) : (unclaimWithoutPack(d, from, zoneId) ?? d)));
    },
    [pack, mutate]
  );

  /* a unit landed: disarm. Each card is dragged/placed on its own (Slice 3);
     no more auto-chaining IDU→ODU→pipe. */
  const onPlaced = useCallback(() => {
    setPlacing(null);
    setTool("select");
  }, []);

  /* ── air tools (Stage 7 Step 2): the Component tool, its palette and the
     armed component. C re-arms the last-used component; the dock button (and
     a first-ever C) opens the grid. ── */
  const [airComp, setAirComp] = useState<ArmedComponent | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const lastComp = useRef<AirComponentKind | null>(null);
  /* the next flow: while the air side is armed, or a grille is picked on the
     plan, the column is the Air screen. The canvas owns what goes down, so it
     draws the screen into this slot. */
  const [airSlot, setAirSlot] = useState<HTMLDivElement | null>(null);
  const airSide =
    flow === "next" &&
    (tool === "duct" ||
      tool === "airflow" ||
      /* with nothing armed yet too: Air opens on its kinds (bug 158) */
      tool === "component" ||
      (tool === "select" && doc.objects.some((o) => o.id === selectedId && isGrille(o))));

  /* spec-§2 gate: the air tools need ≥1 served room AND an air-capable
     chosen/placed AHU — capability keys off UNIT data, not system type
     (spec §11.1), via the pack row of the placed IDU or settings.pairIdu. */
  const airGate = useMemo((): { ok: boolean; reason: string; row: IndoorUnit | null } => {
    if (!effectiveSystemId)
      return { ok: false, reason: "pick a system first", row: null };
    if (roomsServedBy(doc, effectiveSystemId).length === 0)
      return { ok: false, reason: "add a zone first", row: null };
    const sys = doc.systems.find((s) => s.id === effectiveSystemId);
    const placedIdu = doc.objects.find(
      (o) =>
        o.systemId === effectiveSystemId && o.type === "unit" && o.props.role === "idu"
    );
    const model = String(placedIdu?.props.model ?? sys?.settings.pairIdu ?? "");
    const row = (model && pack?.indoor_units.find((u) => u.model === model)) || null;
    /* Say what to DO, not what's missing. "air-capable air handler" is the
       code's word for it and told you nothing — in particular it read as a
       different SYSTEM type, when the gate is really about the UNIT: a split
       pair with a ducted indoor is fine, a wall unit never is. */
    if (!row || !isAirCapable(row))
      return {
        ok: false,
        reason: "needs a ducted indoor unit; wall and cassette units carry no ductwork",
        row: null,
      };
    return { ok: true, reason: "", row };
  }, [doc, pack, effectiveSystemId]);

  const armComponent = useCallback((kind: AirComponentKind) => {
    lastComp.current = kind;
    setAirComp({ kind, stream: "supply" });
    setPaletteOpen(false);
    setTool("component");
  }, []);

  /* switching to any other tool disarms the component (and folds the palette)
     — and lets go of a riding unit, so `placing` can never sit stale behind
     another tool (the Units button reads it as "armed") */
  const changeTool = useCallback((t: CanvasTool) => {
    if (t !== "component") {
      setAirComp(null);
      setPaletteOpen(false);
    }
    if (t !== "place") setPlacing(null);
    setTool(t);
  }, []);

  const onComponentPlaced = useCallback(() => {
    setAirComp(null);
    setTool("select");
  }, []);

  /* enter/exit simulation — entering disarms every tool (incl. the armed air
     component) and clears the selection; the canvas locks to pan/zoom while
     simming */
  /* ── the Next chip: the zones flow's first unmet step, named. Clicking
     takes it — the chip is a control, not a caption. ── */
  const next = useMemo((): NextMove | null => nextMoveZones(doc, pack), [doc, pack]);

  const onNext = useCallback(() => {
    if (!next) return;
    switch (next.key) {
      case "draw-room":
        changeTool("room-rect");
        break;
      case "add-system":
        onAddSystem();
        break;
      case "add-zones":
        startClaim(next.systemId);
        break;
      case "build-system":
        onBuildSystem(next.systemId);
        break;
      case "install":
        onInstallSystem(next.systemId);
        break;
    }
  }, [next, changeTool, onAddSystem, startClaim, onBuildSystem, onInstallSystem]);

  /* ── U: open the active system in the builder. Pressing it while a unit
     rides the cursor cancels the arm instead. ── */
  const onUnits = useCallback(() => {
    /* a unit riding the cursor is let go first — the press cannot mean two
       things at once, and opening a modal over an armed cursor would strand
       the arm behind it */
    if (placing) {
      armPlace(null);
      return;
    }
    setTool((t) => (t === "claim" ? "select" : t));
    setBuilderOpen({ focus: null, systemId: activeSystemId });
  }, [placing, armPlace, activeSystemId]);

  /* the armed pairing's capacity, for the canvas's room tint: pair-flow
     systems rate the pair; per-room modules rate the armed unit itself */
  const placingKw = useMemo(() => {
    if (!placing || placing.role !== "idu" || !pack || !effectiveSystemId) return null;
    const sys = doc.systems.find((s) => s.id === effectiveSystemId);
    if (!sys) return null;
    if (moduleFor(sys.type).unitFlow === "per-room") {
      const idu = pack.indoor_units.find((u) => u.model === placing.model);
      return idu ? sizingCapacityKw(idu, doc.settings.sizingBasis) : null;
    }
    return systemPairKw(doc, pack, effectiveSystemId, doc.settings.sizingBasis);
  }, [placing, pack, doc, effectiveSystemId]);

  /* rooms whose PLACED unit missed their load — the verdict that persists on
     the room label after the drop. A state, never a block. */
  const roomFits = useMemo(() => {
    const m: Record<string, "oversized" | "undersized"> = {};
    if (!pack) return m;
    for (const o of doc.objects) {
      if (o.type !== "room" || o.geometry.kind !== "polygon") continue;
      const cov = roomCoverage(doc, pack, o as RoomObj, doc.settings.sizingBasis);
      if (cov.loadKw == null || cov.coveredKw <= 0) continue;
      if (cov.oversized) m[o.id] = "oversized";
      else if (cov.status === "under") m[o.id] = "undersized";
    }
    return m;
  }, [doc, pack]);

  const toggleSim = useCallback(() => {
    if (simOn) {
      setSimRt(null);
      return;
    }
    if (!activeFloorId) return;
    setSimRt(new SimRuntime(doc, pack, activeFloorId, 5));
    setPlacing(null);
    setAirComp(null);
    setPaletteOpen(false);
    setTool("select");
    setSelectedId(null);
  }, [simOn, doc, pack, activeFloorId]);

  /* any doc/floor change while simulating re-derives the model in place —
     temps and controller settings carry across by id */
  useEffect(() => {
    if (simRt && activeFloorId) simRt.rebuild(doc, pack, activeFloorId);
  }, [simRt, doc, pack, activeFloorId]);

  /* Simulate-from-Summary readiness: derive the active floor's model the same
     way toggleSim will, so the card can say WHY it's disabled instead of
     just greying out */
  const simReady = useMemo<SimReady>(() => {
    if (!activeFloor)
      return {
        ok: false,
        reason: "Add a floor first — there is nothing to simulate yet.",
        floorName: "",
      };
    const floorName = floorDisplayName(activeFloor);
    const m = buildSimModel(doc, pack, activeFloor.id);
    if (m.handlers.length > 0) return { ok: true, reason: "", floorName };
    const first = m.notReady[0];
    return {
      ok: false,
      reason: first
        ? `${first.systemName}: ${first.reason}`
        : "Draw a zone and place a system's units on the Design step first.",
      floorName,
    };
  }, [doc, pack, activeFloor]);

  /* Has the simulation been ticked as fit to show a customer? Derived from the
     document, so the Summary chrome, the checks list and the customer's live
     link all read one verdict. See sim-approval.ts for why the tick pins to
     the design and why the option is all-or-nothing. */
  const simApproval = useMemo(
    () => simApprovalState(doc, pack),
    [doc, pack]
  );

  /* the switch in the simulation view. Reads through the same helper the
     verdict does, and writes through `mutate` so the tick autosaves and
     undoes like any other change to the document. */
  const activeFloorApproved = activeFloorId
    ? isFloorApproved(doc, activeFloorId)
    : false;
  const approveActiveFloor = useCallback(
    (on: boolean) => {
      const id = activeFloorId;
      if (!id) return;
      mutate((d) => setFloorApproval(d, id, on));
    },
    [activeFloorId, mutate]
  );

  /* a floor over the top one of the building you're on: the house's, or
     another building's (buildings.ts) */
  const addFloor = useCallback(() => {
    const on = docRef.current.floors.find((f) => f.id === activeFloorId)?.buildingId ?? null;
    mutate((d) => addFloorTo(d, on && d.buildings?.some((b) => b.id === on) ? on : null).doc);
  }, [mutate, activeFloorId]);

  /* A BUILDING ADDED BY HAND: its ground floor blank, its screen open to name it */
  const addBuildingNow = useCallback(() => {
    const d = docRef.current;
    const made = addBuilding(d, `Building ${(d.buildings?.length ?? 0) + 2}`);
    mutate(() => made.doc);
    setPickedFloorId(made.floorId);
    setSelectedId(null);
    setMovingInto(null);
    setBldgScreen(made.id);
  }, [mutate]);

  /* delete a floor: drop it, its rooms/units/pipework, its plan images from
     storage, and any import-session refs that pointed at those images (so a
     later Plans return sends those pages back to the tray, not a dead ref). */
  const deleteFloor = useCallback(
    (id: string) => {
      // a split plan shares one image across floors: only refs no other floor
      // still shows are really going away
      const goneRefs = orphanedRefs(doc.floors, id);
      const removedRefs = new Set(goneRefs);
      const keep = (o: DesignObject) => o.floorId !== id;
      mutate((doc0) => {
        // the floor's zones leave every system that claims them first
        const d = releaseZones(doc0, pack, removedRoomIds(doc0.objects, keep));
        /* a building whose last floor this was goes with it (buildings.ts) */
        return tidyBuildings({
          ...d,
          floors: d.floors.filter((f) => f.id !== id),
          // cross-floor runs (risers) lose attaches to what went with the floor
          objects: pruneObjects(d.objects, keep),
          planImport: d.planImport
            ? {
                ...d.planImport,
                placed: Object.fromEntries(
                  Object.entries(d.planImport.placed).filter(([, ref]) => !removedRefs.has(ref))
                ),
              }
            : d.planImport,
        });
      });
      for (const ref of goneRefs) void planImages.remove(ref).catch(() => {});
    },
    [doc.floors, mutate, pack, planImages]
  );

  /* ── keyboard: ⌘Z/⇧⌘Z + tool hotkeys on the design step ── */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)
        return;
      if (aDialogHasTheKeys()) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        // the system editor keeps its own history (system-builder.tsx)
        if (builderOpen) return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (step !== 1 || e.metaKey || e.ctrlKey || e.altKey) return;
      // Esc lets go of a unit riding the cursor (the canvas clears its own
      // drafts from its listener — both fire)
      if (e.key === "Escape") {
        if (placing) armPlace(null);
        return;
      }
      // U = open the active system in the builder. Inert while it is
      // already up (typing there must not re-open it).
      if (e.key.toLowerCase() === "u") {
        if (!builderOpen) onUnits();
        return;
      }
      // C = Component (spec §3a — calibrate stays a top-toolbar pill): re-arm
      // the last-used component; the first-ever press opens the grid
      if (e.key.toLowerCase() === "c") {
        if (!airGate.ok) return;
        if (lastComp.current) armComponent(lastComp.current);
        else setPaletteOpen(true);
        return;
      }
      const toolKeys: Record<string, CanvasTool> = {
        v: "select",
        r: "room-rect",
        g: "room-poly",
        n: "set-north",
        x: "crop",
        m: "arrange",
        e: "erase",
        a: "note",
        p: "pipe",
        i: "riser",
        j: "joint",
        b: "branch-box",
        k: "measure",
      };
      const next = toolKeys[e.key.toLowerCase()];
      if (!next) return;
      // the tape can only speak in metres — no scale, nothing to say
      if (next === "measure" && activeFloor?.scaleMmPerUnit == null) return;
      // crop/move act on the plan sheets — a blank grid has none to trim or
      // slide, so the keys stay inert exactly like their greyed menu rows
      if (
        (next === "crop" || next === "arrange") &&
        (activeFloor?.plans.length ?? 0) === 0
      )
        return;

      // pipe and riser draw for a system — none without one. A zone belongs
      // to the plan and needs none.
      if ((next === "pipe" || next === "riser" || next === "joint" || next === "branch-box") && !effectiveSystemId) return;
      changeTool(next);
    };
    // right-click disarms like Esc: let go of a unit riding the cursor (the
    // canvas's own contextmenu handler clears its drafts + returns to Select)
    const onCtx = () => {
      if (step === 1 && placing) armPlace(null);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("contextmenu", onCtx);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("contextmenu", onCtx);
    };
  }, [
    step,
    undo,
    redo,
    effectiveSystemId,
    airGate.ok,
    armComponent,
    changeTool,
    activeFloor?.scaleMmPerUnit,
    activeFloor?.plans.length,
    placing,
    armPlace,
    onUnits,
    builderOpen,
  ]);

  /* the Air screen's figures, over the plan */
  const airSystem = flow === "next" && airOpen ? doc.systems.find((x) => x.id === effectiveSystemId) : undefined;
  const airOverlay = airSystem && pack && activeFloor ? airTags(airRows(doc, pack, airSystem), activeFloor.id, airShow) : null;

  /* the bar's parts. Menu: today's Menu, at the bar's left before the next
     flow and at its right in it. The three steps: on the right before the
     next flow, in the middle of the bar in it, an iPad's tab bar. The plan's
     own view (Plan or 3D, the floor, View): in the middle of the bar before
     the next flow, on the plan at its top left in it, a pill as the tools
     are at its foot (Isaac, 22 November 2026, "Yes, build it" to
     https://claude.ai/artifact/LRDHmN2N8ntSRqryrSyMUd) */
  const studioMenu = (
    <StudioMenu
      onNew={flow === "next" ? undefined : onNew}
      onOpen={flow === "next" ? undefined : onHome}
      onSave={onSaveNow}
      onEditPlans={editPlans}
      onUpdatePlans={doc.floors.some((f) => f.plans.length > 0) ? updateFromMenu : undefined}
      onReference={hasReference ? () => setRefOpen(true) : undefined}
      onStartAgain={onStartAgain}
      onDelete={onDelete}
      settings={doc.settings}
      onSettings={(patch) =>
        mutate((d) => ({ ...d, settings: { ...d.settings, ...patch } }))
      }
      name={flow === "next" && doc.jobLink ? doc.meta.name : undefined}
      onName={(name) => mutate((d) => ({ ...d, meta: { ...d.meta, name } }))}
    />
  );
  const steps = (
    /* data-active drives the sliding thumb; -1 on the Plans screen, where
       neither tab is current and the thumb fades out */
    <nav className="ds-steps" aria-label="Workflow" data-active={TABS.findIndex((t) => t.step === step)}>
      <span className="ds-steps-thumb" aria-hidden="true" />
      {TABS.map((t) => (
        <button key={t.step} className={`ds-step${step === t.step ? " active" : ""}`} onClick={() => onStep(t.step)}>
          {t.label}
        </button>
      ))}
    </nav>
  );
  const planView =
    step === 1 && activeFloor ? (
      <>
        <PlanOr3D on={view3d} onChange={setView3d} />
        {view3d && scene3d ? (
          <ThreeDControls
            scene={scene3d}
            look={look3d}
            onLook={setLook3d}
            plans={doc.floors.some((f) => f.plans.length > 0)}
            reading={reading?.state === "reading"}
            onReadPlans={onReadPlans}
          />
        ) : (
        <CanvasControls
          onSetup={flow === "next" ? () => setSetupOpen(true) : undefined}
          floors={doc.floors}
          buildings={doc.buildings}
          onAddBuilding={flow === "next" ? addBuildingNow : undefined}
          floor={activeFloor}
          onFloor={setPickedFloorId}
          onAddFloor={addFloor}
          onDeleteFloor={deleteFloor}
          onFloorHeight={(id, m) => mutate((d) => setFloorHeight(d, id, m))}
          spaces={doc}
          onAddSpace={(kind) => {
            mutate((d) => addSpace(d, kind));
            const f = floorFor(doc, kind);
            if (f) setPickedFloorId(f.id);
            setSelectedId(null);
            setPickedSpace(kind);
          }}
          onRemoveSpace={(kind) => {
            mutate((d) => removeSpace(d, kind));
            setPickedSpace(null);
          }}
          onSpaceHeight={(kind, mm, typed) => {
            /* kept on the job once it's typed, not at every key */
            const patch = typed ? typedSpaceHeight(doc, kind, mm) : { heightMm: mm };
            mutate((d) => patchSpace(d, kind, patch));
          }}
          onPickSpace={(kind) => {
            const f = floorFor(doc, kind);
            if (f) setPickedFloorId(f.id);
            setSelectedId(null);
            setPickedSpace(kind);
          }}
          tool={tool}
          onTool={changeTool}
          next={flow === "next" ? null : next}
          onNext={onNext}
          onFullscreen={flow === "next" ? () => (fullscreen ? setFullscreen(false) : toFullscreen()) : undefined}
          fullscreen={fullscreen}
          layers={layers}
          onLayers={setLayers}
          grayscale={grayscale}
          onGrayscale={setGrayscale}
          labelBacks={doc.settings.labelBacks === true}
          onLabelBacks={(on) =>
            mutate((d) => ({ ...d, settings: { ...d.settings, labelBacks: on || undefined } }))
          }
          legendOpen={legendOpen}
          onLegend={setLegendOpen}
          simFlag={simFlag}
          simOn={simOn}
          onToggleSim={toggleSim}
        />
        )}
      </>
    ) : null;

  return (
    <div className={`ds-editor${step === 1 && activeFloor ? " two-col" : ""}${flow === "next" ? " clean" : ""}${scopeOpen && doc.jobLink ? " scope-open" : ""}`}>
      {/* Tiff, bottom right, where her docked chat opens; in the next flow, on
          a plan, the same pill in the plan's own corner beside zoom (Isaac,
          2 November 2026: she looked out of place in the tool bar) */}
      {(flow !== "next" || step !== 1 || !activeFloor) && <AskTiffPill />}
      {/* what the quote's answers left for the design to take (take-from-quote.ts); not where the pack is a test's */}
      {/* what a zone's set on goes back to the job's plans, and comes from them (building-kept.ts) */}
      {flow === "next" && doc.jobLink && <BuildingKeeper job={doc.jobLink.remoteId} doc={doc} docRef={docRef} mutate={mutate} plans={jobPlans} onPlans={setJobPlans} />}
      {quoteJob && !packLoader && <QuoteTakes job={quoteJob} designId={doc.id} pack={pack} doc={doc} docRef={docRef} mutate={mutate} onQuote={() => setQuoteRev((n) => n + 1)} />}
      {/* three tracks so the tab switcher sits dead-centre: the flanks share
          the leftover width equally, whatever each of them holds */}
      <header className="ds-topbar">
        <div className="ds-tb-left">
          {flow !== "next" && studioMenu}
          <div className="ds-id">
            {flow === "next" && doc.jobLink ? (
              <JobTitle jobUuid={doc.jobLink.remoteId} jobNumber={doc.jobLink.jobNumber} client={doc.meta.client} />
            ) : (
              <input
                className="ds-title-input"
                value={doc.meta.name}
                aria-label="Design name"
                onChange={(e) =>
                  mutate((d) => ({
                    ...d,
                    meta: { ...d.meta, name: e.target.value },
                  }))
                }
              />
            )}
            {/* back to the job (Isaac, 21 October 2026): its tab if one holds
                it, else a new tab, so the design keeps this one */}
            {doc.jobLink && flow !== "next" && <OpenJob jobUuid={doc.jobLink.remoteId} jobNumber={doc.jobLink.jobNumber} />}
            {/* the job's Scope, the Overview's own word and pink file, open
                in a column beside the plan to refer to while drawing */}
            {doc.jobLink && flow !== "next" && (
              <button type="button" className={`ds-save ds-reading-open ds-scope-go${scopeOpen ? " on" : ""}`} aria-expanded={scopeOpen} onClick={() => setScopeOpen((o) => !o)}>
                <Icon name="file" size={14} />
                Scope
              </button>
            )}
            {/* Save status rides under the title — off the bar's width budget.

                When the server save has FAILED the label becomes the button:
                nothing retries on its own, so "Saved locally" would otherwise
                sit there until the next edit fired the debounce, and the only
                way out was a menu row you had to think to open. The affordance
                belongs where the person is already looking when they're
                worried. Every other state is a plain label — there is nothing
                to do about "Saved". */}
            {saveState === "local" ? (
              <button
                className="ds-save local retry"
                onClick={onSaveNow}
              >
                <span className="dot" />
                Saved locally — retry
              </button>
            ) : flow === "next" ? null : (
              <span className={`ds-save ${saveState}`}>
                <span className="dot" />
                {saveState === "saving" ? "Saving the design" : "Saved"}
              </span>
            )}
            {/* what Tiff found on the plans: the column's Zones opens the
                same in the next flow, so the bar says it only before it */}
            {flow !== "next" && step === 1 && activeFloor?.scaleMmPerUnit != null && doc.reading?.floors[activeFloor.id]?.length ? (
              <button type="button" className="ds-save ds-reading read ds-reading-open" onClick={() => setRoomsFor(activeFloor.id)}>
                <span className="dot" />
                Rooms Tiff found
              </button>
            ) : null}
            {/* a newer set on the job: said here while the Scope is shut, over the Scope while it's open */}
            {newer && !scopeOpen && (
              <button type="button" className="ds-save ds-reading-open ds-newer" onClick={openUpdate}>
                <span className="dot" />
                {`${newer.plan.name} is in the job's Plans`}
              </button>
            )}
            {reading && (
              <span className={`ds-save ds-reading ${reading.state}`} role="status">
                <span className="dot" />
                {reading.state === "reading"
                  ? "Tiff is reading the plans"
                  : reading.state === "failed"
                    ? "The plans couldn't be read"
                    : reading.rooms === 1
                      ? "Tiff read the plans: 1 room"
                      : `Tiff read the plans: ${reading.rooms} rooms`}
              </span>
            )}
          </div>
        </div>
        {flow === "next" ? (
          <div className="ds-centre">{steps}</div>
        ) : (
          /* the canvas controls take the centre slot — the strip above the
             canvas is gone. Design step only; they're floor-scoped. */
          planView && <div className="ds-centre">{planView}</div>
        )}
        <div className="ds-tb-right">
          {/* fullscreen rides beside the switcher: one toggle, the browser's
              own Esc is the other way out */}
          {flow !== "next" && (
          <button
            className={`ds-fsbtn${fullscreen ? " on" : ""}`}
            onClick={() => (fullscreen ? setFullscreen(false) : toFullscreen())}
            aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
            aria-pressed={fullscreen}
          >
            <Icon name={fullscreen ? "x" : "maximize"} size={16} />
          </button>
          )}
          {flow !== "next" && steps}
          {/* Scope, a button of its own beside Menu (Isaac, 22 November 2026:
              "scop better button"), pressed while its column is open */}
          {flow === "next" && doc.jobLink && (
            <button
              type="button"
              className={`pt-btn pt-btn--32 pt-btn--second ds-scope-btn${scopeOpen ? " on" : ""}`}
              aria-expanded={scopeOpen}
              onClick={() => setScopeOpen((o) => !o)}
            >
              <span className="pt-btn__word">
                <Icon name="file" size={14} />
                Scope
              </span>
            </button>
          )}
          {flow === "next" && studioMenu}
        </div>
      </header>

      {/* Design (step 1) fills the viewport with a fixed canvas; the document-
         like steps (Plans/Summary) scroll inside the locked page */}
      {scopeOpen && doc.jobLink && (
        <ScopeColumn
          jobUuid={doc.jobLink.remoteId}
          jobNumber={doc.jobLink.jobNumber}
          top={newer ? <NewerPlansRow plan={newer.plan} was={newer.was} again={newer.again} changed={changedSheets} onOpen={openUpdate} /> : undefined}
          onClose={() => setScopeOpen(false)}
        />
      )}
      <div className={`ds-panel${step === 1 ? "" : " scroll"}`}>
        {step === 0 && (
          <PlansPanel
            doc={doc}
            onMutate={mutate}
            onAddFloor={addFloor}
            onDeleteFloor={deleteFloor}
            onOpenFloor={(id) => {
              setPickedFloorId(id);
              onStep(1);
            }}
            planImages={planImages}
            onNewFiles={doc.jobLink ? (files) => plansOntoJob(doc.jobLink!.remoteId, files) : undefined}
          />
        )}
        {step === 1 && (
          <DesignPanel
            doc={doc}
            planTop={flow === "next" ? planView : undefined}
            scene3d={scene3d}
            look3d={look3d}
            onLook3d={setLook3d}
            activeFloorId={activeFloorId}
            onAddFloor={addFloor}
            onGoPlans={editPlans}
            tool={tool}
            onTool={changeTool}
            airGate={airGate}
            paletteOpen={paletteOpen}
            onPalette={setPaletteOpen}
            airComp={airComp}
            onArmComponent={armComponent}
            onAirStream={(s) => setAirComp((c) => (c ? { ...c, stream: s } : c))}
            onAirPatch={(patch) => setAirComp((c) => (c ? { ...c, ...patch } : c))}
            onComponentPlaced={onComponentPlaced}
            selectedId={selectedId}
            pickedSpace={pickedSpace}
            onPickSpace={(kind) => {
              setSelectedId(null);
              setPickedSpace(kind);
            }}
            onSelect={(id) => {
              /* Combine is on: a zone clicked on the plan is ticked, not opened */
              if (combining && id && doc.objects.some((o) => o.id === id && o.type === "room")) {
                setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
                return;
              }
              if (sysTicks && id && doc.objects.some((o) => o.id === id && o.type === "room")) {
                tickOnSystem(id);
                return;
              }
              setPickedSpace(null);
              setSelectedId(id);
              const held = id ? doc.objects.find((x) => x.id === id) : undefined;
              setHeldRoomId(flow === "next" && systemOpen && held?.type === "room" ? id : null);
              if (id) {
                const o = doc.objects.find((x) => x.id === id);
                if (o?.systemId && o.type !== "room") setActiveSystemId(o.systemId);
                /* picking a zone opens the card of the system that claimed it
                   (the first, when two share it) */
                if (o?.type === "room") {
                  const owner = doc.systems.find((sys) => zoneIdsOf(sys).includes(o.id));
                  if (owner) setActiveSystemId(owner.id);
                }
              }
            }}
            onMutate={mutate}
            planImages={planImages}
            pack={pack}
            activeSystemId={effectiveSystemId}
            placing={placing}
            placingKw={placingKw}
            roomFits={roomFits}
            onPlaced={onPlaced}
            onCutZone={(a, b) => {
              /* Split zone's line, drawn across the zone it was pressed on */
              const id = cuttingZone;
              if (!id) return null;
              const made = splitZone(docRef.current, id, a, b);
              if (!made) return "That line doesn't cut the zone in two";
              mutate(() => made.doc);
              setCuttingZone(null);
              changeTool("select");
              setSelectedId(id);
              return null;
            }}
            onClaimToggle={onClaimToggle}
            onRoomCreated={(id) => {
              if (flow === "next") setSelectedId(id);
              else setEditingRoomId(id);
            }}
            onOpenRoom={(id) => (flow === "next" ? openRoom(id) : setEditingRoomId(id))}
            found={flow === "next" && showRooms ? (showAllFound ? found : found?.filter((s) => s.keep)) : undefined}
            onFound={(key, more) => {
              const id = newId("obj");
              const floorId = activeFloorId;
              mutate((d) => keepFound(d, floorId, [key], { [key]: id }));
              setRoomsOpen(true);
              if (more) setPicked((p) => [...p, id]);
            }}
            picked={sysTicks ? sysTicks.ids : picked}
            onPickMore={(id) => {
              /* Shift ticks too while a system's Combine is on */
              if (sysTicks) return tickOnSystem(id);
              setRoomsOpen(true);
              setPicked((p) => {
                /* Shift on a room already picked takes it back out; the
                   room picked by a plain click is the first */
                if (p.includes(id)) return p.filter((x) => x !== id);
                const first = p.length === 0 && selectedId && selectedId !== id ? [selectedId] : [];
                return [...p, ...first, id];
              });
              setSelectedId(null);
            }}
            remarkRoomId={remarkRoomId}
            reshapeRoomId={reshapeRoomId}
            onReshapeConsumed={() => setReshapeRoomId(null)}
            undo={undo}
            redo={redo}
            hist={hist}
            onRemarkConsumed={() => setRemarkRoomId(null)}
            layers={layers}
            grayscale={grayscale}
            legendOpen={legendOpen}
            onLegend={setLegendOpen}
            airOverlay={airOverlay}
            airArm={airArm}
            airSlot={airSide ? airSlot : null}
            airBack={
              airOpen && effectiveSystemId && !pickedRoom
                ? "Air"
                : pickedRoom
                  ? String(pickedRoom.props.name ?? "Room")
                  : showRooms
                    ? "Rooms"
                    : systemOpen
                      ? (doc.systems.find((x) => x.id === effectiveSystemId)?.name ?? "Systems")
                      : "Systems"
            }
            onCalibrated={() => {
              if (flow === "next") return;
              const d = docRef.current;
              const f = d.floors.find((x) => x.id === activeFloorId);
              /* her rooms first, once the floor has a scale to measure them by,
                 unless they're on it already */
              const read = f ? d.reading?.floors[f.id] : undefined;
              const placed = f ? d.objects.some((o) => o.type === "room" && o.floorId === f.id && o.props.fromReading) : false;
              if (f && read?.length && !placed) setRoomsFor(f.id);
              else if (f && !f.northPos) setNorthPrompt(true);
            }}
          />
        )}
        {step === 3 && (
          <SchematicView
            doc={doc}
            pack={pack}
            units={pipeUnits}
            onEdit={mutate}
          />
        )}
        {step === 2 && (
          <SummaryView
            doc={doc}
            brand={brand}
            pack={pack}
            onMutate={mutate}
            onExportJson={() => downloadDesign(doc)}
            simFlag={simFlag}
            simReady={simReady}
            simApproval={simApproval}
            onSimulate={toggleSim}
            planImages={planImages}
            loadVariant={loadVariant}
          />
        )}
      </div>

      {/* The systems panel lives at the editor level so it spans the full
          height beside the header (see the .ds-editor grid). It stays MOUNTED
          off the Design step — its column animates shut instead of the panel
          snapping wide — and goes inert while collapsed so it's out of the
          tab order. It never rests: the column is always its full width. */}
      {activeFloor && (
        <aside
          className="ds-sidecol"
          aria-hidden={step !== 1 ? true : undefined}
          inert={step !== 1 ? true : undefined}
        >
          {airSide ? (
            <div className="ds-stack-slot" ref={setAirSlot} />
          ) : flow === "next" && airOpen && pack && effectiveSystemId && !pickedRoom ? (
            <AirPanel
              doc={doc}
              pack={pack}
              systemId={effectiveSystemId}
              show={airShow}
              onShow={setAirShow}
              onBack={() => setAirOpen(false)}
              onOpenRoom={setSelectedId}
              onAddGrille={() => setAirArm((n) => n + 1)}
            />
          ) : flow === "next" &&
          (setupOpen ||
            setupNeeds(doc).scale.includes(activeFloor.id) ||
            setupNeeds(doc).north.includes(activeFloor.id)) ? (
            <SetupPanel
              doc={doc}
              floorId={activeFloor.id}
              onMutate={mutate}
              onMeasure={() => changeTool("calibrate")}
              onTurnNorth={() => changeTool("set-north")}
              onDone={() => setSetupOpen(false)}
            />
          ) : flow === "next" && pickedRoom ? (
            <RoomScreen
              doc={doc}
              pack={pack}
              room={pickedRoom}
              fromAir={airOpen}
              mutate={mutate}
              onSelect={setSelectedId}
              onSystem={setActiveSystemId}
              onSystemOpen={setSystemOpen}
              onRemark={setRemarkRoomId}
              onBuilder={setBuilderOpen}
              onMoveZone={onMoveZone}
              onRemoveZone={onRemoveZone}
              onClaimZone={onClaimZone}
              onSplit={(id) => {
                setCuttingZone(id);
                changeTool("cut-zone");
              }}
            />
          ) : flow === "next" && movingInto && moveFloorId ? (
            <MoveZonesScreen doc={doc} id={movingInto} floorId={moveFloorId} onCancel={() => setMovingInto(null)} onMove={moveHere} />
          ) : flow === "next" && (bldgScreen === "list" || (bldgScreen && bldgScreen !== HOUSE && !doc.buildings?.some((b) => b.id === bldgScreen))) ? (
            <BuildingsScreen doc={doc} onBack={() => setBldgScreen(null)} onOpen={setBldgScreen} onAdd={addBuildingNow} />
          ) : flow === "next" && bldgScreen ? (
            <BuildingScreen
              key={bldgScreen}
              doc={doc}
              id={bldgScreen}
              onBack={() => setBldgScreen("list")}
              onMutate={mutate}
              onFloor={(id) => {
                setSelectedId(null);
                setPickedFloorId(id);
              }}
              onOpenZone={(id) => {
                const z = doc.objects.find((o) => o.id === id);
                if (z) setPickedFloorId(z.floorId);
                openRoom(id);
              }}
              onMoveHere={() => setMovingInto(bldgScreen)}
              onDelete={() => {
                const gone = doc.floors.filter((f) => f.buildingId === bldgScreen);
                for (const f of gone) deleteFloor(f.id);
                setBldgScreen("list");
                setPickedFloorId(null);
              }}
            />
          ) : flow === "next" && showRooms ? (
            <RoomsPanel
              back="Systems"
              doc={doc}
              floorId={activeFloor.id}
              found={found ?? []}
              showAll={showAllFound}
              onShowAll={setShowAllFound}
              picked={picked}
              onPick={setPicked}
              combining={combining}
              onCombining={setCombining}
              onPutBack={(ids) => mutate((d) => putBack(d, ids))}
              onKeep={(keys) => {
                const floorId = activeFloor.id;
                /* the column stays open once its first room is kept */
                setRoomsOpen(true);
                mutate((d) => keepFound(d, floorId, keys));
              }}
              onOpen={(id) => {
                setPicked([]);
                setSelectedId(id);
              }}
              onJoin={() => {
                const ids = picked;
                setPicked([]);
                setCombining(false);
                mutate((d) => joinRooms(d, pack, ids));
                setSelectedId(ids[0]);
              }}
              onApart={() => setPicked([])}
              onDone={() => {
                setPicked([]);
                setCombining(false);
                setRoomsOpen(false);
              }}
            />
          ) : flow === "next" && systemOpen && effectiveSystemId ? (
            <SystemScreen
              doc={doc}
              pack={pack}
              quote={quoteOnSystem(effectiveSystemId)}
              basis={doc.settings.sizingBasis}
              systemId={effectiveSystemId}
              claiming={claiming === effectiveSystemId}
              onBack={() => {
                if (claiming) changeTool("select");
                setSystemOpen(false);
              }}
              onToggleZone={(zoneId, on) => {
                const sysId = effectiveSystemId;
                const owner = doc.systems.find((x) => x.id !== sysId && zoneIdsOf(x).includes(zoneId));
                if (!on) onRemoveZone(zoneId, sysId);
                /* on another system: asked first (MoveZoneAsk) */
                else if (owner) setMoving({ zoneId, from: owner.id, to: sysId });
                else onClaimZone(zoneId, sysId);
              }}
              onOpenRoom={openRoom}
              combine={sysTicks?.systemId === effectiveSystemId ? sysTicks.ids : null}
              onCombine={onSysCombine}
              onJoin={() => {
                if (!sysTicks) return;
                const { systemId, ids } = sysTicks;
                /* Combine stays on, its ticks cleared, for the next pair */
                setSysTicks({ systemId, ids: [] });
                mutate((d) => joinOnSystem(d, pack, ids, systemId));
              }}
              litRoomId={heldRoomId === selectedId ? heldRoomId : null}
              onAddZones={() => startClaim(effectiveSystemId)}
              onClaimDone={() => changeTool("select")}
              onBuild={() => onBuildSystem(effectiveSystemId)}
              onInstall={() => onInstallSystem(effectiveSystemId)}
              onAir={() => setAirOpen(true)}
              onArmPlace={armPlace}
              onPlaceAll={() => {
                const sysId = effectiveSystemId;
                const p = packFor(doc.systems.find((x) => x.id === sysId)?.brand ?? "") ?? pack;
                if (p) mutate((d) => placeAll(d, p, sysId));
              }}
            />
          ) : flow === "next" ? (
            <SystemsList
              doc={doc}
              pack={pack}
              basis={doc.settings.sizingBasis}
              onOpen={(id) => {
                setActiveSystemId(id);
                setSystemOpen(true);
              }}
              onAddSystem={() => {
                /* the lived-in rooms on the floor you're on, on no system yet, come switched on */
                const id = onAddSystem(activeFloorId ?? undefined);
                setSystemOpen(true);
                /* its zones, picked with a switch each or on the plan */
                startClaim(id);
              }}
              onOpenRooms={() => setRoomsOpen(true)}
              onAddVariant={onAddVariant}
              onSwitchVariant={onSwitchVariant}
              onRenameVariant={onRenameVariant}
              quoted={quoted}
              onAddQuoted={(o) => {
                if (!pack) return;
                mutate((d) => addQuotedOption(d, pack, d.settings.sizingBasis, o).doc);
              }}
              onLeaveOut={(ids) => mutate((d) => leaveOut(d, ids))}
              apart={apart}
              onKeepApart={(f) => mutate((d) => keepApart(d, f.zoneIds))}
              onMakeBuilding={(f) => {
                const made = makeBuilding(docRef.current, nameForApart(f), f.zoneIds, f.under);
                if (!made) return;
                mutate(() => made.doc);
                setSelectedId(null);
                setPickedFloorId(made.floorId);
                setBldgScreen(made.id);
              }}
              onOpenBuildings={() => setBldgScreen("list")}
            />
          ) : (
          <SystemsPanel
            doc={doc}
            pack={pack}
            basis={doc.settings.sizingBasis}
            activeSystemId={effectiveSystemId}
            onActivate={setActiveSystemId}
            onAddSystem={onAddSystem}
            onAddZones={startClaim}
            claiming={claiming}
            onClaimDone={() => changeTool("select")}
            onBuild={onBuildSystem}
            onInstall={onInstallSystem}
            onDeleteSystem={(id) => mutate((d) => releaseSystem(d, id))}
            onArmPlace={armPlace}
            onMoveZone={onMoveZone}
            onClaimZone={onClaimZone}
            onRemoveZone={onRemoveZone}
            onAddVariant={onAddVariant}
            onSwitchVariant={onSwitchVariant}
            onRenameVariant={onRenameVariant}
          />
          )}
        </aside>
      )}

      {/* present mode lives at the Editor level (it's a body portal), so
          Simulate works from Summary as well as the canvas pill — exiting
          lands you back on whichever step you launched from */}
      {simRt && activeFloor && (
        <SimPresentMode
          doc={doc}
          floor={activeFloor}
          pack={pack}
          planImages={planImages}
          activeSystemId={effectiveSystemId}
          runtime={simRt}
          approval={{
            on: activeFloorApproved,
            nameTheFloor: simApproval.simulatable.length > 1,
            onChange: approveActiveFloor,
          }}
          onExit={toggleSim}
        />
      )}

      {plansOpen && (
        <PlansDialog
          plans={plansOpen.now}
          jobNumber={doc.jobLink?.jobNumber ?? null}
          ticked={plansOpen.ticked}
          onAdd={addPlansHere}
          onSave={savePlansHere}
          onClose={() => setPlansOpen(null)}
        />
      )}
      {updating && <UpdatePlansDialog update={updating} onUpdate={takeUpdate} onClose={() => setUpdating(null)} />}
      {newPlans && (
        <NewPlansDialog
          at={newPlans}
          job={doc.jobLink ? (doc.jobLink.jobNumber ? `job ${doc.jobLink.jobNumber}` : "the job") : null}
          onChoose={chooseNewPlans}
          onLinkJob={() => {
            setNewPlans(null);
            setLinkingJob(true);
          }}
          onClose={() => setNewPlans(null)}
        />
      )}
      {linkingJob && <LinkJobDialog doc={doc} onMutate={mutate} planImages={planImages} onClose={() => setLinkingJob(false)} />}
      {moving && (
        <MoveZoneAsk
          doc={doc}
          zoneId={moving.zoneId}
          from={moving.from}
          to={moving.to}
          onMove={() => {
            setMoving(null);
            onMoveZone(moving.zoneId, moving.from, moving.to);
          }}
          onClose={() => setMoving(null)}
        />
      )}
      {refOpen && hasReference && (
        <ReferenceViewer
          doc={doc}
          planImages={planImages}
          onClose={() => setRefOpen(false)}
        />
      )}

      {/* THE system builder — one instance, opened by a system's card, the
          Next chip, U and a zone's popup alike. THE POP-UP STAYS (Isaac,
          4 November 2026: "I think the pop up needs to stay, just
          streamline it"): the next flow opens it too, in its new layout
          ("Build", 7 November 2026), where it had opened a side column that
          lost the schematic, Compare and the spec sheet */}
      {builderOpen && (
        <SystemBuilder
          next={flow === "next"}
          doc={doc}
          pack={pack ?? NO_PACK}
          packFor={packFor}
          brands={brandChoices}
          onWantBrand={wantBrand}
          focus={builderOpen.focus}
          systemId={builderOpen.systemId ?? null}
          start={builderOpen.start}
          aimZoneId={builderOpen.zoneId ?? null}
          onCommit={(built) => {
            mutate(() => built);
            setBuilderOpen(null);
            setSysTicks(null);
          }}
          onClose={() => {
            setBuilderOpen(null);
            setSysTicks(null);
          }}
        />
      )}

      {installOpen && pack && (
        <InstallQuestions
          doc={doc}
          pack={packFor(doc.systems.find((x) => x.id === installOpen)?.brand ?? "") ?? pack}
          systemId={installOpen}
          onCommit={(answered) => {
            mutate(() => answered);
            setInstallOpen(null);
          }}
          onClose={() => setInstallOpen(null)}
        />
      )}

      {editingRoomId && doc.objects.some((o) => o.id === editingRoomId) && (
        <RoomModal
          doc={doc}
          roomId={editingRoomId}
          word="Zone"
          onMutate={mutate}
          onDelete={() => {
            const id = editingRoomId;
            setEditingRoomId(null);
            setSelectedId((cur) => (cur === id ? null : cur));
            mutate((d) => deleteZone(d, pack, id));
          }}
          onClose={() => setEditingRoomId(null)}
          onRemarkWalls={(id) => {
            setEditingRoomId(null);
            setRemarkRoomId(id);
          }}
          onEditShape={(id) => {
            setEditingRoomId(null);
            setReshapeRoomId(id);
          }}
          onOpenReference={hasReference ? () => setRefOpen(true) : undefined}
          unitsSection={
            pack ? (
              <ZoneStanding
                doc={doc}
                pack={pack}
                zoneId={editingRoomId}
                onEditSystem={(systemId, zoneId) => {
                  /* the editor replaces the popup, open on this zone */
                  setEditingRoomId(null);
                  setActiveSystemId(systemId);
                  setTool((t) => (t === "claim" ? "select" : t));
                  setBuilderOpen({ focus: null, systemId, zoneId });
                }}
              />
            ) : null
          }
        />
      )}

      {calibPrompt && activeFloor && activeFloor.scaleMmPerUnit == null && (
        <StepPrompt
          icon="ruler"
          title="Calibrate the plan"
          intro="Two quick steps to measure everything accurately:"
          bullets={[
            <>
              <strong>Set the scale</strong> — draw a line over a known dimension (e.g.
              a wall) and enter its real length.
            </>,
            <>
              <strong>Set north</strong> — so room orientations and solar loads come out
              right.
            </>,
          ]}
          actionLabel="Calibrate scale"
          onSkip={() => setCalibPrompt(false)}
          onAction={() => {
            setCalibPrompt(false);
            changeTool("calibrate");
          }}
        />
      )}

      {roomsFor && (() => {
        const f = doc.floors.find((x) => x.id === roomsFor);
        const read = doc.reading?.floors[roomsFor];
        if (!f || !read?.length) return null;
        const close = () => {
          setRoomsFor(null);
          if (!f.northPos) setNorthPrompt(true);
        };
        return (
          <RoomsFromPlan
            doc={doc}
            floor={f}
            sheets={read}
            planImages={planImages}
            onClose={close}
            onDone={(rooms) => {
              onMutate((d) => {
                /* numbered after the rooms already on the plan, as a drawn one is */
                return { ...d, objects: [...d.objects, ...rooms] };
              });
              close();
            }}
          />
        );
      })()}

      {northPrompt && activeFloor && !activeFloor.northPos && (
        <StepPrompt
          icon="compass"
          title="Set north direction"
          intro="Scale is set. Now orient the plan:"
          bullets={[
            <>
              <strong>Click the plan</strong> to drop the north marker.
            </>,
            <>
              <strong>Drag the N</strong> to point at true north — the whole marker
              rotates.
            </>,
            <>This drives each room&apos;s orientation and solar gain.</>,
          ]}
          actionLabel="Set north"
          onSkip={() => setNorthPrompt(false)}
          onAction={() => {
            setNorthPrompt(false);
            changeTool("set-north");
          }}
        />
      )}
    </div>
  );
}

/* ═════════════ Studio menu ═════════════ */

/* The top-left menu — the file-style actions that used to be scattered chrome
   (the back arrow, Reference sheets) plus the Plans step, now behind "Edit
   plans". New/Open leave through the same swap as the old back arrow: Home IS
   the open-a-design screen. Export lives on Summary with Print — both are
   "get something out of this design".

   The load settings (climate zone / building type / sizing basis) live here
   too: they re-load every room in the engine, so they belong with the design
   chrome you use WHILE designing — the Summary only echoes them read-only.
   Changing a select keeps the menu open (only .ds-menu-item clicks close it),
   so you can watch the systems panel's numbers move as you try zones. */
function StudioMenu({
  onNew,
  onOpen,
  onSave,
  onEditPlans,
  onUpdatePlans,
  onReference,
  onStartAgain,
  onDelete,
  settings,
  onSettings,
  name,
  onName,
}: {
  /** a design on a job: its name, typed here, as the bar shows the job */
  name?: string;
  onName?: (name: string) => void;
  /** absent in the next flow, where new designs start from the Design list
      and the job, and the sidebar's Design is the way to the list */
  onNew?: () => void;
  onOpen?: () => void;
  onSave: () => void;
  onEditPlans: () => void;
  /** a revised set of the plans, on any design with plans */
  onUpdatePlans?: () => void;
  /** absent until plan pages exist — the item shows disabled */
  onReference?: () => void;
  onStartAgain: () => void;
  onDelete: () => void;
  settings: DesignSettings;
  onSettings: (patch: Partial<DesignSettings>) => void;
}) {
  const flow = useStudioFlow();
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node))
        setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const item = (
    icon: string,
    label: string,
    action: (() => void) | undefined,
    danger = false
  ) => (
    <button
      className={`ds-menu-item${danger ? " ds-menu-item--danger" : ""}`}
      role="menuitem"
      disabled={!action}
      onClick={() => {
        setOpen(false);
        action?.();
      }}
    >
      <Icon name={icon} size={14} />
      {label}
    </button>
  );

  return (
    <div className="ds-menu-wrap" ref={boxRef}>
      <button
        className={flow === "next" ? `pt-btn pt-btn--32 pt-btn--second ds-menu-btn2${open ? " on" : ""}` : `ds-menu-btn${open ? " on" : ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-label="Studio menu"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {flow === "next" ? (
          <span className="pt-btn__word">
            Menu
            <span className="ds-menu-chev" aria-hidden="true">
              <Icon name="chevD" size={16} />
            </span>
          </span>
        ) : (
          <Icon name="menu" size={17} />
        )}
      </button>
      {open && (
        <div className={`ds-menu-pop${flow === "next" ? " ds-menu-pop--end" : ""}`} role="menu">
          {name !== undefined && onName && (
            <>
              <label className="ds-menu-set-row ds-menu-name">
                <span>Design name</span>
                <input value={name} aria-label="Design name" onChange={(e) => onName(e.target.value)} />
              </label>
              <div className="ds-menu-sep" />
            </>
          )}
          {onNew && item("plus", "New", onNew)}
          {onOpen && item("folder", "Open", onOpen)}
          {item("save", "Save", onSave)}
          <div className="ds-menu-sep" />
          {item("edit", "Edit plans", onEditPlans)}
          {onUpdatePlans && item("arrowUp", "Update plans", onUpdatePlans)}
          {item("library", "Reference sheets", onReference)}
          <div className="ds-menu-sep" />
          {item("rotate", flow === "next" ? "Clear design" : "Start again", onStartAgain)}
          {item("x", "Delete design", onDelete, true)}
          <div className="ds-menu-sep" />
          <div
            className="ds-menu-set"
            role="group"
            aria-label="Load settings"
          >
            <span className="ds-menu-set-t">Load settings</span>
            <label className="ds-menu-set-row">
              <span>Climate zone</span>
              <select
                value={String(effectiveClimateZone(settings))}
                onChange={(e) => onSettings({ climateZone: e.target.value })}
              >
                {Object.entries(CLIMATE_ZONES).map(([z, info]) => (
                  <option key={z} value={z}>
                    {info.label} — {info.cities.split(",")[0]}
                  </option>
                ))}
              </select>
            </label>
            <label className="ds-menu-set-row">
              <span>Building type</span>
              <select
                value={effectiveBuildingType(settings)}
                onChange={(e) => onSettings({ buildingType: e.target.value })}
              >
                <option value="residential">Residential</option>
                <option value="light_commercial">Light commercial</option>
                <option value="commercial">Commercial</option>
              </select>
            </label>
            <label className="ds-menu-set-row">
              <span>Size on</span>
              <select
                value={settings.sizingBasis}
                onChange={(e) =>
                  onSettings({ sizingBasis: e.target.value as SizingBasis })
                }
              >
                <option value="cooling">Cooling</option>
                <option value="heating">Heating</option>
                <option value="worst-of-both">Heat/Cool</option>
              </select>
            </label>
          </div>
        </div>
      )}
    </div>
  );
}

/* ═════════════ Stage panels — Stage-0 empty states ═════════════ */

const CANVAS_TOOLS: {
  key: CanvasTool;
  icon: string;
  label: string;
  /** the word the toolbar wears; `label` stays the full accessible name */
  short: string;
  needsSystem?: boolean;
}[] = [
  { key: "select", icon: "cursor", label: "Select", short: "Select" },
  { key: "erase", icon: "eraser", label: "Eraser", short: "Erase" },
  { key: "note", icon: "note", label: "Note", short: "Note" },
];

/** toolbar lookup by key — a find, not a Record, so a typo'd key fails loudly
    instead of type-checking into a fallback */
function tb(key: CanvasTool) {
  const t = CANVAS_TOOLS.find((x) => x.key === key);
  if (!t) throw new Error(`unknown canvas tool: ${key}`);
  return t;
}

const LAYER_LABELS: Record<keyof LayerFlags, string> = {
  plan: "Floor plan",
  units: "Indoor units",
  pipes: "Pipework",
  labels: "Labels",
};

/* ── the Room tool: ONE bench button; the shape choice (square or drawn)
   appears where the click landed, and picking either arms its draw tool.
   R and G still arm each shape directly from the keyboard. ── */
function RoomTool({
  tool,
  onTool,
}: {
  tool: CanvasTool;
  onTool: (t: CanvasTool) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const on = tool === "room-rect" || tool === "room-poly";
  const arm = (t: CanvasTool) => {
    onTool(t);
    setOpen(false);
  };
  return (
    <div className="ds-pal-wrap" ref={wrapRef}>
      <button
        className={`ds-tool${on ? " on" : ""}`}
        aria-label="Zone"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="square" size={15} />
        Zone
      </button>
      {open && (
        <div className="ds-roomfly" role="menu" aria-label="Zone shape">
          <button role="menuitem" onClick={() => arm("room-rect")}>
            <Icon name="square" size={14} />
            Square
          </button>
          <button role="menuitem" onClick={() => arm("room-poly")}>
            <Icon name="hexagon" size={14} />
            Shape
          </button>
        </div>
      )}
    </div>
  );
}

/* ── the Note tool: ONE bench button, and the flyout is the ink. A drawing
   office marks up in more than one colour and the colour carries meaning the
   words don't repeat, so the choice belongs where the tool is armed — the
   same shape RoomTool and DrawTool use.

   It differs from those two in the one way that matters: Room has no default
   (square or drawn is a real question), but the note's ink is ALREADY armed
   and already showing on this button. So the first press ARMS — it used to
   only open the ink row, which meant the obvious press did nothing you could
   draw with, and left a menu sitting over the canvas it had just asked you to
   drag on. The ink row belongs to the second press, when there is nothing
   left to arm. `A` still arms the last ink straight from the keyboard. ── */
function NoteTool({
  tool,
  onTool,
  ink,
  onInk,
}: {
  tool: CanvasTool;
  onTool: (t: CanvasTool) => void;
  ink: string;
  onInk: (hex: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const on = tool === "note";
  return (
    <div className="ds-pal-wrap" ref={wrapRef}>
      <button
        className={`ds-tool${on ? " on" : ""}`}
        aria-label="Note"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          /* the FIRST press arms, and arms alone — the flyout would hang over
             the canvas the armed tool is asking you to drag on. Once armed,
             the button has nothing left to arm, so the press is about the ink
             and the row opens. */
          if (on) setOpen((v) => !v);
          else {
            onTool("note");
            setOpen(false);
          }
        }}
      >
        {/* the button carries the armed ink, so the bench says what the next
            note will be drawn in without opening anything */}
        <span className="ds-noteink-dot" style={{ background: ink }} aria-hidden="true" />
        Note
      </button>
      {open && (
        <div className="ds-roomfly ds-notefly" role="menu" aria-label="Note colour">
          {NOTE_INKS.map((k) => (
            <button
              key={k.id}
              role="menuitemradio"
              aria-checked={ink === k.hex}
              className={`ds-note-ink${ink === k.hex ? " on" : ""}`}
              style={{ background: k.hex, color: k.hex }}
              aria-label={k.label}
              onClick={() => {
                onInk(k.hex);
                onTool("note");
                setOpen(false);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/* ── the Draw tool: ONE bench button for everything drawn as a line. The
   flyout names the families — pipe (soft or hard drawn), drain (size picked
   at draw), cable (power or data), duct — and each chip arms its tool with
   that option. Soft pipe and cable place dots that smooth into a curve; hard
   pipe and drain stay orthogonal. P still arms pipe from the keyboard.

   Duct came in from the bench (2026-08-26): on a laptop the bar had started
   wrapping to a second row, and a permanently DISABLED button is the first
   width to give back. It is linework like everything else in here, so it
   costs the flyout one row and the bench a whole verb's width. ── */
function DrawTool({
  tool,
  onTool,
  draw,
  onDraw,
  disabled,
  air = true,
}: {
  tool: CanvasTool;
  onTool: (t: CanvasTool) => void;
  draw: DrawOptions;
  onDraw: (d: DrawOptions) => void;
  disabled: boolean;
  /** duct and airflow are drawn from here; the next flow has them on Air */
  air?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const on =
    (isRunTool(tool) && (air || tool !== "duct")) || tool === "riser" || tool === "joint" || tool === "branch-box" || (air && tool === "airflow");
  const arm = (t: CanvasTool, patch?: Partial<DrawOptions>) => {
    if (patch) onDraw({ ...draw, ...patch });
    onTool(t);
    setOpen(false);
  };
  const chip = (
    label: string,
    active: boolean,
    t: CanvasTool,
    patch?: Partial<DrawOptions>
  ) => (
    <button
      key={label}
      role="menuitemradio"
      aria-checked={active && tool === t}
      className={`ds-drawchip${active && tool === t ? " on" : ""}`}
      onClick={() => arm(t, patch)}
    >
      {label}
    </button>
  );
  const drawBtn = (
    <button
      className={`ds-tool${on ? " on" : ""}`}
      aria-label="Draw"
      aria-haspopup="menu"
      aria-expanded={open}
      disabled={disabled}
      onClick={() => setOpen((v) => !v)}
    >
      <Icon name="pipe" size={15} />
      Draw
    </button>
  );
  return (
    <div className="ds-pal-wrap" ref={wrapRef}>
      {disabled ? <Tooltip label="Pick a system first">{drawBtn}</Tooltip> : drawBtn}
      {open && !disabled && (
        <div className="ds-roomfly ds-drawfly" role="menu" aria-label="Draw a line">
          <div className="ds-drawrow">
            <span className="ds-drawk">
              <Icon name="pipe" size={14} />
              Pipe
            </span>
            <div className="ds-drawchips">
              {chip("Hard drawn", draw.pipeForm === "hard", "pipe", { pipeForm: "hard" })}
              {chip("Soft drawn", draw.pipeForm === "soft", "pipe", { pipeForm: "soft" })}
            </div>
          </div>
          <div className="ds-drawrow">
            <span className="ds-drawk">
              <Icon name="droplet" size={14} />
              Drain
            </span>
            <div className="ds-drawchips">
              {[20, 25, 32, 40].map((mm) =>
                chip(`Ø${mm}`, draw.drainMm === mm, "drain", { drainMm: mm })
              )}
            </div>
          </div>
          <div className="ds-drawrow">
            <span className="ds-drawk">
              <Icon name="zap" size={14} />
              Cable
            </span>
            <div className="ds-drawchips">
              {chip("Power", draw.cableKind === "power", "cable", { cableKind: "power" })}
              {chip("Data", draw.cableKind === "data", "cable", { cableKind: "data" })}
            </div>
          </div>
          {/* duct: drawn like drain, a straight run at a time, supply or
              return and its diameter picked here (Isaac, 28 October 2026:
              "Drop the unit, then add pipe duct drain cables, whatever you
              want to put on") */}
          {air && (
          <div className="ds-drawrow">
            <span className="ds-drawk">
              <Icon name="wind" size={14} />
              Duct
            </span>
            <div className="ds-drawchips">
              {chip("Supply", draw.ductStream === "supply", "duct", { ductStream: "supply" })}
              {chip("Return", draw.ductStream === "return", "duct", { ductStream: "return" })}
              {[150, 200, 250, 300, 350, 400].map((mm) =>
                chip(`Ø${mm}`, draw.ductMm === mm, "duct", { ductMm: mm })
              )}
            </div>
          </div>
          )}
          {/* airflow marks: short wavy arrows, blue supply and red return,
              pressed down and pulled the way the air goes */}
          {air && (
          <div className="ds-drawrow">
            <span className="ds-drawk">
              <Icon name="wind" size={14} />
              Airflow
            </span>
            <div className="ds-drawchips">
              {chip("Supply", draw.airStream === "supply", "airflow", { airStream: "supply" })}
              {chip("Return", draw.airStream === "return", "airflow", { airStream: "return" })}
            </div>
          </div>
          )}
          {/* the riser rides along: not linework (a point that joins floors),
              but it belongs to the same "put pipework on the plan" verb */}
          <div className="ds-drawrow">
            <span className="ds-drawk">
              <Icon name="arrowUp" size={14} />
              Riser
            </span>
            <div className="ds-drawchips">
              {chip("Joins floors", true, "riser")}
            </div>
          </div>
          {/* where a refrigerant run branches; a run's end landed on
              another run makes one too */}
          <div className="ds-drawrow">
            <span className="ds-drawk">
              <Icon name="pipe" size={14} />
              Joint
            </span>
            <div className="ds-drawchips">
              {chip("Branches a run", true, "joint")}
            </div>
          </div>
          {/* a PUMY's branch box: M, S and P-series heads run to it */}
          <div className="ds-drawrow">
            <span className="ds-drawk">
              <Icon name="pipe" size={14} />
              Branch box
            </span>
            <div className="ds-drawchips">
              {chip("Feeds heads", true, "branch-box")}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ═════════════ Canvas controls (topbar, Design step) ═════════════ */

/* A control menu is wider than the pill it hangs from, so it wants to be
   CENTRED on that pill — anchored to either edge it sits under a neighbouring
   pill and reads as belonging to that one instead. But the pills sit near the
   right of the bar and `.dstudio` clips with overflow:hidden, so centring
   alone pushes the rightmost menu off the frame and it gets sliced.
   So: centre, measure, and nudge back inside if it would overhang. The caret
   stays on the WRAPPER, so it keeps pointing at the trigger however far the
   menu is nudged. */
const MENU_EDGE_GAP = 8;
/* the least a menu keeps when the frame is short: a few rows to scroll */
const MENU_MIN_ROOM = 160;

/* What a bare scroll does — the OUTCOME first, then the device it suits.
   "Zoom / Pan" alone is exactly as opaque as the two icons this replaced, so
   the outcome carries the line. But the device is not a caption explaining a
   choice that failed to explain itself: on a two-way choice it is the
   DISCRIMINATOR, and it answers the question somebody actually arrives with,
   which is "I have just picked up a mouse". Every other design tool that
   offers this names the hardware — Miro's control is literally called Mouse /
   Trackpad — and Isaac's own report was that he could not tell the setting
   was for him. */
const SCROLL_CHOICES: { mode: WheelMode; label: string; device: string }[] = [
  { mode: "zoom", label: "Zoom in and out", device: "a mouse" },
  { mode: "pan", label: "Move around the plan", device: "a trackpad" },
];

/* ...and DOWN, as far as the frame goes. View holds the layers, the display,
   Fullscreen, Scale and north and the scrolling choices, 683 high, and at a
   757 screen its foot ran off the window with nothing to reach it by
   (Isaac, 22 November 2026: "check the web Studio for cut off text"). A menu
   taller than the room under its pill stops at the frame's foot and scrolls
   inside itself; one that fits is left as it is. Escape closes it, as it
   closes the Studio's other menus (the floor menu didn't). */
function useClampedMenu(open: boolean, setOpen: (open: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const place = () => {
      // measure from the centred position at its full height, then correct
      el.style.setProperty("--ds-menu-nudge", "0px");
      el.style.maxHeight = "";
      el.style.overflowY = "";
      const frame = el.closest(".dstudio")?.getBoundingClientRect();
      if (!frame) return;
      const r = el.getBoundingClientRect();
      const over = r.right - (frame.right - MENU_EDGE_GAP);
      const under = frame.left + MENU_EDGE_GAP - r.left;
      const nudge = over > 0 ? -over : under > 0 ? under : 0;
      el.style.setProperty("--ds-menu-nudge", `${Math.round(nudge)}px`);
      const room = Math.floor(Math.min(frame.bottom, window.innerHeight) - MENU_EDGE_GAP - r.top);
      if (r.height > room) {
        el.style.maxHeight = `${Math.max(MENU_MIN_ROOM, room)}px`;
        el.style.overflowY = "auto";
      }
    };
    place();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("resize", place);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, setOpen]);
  return ref;
}

/* Floor ▾ · Calibrate · View · Simulate — relocated from the old strip above
   the canvas onto the topbar line. Everything they drive lives at the Editor
   level; only the popover-open state is local here. */
/* PLAN OR 3D (Isaac, 20 October 2026: "a button on design"; the board
   https://claude.ai/artifact/VWq6nGGGaCPxCuRnReyCyX, option B). The canvas
   and the 3D view are two views of one design, so the switch is a tray of
   two at the head of the canvas controls. */
function PlanOr3D({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="ds-viewtray" role="group" aria-label="View">
      <button type="button" aria-pressed={!on} onClick={() => onChange(false)}>
        Plan
      </button>
      <button type="button" aria-pressed={on} onClick={() => onChange(true)}>
        3D
      </button>
    </div>
  );
}

/* What the 3D view shows, where the canvas controls stand on the plan: every
   floor or one, the floors lifted apart, the labels. Read the plans, while
   Tiff hasn't, draws the whole house rather than the zones alone. */
function ThreeDControls({
  scene,
  look,
  onLook,
  plans,
  reading,
  onReadPlans,
}: {
  scene: Scene3D;
  look: Look3D;
  onLook: (l: Look3D) => void;
  /** the design has plans for Tiff to read */
  plans: boolean;
  /** she is reading them now */
  reading: boolean;
  onReadPlans: () => void;
}) {
  /* the plans, or the roof off the set, not read yet */
  const unread = plans && (!scene.floors.some((f) => f.read) || !scene.roofRead);
  return (
    <div className="ds-canvas-toggles">
      {scene.roofs.length > 0 && (
        <div className="ds-viewtray" role="group" aria-label="Layers">
          {(["roof", "framing", "inside"] as const).map((l) => (
            <button key={l} type="button" aria-pressed={look.layer === l} onClick={() => onLook({ ...look, layer: l })}>
              {l === "roof" ? "Roof" : l === "framing" ? "Framing" : "Inside"}
            </button>
          ))}
        </div>
      )}
      {/* the floors and Lift apart are on the picture's top right, so the design's name keeps its room (Isaac, 8 November 2026) */}
      {unread && (
        <Button size={32} disabled={reading} onClick={onReadPlans}>
          {reading ? "Tiff is reading the plans" : "Read the plans"}
        </Button>
      )}
    </div>
  );
}

function CanvasControls({
  floors,
  buildings,
  onAddBuilding,
  floor,
  onFloor,
  onAddFloor,
  onDeleteFloor,
  onFloorHeight,
  spaces,
  onAddSpace,
  onRemoveSpace,
  onSpaceHeight,
  onPickSpace,
  tool,
  onTool,
  next,
  onNext,
  layers,
  onLayers,
  grayscale,
  onGrayscale,
  labelBacks,
  onLabelBacks,
  legendOpen,
  onLegend,
  simFlag,
  simOn,
  onToggleSim,
  onSetup,
  onFullscreen,
  fullscreen,
}: {
  /** the next flow: Scale and north opens in the right column, from View */
  onSetup?: () => void;
  /** the next flow: fullscreen, from View */
  onFullscreen?: () => void;
  fullscreen?: boolean;
  floors: DesignDocument["floors"];
  /** the buildings other than the house (buildings.ts): the floor menu holds each over its floors */
  buildings?: DesignDocument["buildings"];
  /** Add a building, under the floors */
  onAddBuilding?: () => void;
  floor: DesignDocument["floors"][number];
  onFloor: (id: string) => void;
  onAddFloor: () => void;
  onDeleteFloor: (id: string) => void;
  /** a floor's storey height, metres (null = the default) */
  onFloorHeight: (id: string, m: number | null) => void;
  /** the design, for its subfloor and roof space (floor-spaces.ts); absent = none offered */
  spaces?: Pick<DesignDocument, "floors" | "reading">;
  onAddSpace?: (kind: SpaceKind) => void;
  onRemoveSpace?: (kind: SpaceKind) => void;
  /** its height in mm, null = not known; `typed` once the box is left */
  onSpaceHeight?: (kind: SpaceKind, mm: number | null, typed: boolean) => void;
  onPickSpace?: (kind: SpaceKind) => void;
  tool: CanvasTool;
  onTool: (t: CanvasTool) => void;
  /** the flow's first unmet requirement — the chip rides this row now, in
      line with the floor/Calibrate/View pills (the bench keeps the verbs) */
  next: NextMove | null;
  onNext: () => void;
  layers: LayerFlags;
  onLayers: (l: LayerFlags) => void;
  grayscale: boolean;
  onGrayscale: (v: boolean) => void;
  labelBacks: boolean;
  onLabelBacks: (v: boolean) => void;
  legendOpen: boolean;
  onLegend: (v: boolean) => void;
  /** dev flag — the Simulate pill only renders when it's on */
  simFlag: boolean;
  simOn: boolean;
  onToggleSim: () => void;
}) {
  /* Both of these are GLOBAL machine settings, read straight from their own
     stores rather than threaded down: nothing above this owns them. */
  const wheelMode = useWheelMode();
  const hintsOn = useHintsOn();
  const pipeUnits = usePipeUnits();
  /* the house's floors, then each building's, each lowest first; a heading over each building's first */
  const grouped = !!buildings?.length;
  const views = buildingsOf({ floors, objects: [], buildings });
  const sorted = views.flatMap((v) => v.floors);
  const houseFloors = views[0].floors;
  const headOf = new Map(grouped ? views.filter((v) => v.floors.length).map((v) => [v.floors[0].id, { name: v.name, note: v.building ? levelWords(v.building.floorMm) : "" }]) : []);
  // two-step delete of a floor — armed per floor id so switching floors
  // mid-arm can't delete the wrong one
  const [armedDelFloor, setArmedDelFloor] = useState<string | null>(null);
  const [layersOpen, setLayersOpen] = useState(false);
  const [calibOpen, setCalibOpen] = useState(false);
  const [floorMenuOpen, setFloorMenuOpen] = useState(false);
  const floorMenuRef = useClampedMenu(floorMenuOpen, setFloorMenuOpen);
  const calibMenuRef = useClampedMenu(calibOpen, setCalibOpen);
  const viewMenuRef = useClampedMenu(layersOpen, setLayersOpen);
  /* a subfloor or roof space in the floor menu: picked from its name, its
     height typed in metres as a floor's is, taken off with its x */
  const spaceRow = (kind: SpaceKind) => {
    const at = spaces ? spaceOf(spaces, kind) : null;
    if (!at) return null;
    const armKey = `space:${kind}`;
    const name = SPACE_NAME[kind];
    return (
      <div className="ds-floor-row space">
        <button
          className="ds-floor-pick"
          onClick={() => {
            onPickSpace?.(kind);
            setFloorMenuOpen(false);
          }}
        >
          <span className="lvl">{SPACE_LEVEL[kind]}</span>
          <span className="nm">{name}</span>
        </button>
        <label className="ds-floor-hgt">
          <input
            type="number"
            min={0.1}
            max={20}
            step={0.1}
            value={at.space.heightMm == null ? "" : at.space.heightMm / 1000}
            aria-label={`${name} height, metres`}
            onChange={(e) => onSpaceHeight?.(kind, metresToMm(e.target.value), false)}
            onBlur={(e) => onSpaceHeight?.(kind, metresToMm(e.target.value), true)}
          />
          <span>m</span>
        </label>
        {armedDelFloor === armKey ? (
          <span className="ds-floor-confirm">
            <button
              className="yes"
              onClick={() => {
                onRemoveSpace?.(kind);
                setArmedDelFloor(null);
              }}
            >
              Delete?
            </button>
            <button className="no" onClick={() => setArmedDelFloor(null)} aria-label="Cancel delete">
              <Icon name="x" size={12} />
            </button>
          </span>
        ) : (
          <button className="ds-floor-x" onClick={() => setArmedDelFloor(armKey)} aria-label={`Delete ${name.toLowerCase()}`}>
            <Icon name="x" size={12} />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="ds-canvas-toggles">
      {/* Floor dropdown — current level + a menu of all floors (each with a
          red-on-hover delete x behind an "Are you sure?" confirm) + Add floor */}
      <div className="ds-layers-wrap ds-floor-wrap">
        <button
          className={`ds-floor-trigger${floorMenuOpen ? " on" : ""}`}
          onClick={() => {
            setArmedDelFloor(null);
            setCalibOpen(false);
            setLayersOpen(false);
            setFloorMenuOpen((v) => !v);
          }}
        >
          <Icon name="layers" size={13} />
          {floorWord({ floors, buildings }, floor)}
          <Icon name="chevD" size={12} />
        </button>
        {floorMenuOpen && (
          <div className={`ds-layers-menu ds-floor-menu${grouped ? " grouped" : ""}`} role="menu" ref={floorMenuRef}>
            {/* EACH BUILDING OVER ITS FLOORS (the building mock, board 3): its
                name and where it sits against the house, then its floors */}
            {sorted.map((f) => (
              <Fragment key={f.id}>
              {grouped && headOf.get(f.id) && (
                <p className="ds-floor-bldg">
                  <b>{headOf.get(f.id)!.name}</b>
                  {headOf.get(f.id)!.note ? <span>{headOf.get(f.id)!.note}</span> : null}
                </p>
              )}
              {/* the subfloor rides under the house's lowest floor, the roof space over its top one */}
              {f.id === houseFloors[0]?.id && spaces && spaceRow("under")}
              <div className={`ds-floor-row${f.id === floor.id ? " on" : ""}`}>
                <button
                  className="ds-floor-pick"
                  onClick={() => {
                    onFloor(f.id);
                    setFloorMenuOpen(false);
                  }}
                >
                  <span className="lvl">{formatLevel(f.level)}</span>
                  <span className="nm">{floorRowName({ buildings }, f)}</span>
                </button>
                {/* its height, floor to the floor above: a riser up from it
                    is this tall, and the VRF lift limits stack the floors by
                    it (graph.ts) */}
                {sorted.length > 1 && (
                  <label className="ds-floor-hgt">
                    <input
                      type="number"
                      min={1}
                      max={20}
                      step={0.1}
                      value={f.heightM ?? ""}
                      placeholder={String(DEFAULT_FLOOR_HEIGHT_M)}
                      aria-label={`${floorDisplayName(f)} height, floor to the floor above, metres`}
                      onChange={(e) => onFloorHeight(f.id, e.target.value === "" ? null : Number(e.target.value))}
                    />
                    <span>m</span>
                  </label>
                )}
                {armedDelFloor === f.id ? (
                  <span className="ds-floor-confirm">
                    <button
                      className="yes"
                      onClick={() => {
                        onDeleteFloor(f.id);
                        setArmedDelFloor(null);
                      }}
                    >
                      Delete?
                    </button>
                    <button
                      className="no"
                      onClick={() => setArmedDelFloor(null)}
                      aria-label="Cancel delete"
                    >
                      <Icon name="x" size={12} />
                    </button>
                  </span>
                ) : (
                  sorted.length > 1 && (
                    <button
                      className="ds-floor-x"
                      onClick={() => setArmedDelFloor(f.id)}
                      aria-label={`Delete ${floorDisplayName(f)}`}
                    >
                      <Icon name="x" size={12} />
                    </button>
                  )
                )}
              </div>
              {f.id === houseFloors.at(-1)?.id && spaces && spaceRow("over")}
              </Fragment>
            ))}
            <button
              className="ds-floor-add"
              onClick={() => {
                onAddFloor();
                setFloorMenuOpen(false);
              }}
            >
              <Icon name="plus" size={13} />
Add floor
            </button>
            {onAddBuilding && (
              <button
                className="ds-floor-add"
                onClick={() => {
                  onAddBuilding();
                  setFloorMenuOpen(false);
                }}
              >
                <Icon name="plus" size={13} />
                Add a building
              </button>
            )}
            {spaces &&
              (["under", "over"] as const).map(
                (kind) =>
                  canAdd(spaces, kind) && (
                    <Fragment key={kind}>
                    {kind === "under" && mentionWords(spaces) && <p className="ds-floor-said">{mentionWords(spaces)}</p>}
                    <button
                      className="ds-floor-add"
                      onClick={() => {
                        onAddSpace?.(kind);
                        setFloorMenuOpen(false);
                      }}
                    >
                      <Icon name="plus" size={13} />
                      {kind === "under" ? "Add subfloor" : "Add roof space"}
                    </button>
                    </Fragment>
                  )
              )}
          </div>
        )}
      </div>
      {/* Calibrate — one pill folding scale + north: orange until both are
          set, green when complete; the popover edits either */}
      {!onSetup && (
      <div className="ds-layers-wrap">
        <button
          className={`ds-calib-pill${
            floor.scaleMmPerUnit != null && floor.northPos ? " done" : ""
          }${
            calibOpen ||
            tool === "calibrate" ||
            tool === "measure" ||
            tool === "set-north" ||
            tool === "crop" ||
            tool === "split" ||
            tool === "arrange"
              ? " on"
              : ""
          }`}
          onClick={() => {
            setFloorMenuOpen(false);
            setLayersOpen(false);
            setCalibOpen((v) => !v);
          }}
        >
          <Icon name="ruler" size={13} />
          <span className="ds-ctl-word">
            {floor.scaleMmPerUnit != null && floor.northPos ? "Calibrated" : "Calibrate"}
          </span>
          <Icon name="chevD" size={12} />
        </button>
        {calibOpen && (
          /* Two groups, captioned like the View menu: the calibration pair
             report a VALUE (or "Not set"), the plan tools are plain actions.
             They used to share one column, so "10.0 mm/px" and "Trim the
             plan" — a measurement and a description — read as the same kind
             of thing. Rows are .ds-calib-item, not .ds-calib-row: that name
             belongs to the on-canvas scale widget too, and its margin was
             bleeding 10px under every row in here. */
          <div className="ds-layers-menu ds-calib-menu" role="menu" ref={calibMenuRef}>
            <div className="ds-view-grp">Calibration</div>
            <button
              className="ds-calib-item"
              onClick={() => {
                onTool("calibrate");
                setCalibOpen(false);
              }}
            >
              <Icon name="ruler" size={13} />
              <span className="k">Scale</span>
              <span className={`v${floor.scaleMmPerUnit == null ? " unset" : ""}`}>
                {floor.scaleMmPerUnit != null
                  ? `${floor.scaleMmPerUnit.toFixed(1)} mm/px`
                  : "Not set"}
              </span>
            </button>
            <button
              className="ds-calib-item"
              onClick={() => {
                onTool("set-north");
                setCalibOpen(false);
              }}
            >
              <Icon name="compass" size={13} />
              <span className="k">North</span>
              <span className={`v${floor.northPos ? "" : " unset"}`}>
                {floor.northPos ? `${Math.round(floor.northDeg ?? 0)}°` : "Not set"}
              </span>
            </button>
            {/* A quick check on anything the drawing doesn't dimension. It's
                a READING, not a setting — it makes no mark and saves nothing —
                but it belongs with the measuring tools, and it can't say
                anything until the scale is set. */}
            <button
              className={`ds-calib-item${tool === "measure" ? " on" : ""}`}
              disabled={floor.scaleMmPerUnit == null}
              onClick={() => {
                onTool("measure");
                setCalibOpen(false);
              }}
            >
              <Icon name="ruler" size={13} />
              <span className="k">Tape measure</span>
              {floor.scaleMmPerUnit == null ? (
                <span className="v unset">Needs scale</span>
              ) : (
                <span className="v kbd">K</span>
              )}
            </button>
            {/* plan-prep tools relocated out of the drawing rail. Both act on
                the plan SHEETS, so a blank grid greys them and says why in
                place — armed over nothing they just went silent. */}
            <div className="ds-view-sep" />
            <div className="ds-view-grp">Plan</div>
            <button
              className={`ds-calib-item${tool === "crop" ? " on" : ""}`}
              disabled={floor.plans.length === 0}
              onClick={() => {
                onTool("crop");
                setCalibOpen(false);
              }}
            >
              <Icon name="maximize" size={13} />
              <span className="k">Crop</span>
              {floor.plans.length === 0 ? (
                <span className="v unset">No plan</span>
              ) : (
                <span className="v kbd">X</span>
              )}
            </button>
            <button
              className={`ds-calib-item${tool === "arrange" ? " on" : ""}`}
              disabled={floor.plans.length === 0}
              onClick={() => {
                onTool("arrange");
                setCalibOpen(false);
              }}
            >
              <Icon name="hand" size={13} />
              <span className="k">Move plans</span>
              {floor.plans.length === 0 ? (
                <span className="v unset">No plan</span>
              ) : (
                <span className="v kbd">M</span>
              )}
            </button>
          </div>
        )}
      </div>
      )}
      {/* View — one pill folding Layers, B&W and Legend into a popover */}
      <div className="ds-layers-wrap">
        <button
          className={`ds-ctl-btn${layersOpen ? " on" : ""}`}
          onClick={() => {
            setFloorMenuOpen(false);
            setCalibOpen(false);
            setLayersOpen((v) => !v);
          }}
        >
          <Icon name="layers" size={14} />
          <span className="ds-ctl-word">View</span>
        </button>
        {layersOpen && (
          <div className="ds-layers-menu ds-view-menu" role="menu" ref={viewMenuRef}>
            {onSetup && (
              <>
                <button
                  className="ds-calib-item"
                  onClick={() => {
                    setLayersOpen(false);
                    onSetup();
                  }}
                >
                  <Icon name="ruler" size={13} />
                  <span className="k">Scale and north</span>
                  <span className={`v${floor.scaleMmPerUnit == null ? " unset" : ""}`}>{floor.scaleMmPerUnit != null ? "Set" : "Not set"}</span>
                </button>
                {simFlag && (
                  <button
                    className="ds-calib-item"
                    onClick={() => {
                      setLayersOpen(false);
                      onToggleSim();
                    }}
                  >
                    <Icon name="zap" size={13} />
                    <span className="k">{simOn ? "Exit simulate" : "Simulate"}</span>
                  </button>
                )}
                {onFullscreen && (
                  <button
                    className="ds-calib-item"
                    onClick={() => {
                      setLayersOpen(false);
                      onFullscreen();
                    }}
                  >
                    <Icon name="maximize" size={13} />
                    <span className="k">{fullscreen ? "Exit fullscreen" : "Fullscreen"}</span>
                  </button>
                )}
                <div className="ds-view-sep" />
              </>
            )}
            <div className="ds-view-grp">Layers</div>
            {(Object.keys(LAYER_LABELS) as (keyof LayerFlags)[]).map((k) => (
              <label key={k} className="ds-layer-row">
                <input
                  type="checkbox"
                  checked={layers[k]}
                  onChange={(e) => onLayers({ ...layers, [k]: e.target.checked })}
                />
                <span>{LAYER_LABELS[k]}</span>
              </label>
            ))}
            <div className="ds-view-sep" />
            <div className="ds-view-grp">Display</div>
            <label className="ds-layer-row">
              <input
                type="checkbox"
                checked={grayscale}
                onChange={(e) => onGrayscale(e.target.checked)}
              />
              <span>Black &amp; white</span>
            </label>
            {/* the plan's words on a white card, to read over a busy
                uploaded drawing; kept with the design, so the PDF has it too */}
            <label className="ds-layer-row">
              <input
                type="checkbox"
                checked={labelBacks}
                onChange={(e) => onLabelBacks(e.target.checked)}
              />
              <span>Label backing</span>
            </label>
            <label className="ds-layer-row">
              <input
                type="checkbox"
                checked={legendOpen}
                onChange={(e) => onLegend(e.target.checked)}
              />
              <span>Show legend</span>
            </label>
            {/* The canvas's own guidance, and it sits with Show legend because
                it is the same kind of thing: a piece of the drawing surface you
                either want on screen or don't. It used to be a lone info glyph
                on the zoom strip, reported as doing nothing — accurately, since
                its only feedback is a window that exists just while a tool is
                armed, and with Select active pressing it changes nothing. */}
            <label className="ds-layer-row">
              <input
                type="checkbox"
                checked={hintsOn}
                onChange={(e) => setHintsOn(e.target.checked)}
              />
              <span>Show tool hints</span>
            </label>
            <div className="ds-view-sep" />
            {/* how a VRF's sizes read on the plan, the joints and the
                schematic: inches by default, copper is sold in inches */}
            <div className="ds-view-grp">Pipe sizes</div>
            {(
              [
                ["in", "Inches"],
                ["mm", "Millimetres"],
              ] as const
            ).map(([u, label]) => (
              <label key={u} className="ds-layer-row">
                <input
                  type="radio"
                  name="ds-pipe-units"
                  checked={pipeUnits === u}
                  onChange={() => setPipeUnits(u)}
                />
                <span>{label}</span>
              </label>
            ))}
            <div className="ds-view-sep" />
            {/* WHAT A BARE SCROLL DOES, IN WORDS. Reading the device off the
                wheel event was tried twice and wrong twice on Isaac's own
                hardware, so the canvas asks instead — but the asking was a pair
                of 28px icons whose "zooms" half was an EXPAND mark two buttons
                from Fit, and it was never found. Named as OUTCOMES rather than
                as devices, so neither line needs a caption explaining it. */}
            <div className="ds-view-grp">Scrolling</div>
            {SCROLL_CHOICES.map((c) => (
              <label key={c.mode} className="ds-layer-row">
                <input
                  type="radio"
                  name="ds-wheel-mode"
                  checked={wheelMode === c.mode}
                  onChange={() => setWheelMode(c.mode)}
                />
                <span>
                  {c.label}
                  {/* built as one string rather than JSX text, because a
                      literal dash sitting next to an expression is where this
                      file has lost a space before */}
                  <span className="ds-layer-for">{` — ${c.device}`}</span>
                </span>
              </label>
            ))}
          </div>
        )}
      </div>
      {simFlag && !onSetup && (
        <button
          className={`ds-ctl-btn ds-sim-go${simOn ? " on" : ""}`}
          onClick={onToggleSim}
        >
          <span className="ds-sim-play" aria-hidden>
            {simOn ? "■" : "▶"}
          </span>
          <span className="ds-ctl-word">{simOn ? "Exit sim" : "Simulate"}</span>
        </button>
      )}
      {next && (
        <button className="ds-nextchip" onClick={onNext}>
          <span className="ds-nextdot" aria-hidden="true" />
          {`Next: ${next.label}`}
        </button>
      )}
    </div>
  );
}

/** the room's screen of the column: where it came from, and the moves off it */
function RoomScreen({
  doc,
  pack,
  room,
  fromAir,
  mutate,
  onSelect,
  onSystem,
  onSystemOpen,
  onRemark,
  onBuilder,
  onMoveZone,
  onRemoveZone,
  onClaimZone,
  onSplit,
}: {
  doc: DesignDocument;
  pack: DataPack | null;
  room: DesignObject;
  fromAir: boolean;
  mutate: (fn: (d: DesignDocument) => DesignDocument) => void;
  onSelect: (id: string | null) => void;
  onSystem: (id: string | null) => void;
  onSystemOpen: (open: boolean) => void;
  onRemark: (id: string | null) => void;
  onBuilder: (b: { focus: null; systemId: string; zoneId: string }) => void;
  onMoveZone: (zoneId: string, from: string, to: string) => void;
  onRemoveZone: (zoneId: string, from: string) => void;
  onClaimZone: (zoneId: string, to: string) => void;
  onSplit: (zoneId: string) => void;
}) {
  const owner = doc.systems.find((x) => zoneIdsOf(x).includes(room.id));
  return (
    <RoomPanel
      back={fromAir ? "Air" : (owner?.name ?? "Systems")}
      onBack={() => {
        onSelect(null);
        if (owner && !fromAir) {
          onSystem(owner.id);
          onSystemOpen(true);
        }
      }}
      onMove={(from, to) => onMoveZone(room.id, from, to)}
      onTakeOff={(from) => onRemoveZone(room.id, from)}
      onAddTo={(to) => onClaimZone(room.id, to)}
      doc={doc}
      roomId={room.id}
      onMutate={mutate}
      onMarkWalls={() => onRemark(room.id)}
      onEditSystem={(systemId) => {
        onSystem(systemId);
        onBuilder({ focus: null, systemId, zoneId: room.id });
      }}
      onDelete={() => {
        const id = room.id;
        onSelect(null);
        mutate((d) => deleteZone(d, pack, id));
      }}
      onSplit={partsOf(room).length > 1 ? undefined : () => onSplit(room.id)}
      onLeaveOut={
        canLeaveOut(doc, room.id)
          ? () => {
              const id = room.id;
              onSelect(null);
              mutate((d) => leaveOut(d, [id]));
            }
          : undefined
      }
    />
  );
}

function DesignPanel({
  doc,
  scene3d,
  look3d,
  onLook3d,
  activeFloorId,
  onAddFloor,
  onGoPlans,
  tool,
  onTool,
  airGate,
  paletteOpen,
  onPalette,
  airComp,
  onArmComponent,
  onAirStream,
  onAirPatch,
  onComponentPlaced,
  selectedId,
  pickedSpace = null,
  onPickSpace,
  onSelect,
  onMutate,
  planImages,
  pack,
  activeSystemId,
  placing,
  placingKw,
  roomFits,
  onPlaced,
  onCutZone,
  onRoomCreated,
  onOpenRoom,
  remarkRoomId,
  onRemarkConsumed,
  reshapeRoomId,
  onReshapeConsumed,
  undo,
  redo,
  hist,
  layers,
  grayscale,
  legendOpen,
  onLegend,
  onCalibrated,
  onClaimToggle,
  found,
  onFound,
  picked,
  onPickMore,
  airOverlay,
  airArm,
  airSlot,
  airBack,
  planTop,
}: {
  /** the next flow: the plan's own view (Plan or 3D, the floor, View), a pill
      at its top left as the tools are at its foot */
  planTop?: ReactNode;
  /** the next flow: the column's slot the Air screen is drawn into, and the
      name of the screen it covers */
  airSlot?: HTMLDivElement | null;
  airBack?: string;
  /** the next flow: the Air screen's figures, over the plan */
  airOverlay?: { id: string; at: { x: number; y: number }; text: string; fast: boolean }[] | null;
  /** counts the Air screen's Add a grille */
  airArm?: number;
  doc: DesignDocument;
  /** the design in 3D, when the top bar's switch says 3D; the canvas otherwise */
  scene3d: Scene3D | null;
  look3d: Look3D;
  onLook3d: (l: Look3D) => void;
  activeFloorId: string | null;
  onAddFloor: () => void;
  onGoPlans: () => void;
  tool: CanvasTool;
  onTool: (t: CanvasTool) => void;
  /** spec-§2 air-tool gate (rooms + air-capable AHU) + the AHU's pack row */
  airGate: { ok: boolean; reason: string; row: IndoorUnit | null };
  paletteOpen: boolean;
  onPalette: (open: boolean) => void;
  airComp: ArmedComponent | null;
  onArmComponent: (kind: AirComponentKind) => void;
  onAirStream: (s: "supply" | "return") => void;
  onAirPatch: (patch: Partial<ArmedComponent>) => void;
  onComponentPlaced: () => void;
  selectedId: string | null;
  /** the subfloor or roof space picked on the plan (floor-spaces.ts) */
  pickedSpace?: SpaceKind | null;
  onPickSpace?: (kind: SpaceKind) => void;
  onSelect: (id: string | null) => void;
  onMutate: (fn: (d: DesignDocument) => DesignDocument) => void;
  planImages: PlanImages;
  pack: DataPack | null;
  activeSystemId: string | null;
  /** the room-shape pill is up (raised by "Draw a room" / "Add room") */
  placing: PlacingUnit | null;
  /** armed pairing's capacity — the canvas tints rooms against their loads */
  placingKw: number | null;
  /** rooms whose placed unit missed their load (persists on the label) */
  roomFits: Record<string, "oversized" | "undersized">;
  onPlaced: () => void;
  onCutZone: (a: Point, b: Point) => string | null;
  onRoomCreated: (id: string) => void;
  /** double-click a room on the plan → open it */
  onOpenRoom: (id: string) => void;
  remarkRoomId: string | null;
  onRemarkConsumed: () => void;
  reshapeRoomId: string | null;
  onReshapeConsumed: () => void;
  /** undo/redo — rendered as tools at the bottom of the rail */
  undo: () => void;
  redo: () => void;
  hist: { undo: boolean; redo: boolean };
  layers: LayerFlags;
  grayscale: boolean;
  legendOpen: boolean;
  onLegend: (v: boolean) => void;
  onCalibrated: () => void;
  /** claim mode (the zones flow): a zone clicked while the claim tool is up */
  onClaimToggle?: (roomId: string) => void;
  /** the next flow: Tiff's rooms not on the plan, and the rooms picked to join */
  found?: Suggestion[];
  onFound?: (key: string, more: boolean) => void;
  picked?: readonly string[];
  onPickMore?: (roomId: string) => void;
}) {
  const flow = useStudioFlow();
  const floor = doc.floors.find((f) => f.id === activeFloorId) ?? null;
  /* the subfloor or roof space hung off this floor, outlined on its plan */
  const spacesHere = useMemo(() => {
    if (!floor) return [];
    return (["under", "over"] as const).flatMap((kind) => {
      const space = floor[kind];
      if (!space || spaceOf(doc, kind)?.floor.id !== floor.id) return [];
      const pts = outlineOf(doc, floor, space);
      if (!pts) return [];
      const label = space.heightMm ? `${SPACE_NAME[kind]}, ${space.heightMm} mm` : SPACE_NAME[kind];
      return [{ kind, pts, label, picked: pickedSpace === kind }];
    });
  }, [doc, floor, pickedSpace]);
  /* a room or unit tapped in the 3D: its load and what covers it, or what the unit is */
  const about3d = useCallback(
    (p: Pick3D): About3D => {
      const kw = (v: number) => `${v.toFixed(1)} kW`;
      if ("unitId" in p) {
        const o = doc.objects.find((x) => x.id === p.unitId);
        if (!o) return null;
        const sys = doc.systems.find((x) => x.id === o.systemId);
        return { title: typeof o.props.model === "string" && o.props.model ? o.props.model : "A unit not chosen yet", lines: sys ? [sys.name] : [] };
      }
      const room = roomAtPoint(doc.objects, p.floorId, p.at);
      if (!room) return null;
      const cov = roomCoverage(doc, pack, room, doc.settings.sizingBasis);
      const lines = [cov.loadKw == null ? "Load not measured" : `Load ${kw(cov.loadKw)}`];
      for (const c of cov.contributors) lines.push(`${c.model}, ${kw(c.kw)}`);
      if (!cov.contributors.length) lines.push("Nothing covers it yet");
      else if (cov.pct != null) lines.push(`Covered ${cov.pct}%`);
      return { title: typeof room.props.name === "string" && room.props.name ? room.props.name : "Room", lines };
    },
    [doc, pack],
  );
  const [zoomApi, setZoomApi] = useState<ZoomApi | null>(null);
  const [zoomPct, setZoomPct] = useState(100);
  /* the next flow: How to design, open from Help at the plan's foot */
  const [helpOpen, setHelpOpen] = useState(false);
  /* the next flow: the sheet's unit, to say when words have stopped
     following the plan in (figure-bounds.ts canvasUnit) */
  const next = useStudioFlow() === "next";
  const paperU = next && floor ? sheetUnitOf(doc, floor) : null;
  /* the next flow's bench floats over the plan's foot: how much of it, so
     the canvas frames above it, as Fit does on a 13-inch screen */
  const [bench, setBench] = useState<HTMLDivElement | null>(null);
  const [canvasBody, setCanvasBody] = useState<HTMLDivElement | null>(null);
  const [benchFoot, setBenchFoot] = useState(0);
  useEffect(() => {
    if (!next || !bench || !canvasBody || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const t = bench.getBoundingClientRect();
      const b = canvasBody.getBoundingClientRect();
      setBenchFoot(t.top > b.top && t.top < b.bottom ? Math.round(b.bottom - t.top) : 0);
    });
    ro.observe(bench);
    ro.observe(canvasBody);
    return () => ro.disconnect();
  }, [next, bench, canvasBody]);
  const wheelMode = useWheelMode();
  /* the Draw flyout's armed options (pipe form, drain size, cable kind) —
     view state: what the NEXT line is, never what a drawn one was */
  const [draw, setDraw] = useState<DrawOptions>(DEFAULT_DRAW);
  /* the next flow's Air bar: what goes down next on the air side, kept
     between arms so a kind picked again comes up as it was left; the bench
     button arms none of it (bug 158) */
  const [air, setAir] = useState<AirState>(DEFAULT_AIR);
  const armAirRef = useRef<(a: AirState) => void>(() => {});
  const airRef = useRef(air);
  const armAir = (a: AirState) => {
    setAir(a);
    if (a.kind === "duct" || a.kind === "flex") {
      setDraw((d) => ({ ...d, ductStream: a.stream, ductMm: a.ductMm, ductForm: a.kind === "flex" ? "flex" : "rigid" }));
      onTool("duct");
    } else if (a.kind === "arrow") {
      setDraw((d) => ({ ...d, airStream: a.stream }));
      onTool("airflow");
    } else if (a.kind === "sensor" || a.kind === "controller") {
      onArmComponent(a.kind === "sensor" ? "zone-sensor" : "wall-controller");
    } else {
      onArmComponent("grille");
      onAirPatch({
        stream: a.stream,
        size: a.size,
        style: a.stream === "supply" ? a.style : null,
        mount: a.mount,
        supplyMm: a.both ? halfOf(a.size.wMm) : null,
      });
    }
  };
  useEffect(() => {
    armAirRef.current = armAir;
    airRef.current = air;
  });
  const airOn = next && (tool === "duct" || tool === "airflow" || tool === "component");
  /* Air opens with nothing armed, the component tool with no component:
     nothing follows the pointer and a click puts nothing down until a kind
     is picked on the Air screen (bug 158, Isaac, 8 December 2026: "air tool
     arms mouse straightaway") */
  const airArmed = tool === "duct" || tool === "airflow" || airComp != null;
  /* the Air screen asked for a grille: the bar comes up on Grille */
  const armedFor = useRef(airArm ?? 0);
  useEffect(() => {
    if ((airArm ?? 0) === armedFor.current) return;
    armedFor.current = airArm ?? 0;
    armAirRef.current({ ...airRef.current, kind: "grille" });
  }, [airArm]);
  /* The armed note ink — "what I am marking up in right now". Not on the
     design (every note keeps its own colour once drawn) but not component
     state either: it used to be, and it died on every reload AND was deaf to
     the swatch row inside an open note, which is where the colour is actually
     chosen. See note-ink.ts. */
  const noteInk = useArmedInk();
  /* pairing line sizes per system — what a drawn pipe autosizes its label to
     (per-run props override in the object card) */
  const runSizes = useMemo(() => {
    const m = new Map<string, { liquidMm: number; gasMm: number }>();
    for (const s of doc.systems) {
      const sz = pairPipeSizes(doc, pack, s);
      if (sz) m.set(s.id, sz);
    }
    return m;
  }, [doc, pack]);

  /* pack-row resolver the canvas uses for plenum specs / air capability —
     keyed to unit data, never system type (ducted spec §11.1) */
  const iduSpec = useCallback(
    (model: string) => pack?.indoor_units.find((u) => u.model === model) ?? null,
    [pack]
  );
  /** its outdoor twin — the hover card names both sides of a system */
  const oduSpec = useCallback(
    (model: string) => pack?.outdoor_units.find((u) => u.model === model) ?? null,
    [pack]
  );

  if (!floor) {
    return (
      <div className="ds-canvas-well">
        <div className="ds-empty">
          <span className="ds-empty-ic">
            <Icon name="layers" size={22} />
          </span>
          <div className="ds-empty-t">No floors yet</div>
          {doc.meta.mode === "plan" ? (
            <>
              <div className="ds-empty-s">
                This design works on real drawings — upload your plans and pick
                the pages, then come back here to design on them.
              </div>
              <button className="ds-tbbtn" onClick={onGoPlans}>
                <Icon name="file" size={15} />
                Go to Plans
              </button>
            </>
          ) : (
            <>
              <div className="ds-empty-s">
                Add a blank floor to start sketching on the scaled grid.
              </div>
              <button className="ds-tbbtn" onClick={onAddFloor}>
                <Icon name="plus" size={15} />
                Add a blank floor
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  const componentBtn = (
    <button
      className={`ds-tool${tool === "component" ? " on" : ""}`}
      aria-label="Component"
      disabled={!airGate.ok}
      onClick={() => onPalette(!paletteOpen)}
    >
      <Icon name="box" size={15} />
      Component
    </button>
  );

  const toolButton = (t: (typeof CANVAS_TOOLS)[number]) => {
    const off = Boolean(t.needsSystem) && !activeSystemId;
    const b = (
      <button
        key={t.key}
        className={`ds-tool${tool === t.key ? " on" : ""}`}
        aria-label={t.label}
        disabled={off}
        onClick={() => onTool(t.key)}
      >
        <Icon name={t.icon as never} size={15} />
        {t.short}
      </button>
    );
    return off ? (
      <Tooltip key={t.key} label="Pick a system first">
        {b}
      </Tooltip>
    ) : (
      b
    );
  };

  if (scene3d)
    return (
      <div className="ds-design">
        <div className="ds-canvas-col">
          <div className="ds-canvas-body">
            {scene3d.floors.length ? (
              <View3D scene={scene3d} look={look3d} onLook={onLook3d} planUrl={(ref) => planImages.url(ref)} about={about3d} />
            ) : (
              <div className="ds3-empty">
                <p>Nothing to draw yet: a floor needs its scale, and zones or Tiff&rsquo;s reading of its plans.</p>
              </div>
            )}
          </div>
          {planTop ? (
            <div className="ds-plan-top" role="group" aria-label="The plan's view">
              {planTop}
            </div>
          ) : null}
          {next && <AskTiffPill />}
        </div>
      </div>
    );

  return (
    <div className="ds-design">
      <div className="ds-canvas-col">
        {planTop ? (
          <div className="ds-plan-top" role="group" aria-label="The plan's view">
            {planTop}
          </div>
        ) : null}
        <div className="ds-toolbar" role="toolbar" aria-label="Canvas tools" ref={setBench}>
          {/* The bench reads in workflow order: the two POINTER verbs
              (Select, Erase) together, then Zone, then the system verbs —
              with history at the far end. Erase sits beside Select because
              both act on what is already drawn rather than adding anything
              (Isaac, 2026-08-25). The separators alone carry the grouping —
              the uppercase titles went 2026-08-24. A system's units are
              placed from its card in the systems panel. */}
          {toolButton(tb("select"))}
          {toolButton(tb("erase"))}
          {!next && <span className="ds-tb-sep" aria-hidden="true" />}
          <RoomTool tool={tool} onTool={onTool} />
          {!next && <span className="ds-tb-sep" aria-hidden="true" />}
          <DrawTool
            tool={tool}
            onTool={onTool}
            draw={draw}
            onDraw={setDraw}
            disabled={!activeSystemId}
            air={!next}
          />
          {next ? (
            /* the next flow: everything on the air side behind one button,
               its choices in one bar over the plan */
            (() => {
              const b = (
                <button
                  className={`ds-tool${airOn ? " on" : ""}`}
                  aria-label="Air"
                  disabled={!activeSystemId}
                  onClick={() => onTool(airOn ? "select" : "component")}
                >
                  <Icon name="wind" size={15} />
                  Air
                </button>
              );
              return activeSystemId ? b : <Tooltip label="Pick a system first">{b}</Tooltip>;
            })()
          ) : (
            /* Air group (Stage 7): gates on rooms + an air-capable AHU (spec
               §2). Duct moved into the Draw flyout — it was a disabled button
               holding a whole verb's width on the bench, and the bar had
               started wrapping on a laptop. */
            <div className="ds-pal-wrap">
              {airGate.ok ? (
                componentBtn
              ) : (
                <Tooltip label={`${airGate.reason.charAt(0).toUpperCase()}${airGate.reason.slice(1)}`}>{componentBtn}</Tooltip>
              )}
              {paletteOpen && airGate.ok && (
                <ComponentPalette onPick={onArmComponent} onClose={() => onPalette(false)} />
              )}
            </div>
          )}
          {/* crop + move-plans live in the Calibrate dropdown now (plan-prep) */}
          {!next && <span className="ds-tb-sep" aria-hidden="true" />}
          {/* Note gets a group of its own, at the end, because it is the one
              verb that is not about the SYSTEM at all: it needs no system to
              arm and it never belongs to one. Last is also workflow order —
              you draw the design, then you write on it. */}
          <NoteTool tool={tool} onTool={onTool} ink={noteInk} onInk={setArmedInk} />
          {!next && (
            <>
              <div className="ds-tb-spring" />
              <Tooltip label="Undo, ⌘Z">
                <button className="ds-tool" onClick={undo} disabled={!hist.undo} aria-label="Undo">
                  <Icon name="rotate" size={15} />
                </button>
              </Tooltip>
              <Tooltip label="Redo, ⇧⌘Z">
                <button className="ds-tool flip" onClick={redo} disabled={!hist.redo} aria-label="Redo">
                  <Icon name="rotate" size={15} />
                </button>
              </Tooltip>
            </>
          )}
        </div>
        {/* the next flow: Help and history float at the plan's left corner,
            in words; Help opens How to design above them */}
        {next && (
          <div className="ds-plan-foot-left">
            <div className="ds-help-btn">
              <button type="button" aria-expanded={helpOpen} onClick={() => setHelpOpen((o) => !o)}>
                Help
              </button>
            </div>
            <div className="ds-history" role="group" aria-label="History">
              <button type="button" onClick={undo} disabled={!hist.undo}>Undo</button>
              <button type="button" onClick={redo} disabled={!hist.redo}>Redo</button>
            </div>
          </div>
        )}
        {next && helpOpen && <StudioHelp doc={doc} pack={pack} onClose={() => setHelpOpen(false)} />}
        <div className="ds-canvas-body" ref={setCanvasBody}>
          <StudioCanvas
            key={floor.id}
            doc={doc}
            floor={floor}
            tool={tool}
            selectedId={selectedId}
            worldOverlay={
              onPickSpace && spacesHere.length
                ? (zoom) => (
                    <FloorSpaceOverlay
                      spaces={spacesHere}
                      zoom={zoom}
                      active={tool === "select"}
                      onPick={onPickSpace}
                      onReshape={(kind, pts) => onMutate((d) => patchSpace(d, kind, { outline: pts }))}
                    />
                  )
                : undefined
            }
            onSelect={onSelect}
            onMutate={onMutate}
            onToolDone={() => onTool("select")}
            onCalibrated={onCalibrated}
            onZoomApi={setZoomApi}
            onZoomChange={setZoomPct}
            coveredFoot={next ? benchFoot : 0}
            planImages={planImages}
            sharedRefs={sharedPlanRefs(doc.floors, floor.id)}
            onSplitFloor={(sheetId, keep, other, place) => {
              // ids are minted here, not in the updater, which may run twice
              const newFloorId = newId("flr");
              const newSheetId = newId("sht");
              onMutate((d) =>
                splitFloorOffSheet(d, {
                  floorId: floor.id,
                  sheetId,
                  keep,
                  other,
                  place,
                  newFloorId,
                  newSheetId,
                })
              );
            }}
            activeSystemId={activeSystemId}
            placing={placing}
            placingKw={placingKw}
            roomFits={roomFits}
            onPlaced={onPlaced}
            onCutZone={onCutZone}
            component={airComp}
            onComponentPlaced={onComponentPlaced}
            iduSpec={iduSpec}
            pack={pack}
            oduSpec={oduSpec}
            onRoomCreated={onRoomCreated}
            onClaimToggle={onClaimToggle}
            deleteRoom={(d, id) => deleteZone(d, pack, id)}
            onOpenRoom={onOpenRoom}
            found={found}
            onFound={onFound}
            picked={picked}
            onPickMore={onPickMore}
            remarkRoomId={remarkRoomId}
            reshapeRoomId={reshapeRoomId}
            onReshapeConsumed={onReshapeConsumed}
            onRemarkConsumed={onRemarkConsumed}
            layers={layers}
            grayscale={grayscale}
            sim={null}
            draw={draw}
            armedInk={noteInk}
            runSizes={runSizes}
            wheelMode={wheelMode}
            airOverlay={airOverlay}
          />
        </div>
        {/* zoom floats over the canvas, bottom-right — its pre-strip home.
            The scroll toggle leads it: what the wheel does is a fact about
            THIS view, and it belongs where the view's other controls are. */}
        <div className="ds-zoomctl" role="group" aria-label="Zoom">
          <button aria-label="Zoom out" onClick={() => zoomApi?.zoomOut()}>
            −
          </button>
          <span className="ds-zoomval">{zoomPct}%</span>
          {paperU != null && pastPrint(paperU, zoomPct / 100) && <span className="ds-zoom-past">Past print size</span>}
          <button aria-label="Zoom in" onClick={() => zoomApi?.zoomIn()}>
            +
          </button>
          <button aria-label="Fit to content" onClick={() => zoomApi?.fit()}>
            Fit
          </button>
        </div>
        {next && <AskTiffPill />}
        {/* The zone-shape choice appears on the bench's Zone button, where
            the click landed. What the canvas says is the tool hint and the
            crosshair cursor. */}
        {/* options HUD — floating pill strip, top-centre over the canvas,
            while a tool with options is armed (Step 2: the plenum variant) */}
        {airOn &&
          airSlot &&
          createPortal(<AirScreen air={air} armed={airArmed} onAir={armAir} back={airBack ?? "Systems"} onBack={() => onTool("select")} />, airSlot)}
        {!next && tool === "component" && airComp?.kind === "grille" && (
          <GrilleHud
            stream={airComp.stream}
            size={airComp.size ?? GRILLE_SIZES[airComp.stream][0]}
            onStream={(st) => onAirPatch({ stream: st, size: GRILLE_SIZES[st][0] })}
            onSize={(size) => onAirPatch({ size })}
          />
        )}
        {/* the subfloor or roof space picked: where its outline comes from, and its height */}
        {tool === "select" &&
          pickedSpace &&
          (() => {
            const at = spaceOf(doc, pickedSpace);
            if (!at || at.floor.id !== floor.id) return null;
            const fromPlans = !!at.space.planOutline;
            const pts = outlineOf(doc, at.floor, at.space);
            return (
              <SpaceBar
                kind={pickedSpace}
                floorName={floorDisplayName(at.floor).toLowerCase()}
                fromPlans={fromPlans}
                areaM2={pts ? spaceAreaM2(pts, at.floor.scaleMmPerUnit) : null}
                byHand={at.space.outline != null}
                onFollow={() => onMutate((d) => patchSpace(d, pickedSpace, { outline: null }))}
                heightMm={at.space.heightMm}
                onHeight={(mm) => {
                  const patch = typedSpaceHeight(doc, pickedSpace, mm);
                  onMutate((d) => patchSpace(d, pickedSpace, patch));
                }}
                said={at.space.said}
              />
            );
          })()}
        {/* an outdoor unit on a design with a subfloor: outside, or in it */}
        {tool === "select" &&
          (() => {
            const u = doc.objects.find((o) => o.id === selectedId && o.type === "unit" && o.props.role === "odu" && o.floorId === floor.id);
            const sub = spaceOf(doc, "under");
            if (!u || !sub || sub.floor.id !== floor.id) return null;
            const row = pack?.outdoor_units.find((r) => r.model === u.props.model);
            return (
              <OutdoorWhereBar
                where={inSubfloor(u) ? "subfloor" : "outside"}
                onWhere={(w) => onMutate((d) => ({ ...d, objects: d.objects.map((o) => (o.id === u.id ? { ...o, plane: planeOfOutdoor(w) } : o)) }))}
                fit={fitWords("under", row?.height_mm ?? null, sub.space.heightMm)}
              />
            );
          })()}
        {/* the next flow: where a picked indoor unit sits */}
        {next && tool === "select" &&
          (() => {
            const u = doc.objects.find((o) => o.id === selectedId && o.type === "unit" && o.props.role !== "odu" && o.floorId === floor.id);
            if (!u) return null;
            const row = pack?.indoor_units.find((r) => r.model === u.props.model);
            const spaceMm = typeof u.props.spaceMm === "number" ? u.props.spaceMm : null;
            /* under the lowest floor with a subfloor, or in the ceiling of the top one with a roof space, it sits in that */
            const where = unitWhere(u, row?.form_factor);
            const holder = where === "under-floor" ? spaceOf(doc, "under") : where === "ceiling" ? spaceOf(doc, "over") : null;
            const inSpace =
              holder && holder.floor.id === floor.id
                ? fitWords(where === "under-floor" ? "under" : "over", row?.height_mm ?? null, holder.space.heightMm, HANGERS_MM)
                : null;
            const set = (patch: Partial<DesignObject>) =>
              onMutate((d) => ({ ...d, objects: d.objects.map((o) => (o.id === u.id ? { ...o, ...patch } : o)) }));
            return (
              <UnitWhereBar
                where={unitWhere(u, row?.form_factor)}
                onWhere={(w) => set({ plane: planeOfWhere(w) })}
                needMm={row?.height_mm ? underFloorFit(row.height_mm, 0).needMm : null}
                spaceMm={spaceMm}
                onSpace={(mm) => set({ props: { ...u.props, spaceMm: mm } })}
                inSpace={inSpace}
              />
            );
          })()}
        {/* the same bar for a grille picked on the plan: what it is and its
            size, changed in place */}
        {tool === "select" &&
          (() => {
            const g = doc.objects.find((o): o is Grille => o.id === selectedId && isGrille(o));
            if (!g) return null;
            const patch = (props: Partial<Grille["props"]>) =>
              onMutate((d) => ({
                ...d,
                objects: d.objects.map((o) => (o.id === g.id ? { ...o, props: { ...o.props, ...props } } : o)),
              }));
            if (next) {
              if (!airSlot) return null;
              /* the next flow: the Air screen's grille choices, for this one;
                 only what changed is written, so a grille placed before kinds
                 were offered keeps saying nothing it wasn't told */
              const size = grilleSize(g);
              const split = grilleSplit(g);
              const floorMm = floor.scaleMmPerUnit ?? 10;
              /* a combined face keeps its ducts on their sides as it changes */
              const patchSplit = (props: Partial<Grille["props"]>) =>
                onMutate((d) => {
                  const ids = new Set([g.id]);
                  const patched = d.objects.map((o) => (o.id === g.id ? { ...o, props: { ...o.props, ...props } } : o));
                  /* the ducts on a grille take its stream; a combined grille's go by the side they land on */
                  const followed = props.stream && !split ? ductsFollowGrille(patched, g.id, props.stream === "return" ? "return" : "supply") : patched;
                  return {
                    ...d,
                    objects: reconcileAttachedRuns(respotSplitRuns(followed, ids, floorMm), ids),
                  };
                });
              const now: AirState = {
                ...air,
                kind: "grille",
                both: !!split,
                stream: grilleStream(g),
                style: grilleStyle(g) ?? (size.wMm === size.hMm ? "square" : "linear"),
                mount: grilleMount(g) ?? "ceiling",
                size,
              };
              return createPortal(
                <AirScreen
                  picked
                  back={airBack ?? "Systems"}
                  onBack={() => onSelect(null)}
                  air={now}
                  supplyMm={split?.supplyMm ?? null}
                  onSupplyMm={(mm) => patchSplit({ supplyMm: clampSupply(mm, size.wMm) })}
                  onAir={(a) => {
                    const p: Partial<Grille["props"]> = {};
                    if (a.stream !== now.stream) p.stream = a.stream;
                    if (a.style !== now.style) p.style = a.style;
                    if (a.mount !== now.mount) p.mount = a.mount;
                    if (a.size.wMm !== size.wMm || a.size.hMm !== size.hMm) Object.assign(p, { wMm: a.size.wMm, hMm: a.size.hMm });
                    if (a.both && !split) p.supplyMm = halfOf(a.size.wMm);
                    if (!a.both && split) p.supplyMm = undefined;
                    if (a.both && split && p.wMm) p.supplyMm = supplyAtWidth(split.supplyMm, size.wMm, a.size.wMm);
                    patchSplit(p);
                  }}
                />,
                airSlot,
              );
            }
            return (
              <GrilleHud
                stream={grilleStream(g)}
                size={grilleSize(g)}
                onStream={(stream) => patch({ stream })}
                onSize={(sz) => patch({ wMm: sz.wMm, hMm: sz.hMm })}
              />
            );
          })()}
        {!next && tool === "component" && airComp?.kind === "plenum" && (
          <PlenumHud
            stream={airComp.stream}
            onStream={onAirStream}
            returnBuiltIn={airGate.row?.return_opening === "built-in"}
          />
        )}
        {legendOpen && (
          <div className="ds-legend" role="dialog" aria-label="Legend">
            <div className="ds-legend-h">
              <span>Legend</span>
              <button onClick={() => onLegend(false)} aria-label="Close legend">
                ×
              </button>
            </div>
            {doc.systems.length > 0 ? (
              doc.systems.map((s) => (
                <div className="ds-legend-row" key={s.id}>
                  <span className="ds-legend-sw" style={{ background: s.colour }} />
                  {s.name}
                </div>
              ))
            ) : (
              <div className="ds-legend-empty">No systems yet</div>
            )}
            <div className="ds-legend-sym">
              <div className="ds-legend-row"><span className="ds-legend-ic room" /> Zone</div>
              <div className="ds-legend-row"><span className="ds-legend-ic idu" /> Indoor unit</div>
              <div className="ds-legend-row"><span className="ds-legend-ic odu" /> Outdoor unit</div>
              <div className="ds-legend-row"><span className="ds-legend-ic riser" style={flow === "next" ? { background: RISER_PAINT.body } : undefined} /> {flow === "next" ? "Riser: DR duct, PR pipe" : "Riser"}</div>
              <div className="ds-legend-row"><span className="ds-legend-ic drain" /> Drain</div>
              <div className="ds-legend-row"><span className="ds-legend-ic cable" /> Cable</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
