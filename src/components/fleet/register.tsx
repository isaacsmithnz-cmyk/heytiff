"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/parts/button";
import { Fade } from "@/components/parts/fade";
import { StateWord } from "@/components/parts/state";
import { Empty } from "@/components/parts/states";
import { nickname, vehicleTitle } from "@/lib/fleet/vehicle-page";
import type { FleetState } from "./fleet-state";
import {
  type AiValuation,
  type FleetSort,
  type FleetStaff,
  type Vehicle,
  type VehicleLog,
  filterVehicles,
  fmtMoney,
  fuelEconomy,
  logsFor,
  openIssueCount,
  sortVehicles,
  valuationStale,
  vehicleChips,
} from "./logic";
import { EditLogModal } from "./modals";
import { DrivingChart, RenewalsChart, WorthChart } from "./fleet-charts";
import { VehicleModal, logScreen, type Screen } from "./vehicle-modal";
import { photoSrc, type VehicleLink } from "./vehicle-modal/derive";
import { VehicleForm } from "./vehicle-modal/vehicle-form";
import { VehicleOutline } from "./vehicle-page/outline";
import { Plate } from "./plate";
import { vehiclePageHref } from "@/lib/shell/links";

/* THE VEHICLES (Team › Vehicles), drawn as People is (Isaac, 29 November
   2026: "tidy up the vehicles page"). The search and Add a vehicle are in
   Team's own head and Sort and Show sold vehicles on the views' row, so this
   is the rows alone: each vehicle's photo or its shape, its make and model
   as its page names it, the year and nickname in grey; the plate; who
   drives it or Pool; where it stands as a word (rule 17); and one figure,
   what it's worth, Tiff's value where she has one and the book value where
   she hasn't, the figure its page's Money leads with. A row opens the
   vehicle's page, which has its Actions, so no row has a menu. Under them
   the fleet in a line, and Value with Tiff. */

/* The vehicle card is ONE modal with its own screens (vehicle-modal/): the
   renewal, service-history, entry and logging flows that used to be modals
   of their own are `screen` values inside it, so this state no longer knows
   them. `screen` is only set when something outside the card wants it opened
   on a particular screen — the row's Log service, a correction returning to
   the entry it corrected. */
type ModalState =
  | { t: "none" }
  | { t: "add" }
  | { t: "edit"; id: string }
  | { t: "detail"; id: string; screen?: Screen }
  | { t: "fix"; id: string; log: VehicleLog };

/** What a link opens: the vehicle's card, on the screen it names, or nothing
    for a vehicle this fleet doesn't hold. */
const linkedModal = (link: VehicleLink | null, vehicles: readonly Vehicle[]): ModalState =>
  link && vehicles.some((v) => v.id === link.id)
    ? { t: "detail", id: link.id, screen: link.screen ?? undefined }
    : { t: "none" };

/* The reason a refused valuation gave, or a plain one. Read inside a
   try/catch, where a `??` is a value block React Compiler 1.0 cannot lower —
   it gives up on the whole component when it meets one. */
const valuationError = (reason: string | undefined) =>
  reason ?? "Tiff couldn't complete that.";

/** What a vehicle is worth: Tiff's value where she has one, else the book
    value; nothing where neither is known. */
function worthFrom(v: Vehicle, values: Record<string, AiValuation>): number | null {
  return values[v.id]?.point ?? (v.value > 0 ? v.value : null);
}

