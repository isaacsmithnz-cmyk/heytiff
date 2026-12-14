import { Suspense } from "react";
import { redirect } from "next/navigation";
import { HomeScreen } from "@/components/dashboard/home";
import { HomeDashboard } from "@/components/dashboard/home-dash";
import { HomeMoney, HomeMoneyHold } from "@/components/dashboard/home-money-server";
import { loadHomeDash, seesDashboard } from "@/lib/dashboard/home-dash";
import { NoteScopeScreen } from "@/components/notes/note-context";
import { homeView } from "@/lib/dashboard/home-view";
import { homeDays } from "@/lib/dashboard/team-day";
import { loadDashboard } from "@/lib/dashboard/page-data";
import { redirectIfSetupPending } from "@/lib/org/setup-gate";
import { redirectIfOnboardingPending } from "@/lib/staff/onboarding-gate";
import { isTranscriptionConfigured } from "@/lib/voice/transcribe";

/* HOME, v2 (docs/plans/layout-2026-10, the board v2-board-home): Tiff's
   mark over her box, Today, and To do. Signing in lands here (decision 2).

   It reads what the old desk read (loadDashboard); Today, To do and Your
   feed are worked out from it on the server (lib/dashboard/home-view),
   dated by the same day. A task the address names (`?task=`, the bell's
   door for a Done that didn't reach ServiceM8) opens its form over Home. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function DashboardHomePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  // A brand-new org's owner goes to first-run setup before an empty Home can
  // read as a broken product. Home only — sign-in lands here, and the gate's
  // header says why it is neither in the proxy nor the (synchronous) layout.
  await redirectIfSetupPending();
  // And a newly joined staff member to their own first run, once — same
  // shape, same soft landing (lib/staff/onboarding-gate.ts).
  await redirectIfOnboardingPending();

  /* THE DASHBOARD, for whoever runs the board (Isaac, 10 December 2026,
     "Yes, build it" to https://claude.ai/artifact/TUJMwUrhpqMa3EoqDZ1Pi5):
     four figures, the money, the work as lists, approvals down the right
     (lib/dashboard/home-dash). Everyone else keeps the Home below. A
     mention's Reply goes to Your feed, where its box is now. */
  if (await seesDashboard()) {
    const [read, { reply, task }] = await Promise.all([loadHomeDash(), searchParams]);
    if (typeof reply === "string" && /^[0-9a-f-]{36}$/i.test(reply)) redirect(`/dashboard/feed?reply=${reply}`);
    if (read)
      return (
        <HomeDashboard
          dash={read.dash}
          money={
            read.dash.can.finance ? (
              <Suspense fallback={<HomeMoneyHold />}>
                <HomeMoney orgId={read.orgId} today={read.dash.today} target={read.dash.target} />
              </Suspense>
            ) : null
          }
          openTask={typeof task === "string" && UUID.test(task) ? task : null}
        />
      );
  }

  const [data, { reply, task }] = await Promise.all([loadDashboard(), searchParams]);
  const view = homeView(data);
  return (
    <>
      <NoteScopeScreen
        staffFirstNames={data.assignable
          .map((s) => s.name.trim().split(/\s+/)[0])
          .filter((n) => n.length >= 2)}
      />
      <HomeScreen
        today={view.today}
        todo={view.todo}
        feed={view.feed}
        day={view.day}
        team={data.team}
        days={data.team ? homeDays(data.team.day) : []}
        /* To do's Reply on a mention names its note: the box opens in Your feed */
        replyTo={typeof reply === "string" && /^[0-9a-f-]{36}$/i.test(reply) ? reply : null}
        openTask={typeof task === "string" && UUID.test(task) ? task : null}
        voice={isTranscriptionConfigured()}
      />
    </>
  );
}
