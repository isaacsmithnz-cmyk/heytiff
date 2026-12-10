/* HOME, v2: the page runs Home's gates (sign-in lands here), reads the
   page's data once, works Today and To do out of it on the server, and
   hands both to the screen, with the capture's scope. The screen and the
   working-out each have a suite of their own; here they are names. */

const order: string[] = [];
const loadDashboard = jest.fn(async () => {
  order.push("load");
  return { assignable: [{ id: "s1", name: "Dane Cooper" }, { id: "s2", name: "J" }] };
});
jest.mock("@/lib/dashboard/page-data", () => ({ loadDashboard: () => loadDashboard() }));
jest.mock("@/lib/org/setup-gate", () => ({ redirectIfSetupPending: jest.fn(async () => void order.push("setup")) }));
jest.mock("@/lib/staff/onboarding-gate", () => ({
  redirectIfOnboardingPending: jest.fn(async () => void order.push("onboarding")),
}));
const view = { today: { rows: [], summary: "Nothing booked" }, todo: [{ key: "notice:n1" }], feed: [{ key: "talk:1" }] };
jest.mock("@/lib/dashboard/home-view", () => ({ homeView: jest.fn(() => view) }));
jest.mock("@/components/notes/note-context", () => ({ NoteScopeScreen: () => null }));
jest.mock("@/components/dashboard/home", () => ({ HomeScreen: () => null }));
/* the dashboard (10 December 2026): whoever runs the board gets it */
let runsBoard = false;
const dash = { today: "2026-12-10", target: 20, can: { finance: true } };
jest.mock("@/lib/dashboard/home-dash", () => ({
  seesDashboard: jest.fn(async () => runsBoard),
  loadHomeDash: jest.fn(async () => ({ orgId: "org-1", dash })),
}));
jest.mock("@/components/dashboard/home-dash", () => ({ HomeDashboard: () => null }));
jest.mock("@/components/dashboard/home-money-server", () => ({ HomeMoney: () => null, HomeMoneyHold: () => null }));
const redirect = jest.fn((to: string) => {
  throw new Error(`redirect ${to}`);
});
jest.mock("next/navigation", () => ({ redirect: (to: string) => redirect(to) }));
beforeEach(() => {
  runsBoard = false;
  order.length = 0;
});

import DashboardHomePage from "../page";
import { HomeScreen } from "@/components/dashboard/home";
import { NoteScopeScreen } from "@/components/notes/note-context";
import { homeView } from "@/lib/dashboard/home-view";
import { HomeDashboard } from "@/components/dashboard/home-dash";

type Tree = { props: { children: { type: unknown; props: Record<string, unknown> }[] } };

it("(F) runs Home's gates first, then hands the screen Today, To do and Your feed", async () => {
  const tree = (await DashboardHomePage({ searchParams: Promise.resolve({}) })) as Tree;
  expect(order).toEqual(["setup", "onboarding", "load"]);
  expect(homeView).toHaveBeenCalledTimes(1);
  const screen = tree.props.children.find((c) => c && c.type === HomeScreen)!;
  expect(screen.props).toEqual({ today: view.today, todo: view.todo, feed: view.feed, day: undefined, team: undefined, days: [], replyTo: null, openTask: null, voice: false });
  const scope = tree.props.children.find((c) => c && c.type === NoteScopeScreen)!;
  expect(scope.props.staffFirstNames).toEqual(["Dane"]);
});

/* To do's Reply on a mention (20 October 2026) */
it("(F) hands Your feed the note To do's Reply named, and nothing that isn't a note's id", async () => {
  const id = "3a3a3a3a-0000-4000-8000-00000000000a";
  const props = async (reply: string) => {
    const tree = (await DashboardHomePage({ searchParams: Promise.resolve({ reply }) })) as Tree;
    return tree.props.children.find((c) => c && c.type === HomeScreen)!.props;
  };
  expect((await props(id)).replyTo).toBe(id);
  expect((await props("../admin")).replyTo).toBeNull();
});

/* The bell's door for a Done that didn't reach ServiceM8, and the old
   desk's task links, land here (24 October 2026) */
it("(F) opens the task the address names over Home, and nothing that isn't a task's id", async () => {
  const id = "3a3a3a3a-0000-4000-8000-00000000000b";
  const props = async (task: string) => {
    const tree = (await DashboardHomePage({ searchParams: Promise.resolve({ task }) })) as Tree;
    return tree.props.children.find((c) => c && c.type === HomeScreen)!.props;
  };
  expect((await props(id)).openTask).toBe(id);
  expect((await props("../admin")).openTask).toBeNull();
});

/* THE DASHBOARD (Isaac, 10 December 2026, "Yes, build it"): whoever runs
   the board gets it, with the money card under its own wait, and the task
   the address names; a mention's Reply goes to Your feed */
it("(F) gives whoever runs the board the dashboard, not the Home they had", async () => {
  runsBoard = true;
  const id = "3a3a3a3a-0000-4000-8000-00000000000b";
  const tree = (await DashboardHomePage({ searchParams: Promise.resolve({ task: id }) })) as unknown as { type: unknown; props: Record<string, unknown> };
  expect(tree.type).toBe(HomeDashboard);
  expect(tree.props.dash).toBe(dash);
  expect(tree.props.openTask).toBe(id);
  expect(tree.props.money).toBeTruthy();
  expect(loadDashboard).not.toHaveBeenCalledTimes(99);
  expect(order).toEqual(["setup", "onboarding"]);
});

it("(F) sends a mention's Reply on the dashboard to Your feed", async () => {
  runsBoard = true;
  const id = "3a3a3a3a-0000-4000-8000-00000000000a";
  await expect(DashboardHomePage({ searchParams: Promise.resolve({ reply: id }) })).rejects.toThrow(`redirect /dashboard/feed?reply=${id}`);
});