export function FleetRegister({
  fleet,
  staff,
  today,
  warnDays,
  openLink = null,
  query = "",
  sort = "attention",
  showSold = false,
  adding = false,
  onAdded,
}: {
  fleet: FleetState;
  staff: FleetStaff[];
  today: string;
  warnDays: number;
  /** `?v=` (and `?screen=`): a vehicle to open, from a plate clicked
      elsewhere, the bell or Home. Looked up against the whole fleet, not the
      current face, so a link to a sold or pooled vehicle still opens from the
      Fleet tab. */
  openLink?: VehicleLink | null;
  /** Team's search box, its Sort and its Show sold vehicles */
  query?: string;
  sort?: FleetSort;
  showSold?: boolean;
  /** Team's Add a vehicle was pressed; `onAdded` once its form closes */
  adding?: boolean;
  onAdded?: () => void;
}) {
  const { vehicles, logs } = fleet;
  /* ?v=<id> OPENS THAT VEHICLE, which is what makes the plate on a staff card a
     door rather than a signpost. The id is read on the SERVER and handed down —
     `useSearchParams` would put this whole tree behind a Suspense boundary,
     which is the call Studio, Organisation and the profile all made too. A
     param and not a path segment, either: the app shell keys its outlet on
     pathname, so a link that writes the path remounts the page it lands on.

     IT SEEDS THE STATE, it does not sync it. An effect would have to remember
     which id it had already honoured or the close button would fight the URL
     and the modal would spring back open — and setState in an effect is a
     cascading render the lint rule is right to refuse. The initialiser runs
     at mount, when a link from another page arrives; from then on the
     register owns its own modal. Looked up against the whole fleet rather than
     the current face, so a link to a sold or pooled vehicle still opens.

     A LINK NAMED AGAIN is taken while rendering, by identity. Seeding alone
     missed every link followed from Assets itself (the bell, opened over the
     register): the outlet is keyed on the pathname, so the register never
     remounted and the card never opened. The page hands a fresh object per
     naming, and a re-render hands the same one. `linkN` remounts the card,
     because its screen is its own state from the moment it opens: a link to
     the rego screen of a vehicle already open would otherwise leave it
     where it stood. */
  const [modal, setModal] = useState<ModalState>(() => linkedModal(openLink, vehicles));
  const [takenLink, setTakenLink] = useState(openLink);
  const [linkN, setLinkN] = useState(0);
  if (openLink !== takenLink) {
    setTakenLink(openLink);
    if (openLink && vehicles.some((v) => v.id === openLink.id)) {
      setModal(linkedModal(openLink, vehicles));
      setLinkN((n) => n + 1);
    }
  }
  /* Team's Add a vehicle opens the form here, once per press */
  const [takenAdd, setTakenAdd] = useState(adding);
  if (adding !== takenAdd) {
    setTakenAdd(adding);
    if (adding) setModal({ t: "add" });
  }
  const closeAdd = () => {
    setModal({ t: "none" });
    onAdded?.();
  };
  const [valuing, setValuing] = useState(false);
  const [valueErr, setValueErr] = useState<string | null>(null);
  const router = useRouter();

  const staffName = useMemo(() => {
    const byId = new Map(staff.map((s) => [s.id, s.name]));
    return (id: string | null) => (id ? (byId.get(id) ?? "") : "");
  }, [staff]);

  const working = vehicles.filter((v) => v.status !== "sold");
  const sold = vehicles.filter((v) => v.status === "sold");
  const { aiValues } = fleet;
  const worthOf = (v: Vehicle) => worthFrom(v, aiValues);
  const fleetWorth = working.reduce((sum, v) => sum + (worthOf(v) ?? 0), 0);
  const rows = useMemo(() => {
    const shown = [
      ...filterVehicles(vehicles, logs, "all", query, staffName, warnDays),
      ...(showSold ? filterVehicles(vehicles, logs, "sold", query, staffName, warnDays) : []),
    ];
    const sorted = sortVehicles(shown, logs, sort, warnDays);
    /* by value is by the figure the row shows */
    return sort === "value" ? [...sorted].sort((a, b) => (worthFrom(b, aiValues) ?? 0) - (worthFrom(a, aiValues) ?? 0)) : sorted;
  }, [vehicles, logs, query, staffName, sort, warnDays, showSold, aiValues]);

  const openVehicle = "id" in modal ? vehicles.find((v) => v.id === modal.id) : undefined;

  /* The route owns the run now (issue #502): it reads the fleet, prices it,
     and PERSISTS before responding — this component is a viewer, not the
     courier the result has to survive in. So finishing, from here, is just
     refreshing the page data. `watchRun` covers the runs this tab didn't
     start (or lost): a reload mid-run finds the lease via GET and waits on it
     instead of showing an idle button. */
  const watchRun = useCallback(() => {
    setValuing(true);
    const poll = setInterval(async () => {
      try {
        const res = await fetch("/api/fleet/value");
        /* two guards rather than one `&&`, because React Compiler 1.0 cannot
           lower a value block inside a try/catch — the short circuit is the
           same, the body still only runs on a finished run */
        if (!res.ok) return;
        const { running } = await res.json();
        if (running) return;
        clearInterval(poll);
        setValuing(false);
        router.refresh();
      } catch {
        /* transient — the next tick asks again */
      }
    }, 8000);
    return () => clearInterval(poll);
  }, [router]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    (async () => {
      try {
        const res = await fetch("/api/fleet/value");
        /* guards, not one `&&` chain — see the note in `watchRun` */
        if (gone) return;
        if (!res.ok) return;
        const { running } = await res.json();
        if (running) stop = watchRun();
      } catch {
        /* no answer, no spinner — the button stays pressable */
      }
    })();
    return () => {
      gone = true;
      stop?.();
    };
  }, [watchRun]);

  const runValuation = async () => {
    if (valuing) return;
    setValuing(true);
    setValueErr(null);
    try {
      /* A route handler, not an action — pricing against live listings runs
         long enough to need its own maxDuration (see the route's comment). */
      const res = (await (await fetch("/api/fleet/value", { method: "POST" })).json()) as {
        ok: boolean;
        running?: boolean;
        reason?: string;
      };
      if (res.ok) router.refresh();
      else if (res.running) {
        watchRun(); // someone else's press — wait for theirs instead of erroring
        return;
      } else setValueErr(valuationError(res.reason));
    } catch {
      setValueErr("Tiff couldn't be reached.");
    }
    setValuing(false);
  };

  if (vehicles.length === 0) {
    return (
      <>
        <Empty
          what="No vehicles yet"
          action={
            <Button kind="main" icon="plus" onClick={() => setModal({ t: "add" })}>
              Add a vehicle
            </Button>
          }
        />
        {modal.t === "add" && <VehicleForm initial={null} staff={staff} today={today} onClose={closeAdd} />}
      </>
    );
  }

  return (
    <div className="fl2" id="astp-fleet">
      {(valueErr || fleet.error) && (
        <p className="tm2-err" role="alert">
          {valueErr ?? fleet.error}
        </p>
      )}
      <div className="flc-two">
        <RenewalsChart vehicles={vehicles} today={today} warnDays={warnDays} />
        <DrivingChart vehicles={vehicles} logs={logs} />
        <WorthChart vehicles={vehicles} values={fleet.aiValues} />
      </div>
      <div className="tm2-table tm2-table--fleet" role="table" aria-label="Vehicles">
        <div className="tm2-row tm2-row--head" role="row">
          <span className="tm2-cell" role="columnheader">
            Vehicle
          </span>
          <span className="tm2-cell" role="columnheader">
            Rego
          </span>
          <span className="tm2-cell" role="columnheader">
            Driver
          </span>
          <span className="tm2-cell" role="columnheader">
            Status
          </span>
          <span className="tm2-cell tm2-num fl2-val" role="columnheader">
            Value
          </span>
        </div>
        <ul className="tm2-rows" role="rowgroup">
          {rows.map((v) => {
            const chips = vehicleChips(v, openIssueCount(logs, v.id), warnDays);
            const chip = chips[0];
            const driver = staffName(v.assignedTo);
            const isSold = v.status === "sold";
            const worth = worthOf(v);
            const photo = photoSrc(v, fleet.documents[v.id] ?? []);
            const nick = nickname(v);
            const line = [v.year ? String(v.year) : null, nick].filter(Boolean).join(", ");
            return (
              <li key={v.id} className={`tm2-row${isSold ? " tm2-row--left" : ""}`} role="row">
                <span className="tm2-cell tm2-who" role="cell">
                  <span className="fl2-photo" aria-hidden="true">
                    {photo.own ? (
                      /* eslint-disable-next-line @next/next/no-img-element -- a signed, expiring URL, as on the page */
                      <img src={photo.src} alt="" />
                    ) : (
                      <VehicleOutline type={v.bodyType ?? (v.motorised ? "van" : "trailer")} />
                    )}
                  </span>
                  <span className="tm2-whotext">
                    <Link className="tm2-name" href={vehiclePageHref(v.id)}>
                      <Fade>{vehicleTitle(v)}</Fade>
                    </Link>
                    {line && <span className="tm2-sub">{line}</span>}
                  </span>
                </span>
                <span className="tm2-cell fl2-plate" role="cell">
                  {v.plate.trim() ? <Plate plate={v.plate} state={v.plateState} size="sm" /> : null}
                </span>
                <span className="tm2-cell" role="cell">
                  {driver ? <Fade>{driver}</Fade> : <span className="tm2-sub">{isSold ? "" : "Pool"}</span>}
                </span>
                <span className="tm2-cell" role="cell">
                  {isSold ? (
                    <StateWord tone="info">Sold</StateWord>
                  ) : chip ? (
                    <>
                      <StateWord tone={chip.state === "bad" ? "wrong" : "look"}>{chip.label}</StateWord>
                      {chips.length > 1 && <span className="tm2-sub">and {chips.length - 1} more</span>}
                    </>
                  ) : (
                    <StateWord tone="good">All good</StateWord>
                  )}
                </span>
                <span className="tm2-cell tm2-num fl2-val" role="cell">
                  {worth == null ? <span className="tm2-sub">Not valued</span> : fmtMoney(worth)}
                </span>
              </li>
            );
          })}
        </ul>
        {rows.length === 0 && <p className="tm2-sub fl2-none">No vehicle matches the search.</p>}
      </div>
      <div className="fl2-foot">
        <p className="fl2-total">
          {working.length} vehicle{working.length === 1 ? "" : "s"}, worth {fmtMoney(fleetWorth)}
          {sold.length > 0 && <span className="tm2-sub">, {sold.length} sold</span>}
        </p>
        <Button kind="second" disabled={valuing} onClick={runValuation}>
          {valuing ? "Tiff is valuing the vehicles" : "Value with Tiff"}
        </Button>
      </div>

      {modal.t === "add" && <VehicleForm initial={null} staff={staff} today={today} onClose={closeAdd} />}
      {modal.t === "edit" && openVehicle && (
        <VehicleForm
          initial={openVehicle}
          staff={staff}
          today={today}
          onClose={() => setModal({ t: "detail", id: openVehicle.id })}
        />
      )}
      {modal.t === "detail" && openVehicle && (
        <VehicleModal
          key={linkN}
          vehicle={openVehicle}
          logs={logsFor(logs, openVehicle.id)}
          eco={fuelEconomy(logsFor(logs, openVehicle.id))}
          valuation={fleet.aiValues[openVehicle.id]}
          valuationIsStale={valuationStale(openVehicle, fleet.aiValues[openVehicle.id])}
          documents={fleet.documents[openVehicle.id] ?? []}
          policies={fleet.policies[openVehicle.id] ?? []}
          finance={fleet.finance[openVehicle.id] ?? []}
          staff={staff}
          today={today}
          warnDays={warnDays}
          fleet={fleet}
          initialScreen={modal.screen}
          onClose={() => setModal({ t: "none" })}
          onEdit={() => setModal({ t: "edit", id: openVehicle.id })}
          onCorrect={(log) => setModal({ t: "fix", id: openVehicle.id, log })}
        />
      )}
      {modal.t === "fix" && openVehicle && (
        /* A correction opens over the entry and returns to it; a removal
           returns to where the entry was listed, because the entry is gone. */
        <EditLogModal
          log={modal.log}
          today={today}
          onSave={(patch) => {
            fleet.editLog(modal.log.id, patch);
            setModal({ t: "detail", id: openVehicle.id, screen: logScreen(modal.log.id) });
          }}
          onDelete={() => {
            fleet.deleteLog(modal.log.id);
            setModal({ t: "detail", id: openVehicle.id, screen: modal.log.kind === "service" ? "services" : undefined });
          }}
          onClose={() => setModal({ t: "detail", id: openVehicle.id, screen: logScreen(modal.log.id) })}
        />
      )}
    </div>
  );
}
