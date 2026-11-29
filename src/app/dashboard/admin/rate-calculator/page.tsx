import { redirect } from "next/navigation";
import { auth0 } from "@/lib/auth0";
import { can } from "@/lib/permissions-server";
import { loadRateCalcState } from "@/app/actions/rate-calc";
import { loadRateCalcInputs } from "@/lib/staff/rate-inputs-server";
import { readQuoteSettings } from "@/lib/quotes/settings-query";
import { RateCalculator } from "@/components/rate-calculator/rate-calculator";
import { getConnectionView } from "@/lib/integrations/store";
import { getPaySettings } from "@/lib/timepay/query";

// Gated by `financials`, not by role: charge-out is built from wages. Owner
// has it by default; an admin only if the owner grants it in Team.
//
// Outside the Settings frame on purpose (27 October 2026): the calculator's
// own five steps stand where the side list would, with the way back to
// Quoting above them, so the address stays and the frame does not.

export default async function RateCalculatorPage() {
  const session = await auth0.getSession();
  if (!session) redirect("/auth/login");
  if (!(await can("financials"))) redirect("/dashboard");

  const orgId = session.orgId as string | undefined;
  // The team, its job time and paid hours, and Fleet's vans are read on
  // every load and never saved — the tool never writes wages. The same
  // `financials` gate on this page protects the wage columns they select.
  const [row, inputs, connection, pay, quoting] = await Promise.all([
    loadRateCalcState(),
    orgId ? loadRateCalcInputs(orgId) : Promise.resolve(null),
    // Only whether a grant exists — the Business step offers Xero as a source
    // of overheads, and needs nothing else about the connection to do that.
    orgId ? getConnectionView(orgId, "xero") : Promise.resolve(null),
    // pay_settings owns the super rate now; the calculator reads it
    orgId ? getPaySettings(orgId) : Promise.resolve(null),
    // what quotes use now, beside each rate
    orgId ? readQuoteSettings(orgId) : Promise.resolve(null),
  ]);

  return (
    <div className="page in">
      <div className="wrap">
        <RateCalculator
          initialState={row?.state ?? null}
          initialUpdatedAt={row?.updatedAt ?? null}
          orgId={orgId ?? ""}
          roster={inputs?.staff ?? []}
          timesheets={inputs?.timesheets ?? {}}
          fleet={inputs?.vehicles ?? []}
          jobTime={inputs?.jobTime ?? null}
          quotingRateCents={quoting?.chargeOutCents ?? null}
          xeroConnected={connection?.status === "connected"}
          orgSuperPct={pay?.settings.superPct ?? null}
        />
      </div>
    </div>
  );
}
