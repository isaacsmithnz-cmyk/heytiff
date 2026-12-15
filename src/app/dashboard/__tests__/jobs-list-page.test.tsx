import { isValidElement, type ReactElement } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { JobsList } from "@/components/jobs/jobs-list";
import type { AllJobsMirrorJob } from "@/lib/workboard/all-jobs";
import { jobMoneyOf } from "@/lib/workboard/job-money";
import type { JobsListData } from "@/lib/workboard/jobs-list-query";
import { DEFAULT_STATE, jobsListRows, type JobsListInput, type ListState } from "@/lib/workboard/jobs-list";

/* /dashboard/jobs: the gate, the address, and the screen — its views and
   their counts, the money column, the search, the empty view, and a row
   that opens the job's page. */

let allowed = true;
const can = jest.fn(async (_c: string) => allowed);
const loadJobsList = jest.fn();
jest.mock("@/lib/permissions-server", () => ({ can: (c: string) => can(c) }));
jest.mock("@/lib/workboard/jobs-list-query", () => ({ loadJobsList: () => loadJobsList() }));
const push = jest.fn();
jest.mock("next/navigation", () => ({
  redirect: (to: string): never => {
    throw new Error(`REDIRECT:${to}`);
  },
  useRouter: () => ({ push }),
}));

const TODAY = "2026-10-13";

const job = (over: Partial<AllJobsMirrorJob> & { remoteId: string }): AllJobsMirrorJob => ({
  jobNumber: "3323",
  status: "Work Order",
  clientName: "Northgate Realty",
  description: null,
  suburb: "Ryde",
  categoryName: "Installation",
  categoryColour: "#2563eb",
  date: "2026-09-20 09:00:00",
  quoteDate: null,
  completionDate: null,
  nextBooking: null,
  money: jobMoneyOf({ total_invoice_amount: "24600" }),
  paidCents: 0,
  ...over,
});

function dataFor(over: Partial<JobsListInput> = {}, moneyVisible = true, rest: Partial<JobsListData> = {}): JobsListData {
  const input: JobsListInput = {
    jobs: [
      job({ remoteId: "wo-booked", jobNumber: "3342", clientName: "Fairweather, Jules", suburb: "Bellevue Hill", nextBooking: `${TODAY} 09:00:00` }),
      job({ remoteId: "wo-waiting" }),
      job({ remoteId: "q-1", jobNumber: "3361", status: "Quote", clientName: "Okafor, Ada", suburb: "Fakeview", money: null, quote: { lines: 0, priced: false, headline: null } }),
    ],
    projectLinks: [],
    visits: [],
    agreements: [],
    projects: [],
    trips: [],
    crew: { "wo-booked": ["Lyle Irving", "Chris Adams"] },
    wonOn: {},
    today: TODAY,
    moneyVisible,
    ...over,
  };
  if (!moneyVisible) input.jobs = input.jobs.map((j) => ({ ...j, money: null }));
  return { rows: jobsListRows(input), today: TODAY, moneyVisible, manage: true, connected: true, syncing: false, truncated: false, ...rest };
}

const show = (data: JobsListData, initial: Partial<ListState> = {}) => render(<JobsList data={data} initial={{ ...DEFAULT_STATE, ...initial }} />);
const tab = (name: RegExp) => screen.getByRole("tab", { name });
const rowLinks = () => within(screen.getByRole("list")).queryAllByRole("link");

beforeEach(() => {
  allowed = true;
  can.mockClear();
  loadJobsList.mockReset();
  window.history.replaceState(null, "", "/dashboard/jobs");
});

describe("the route", () => {
  it("sends a reader without the Workboard back to Home, and reads nothing", async () => {
    allowed = false;
    const { default: JobsPage } = await import("@/app/dashboard/jobs/page");
    await expect(JobsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("REDIRECT:/dashboard");
    expect(can).toHaveBeenCalledWith("workboard");
    expect(loadJobsList).not.toHaveBeenCalled();
  });

  it("opens on the view, person, sort and search the address names", async () => {
    loadJobsList.mockResolvedValue(dataFor());
    const { default: JobsPage } = await import("@/app/dashboard/jobs/page");
    /* the page itself waits: no Suspense of its own (rule 41, one hold) */
    const list = (await JobsPage({ searchParams: Promise.resolve({ view: "quotes", who: "Lyle Irving", sort: "oldest", q: "okafor" }) })) as ReactElement<{ initial: ListState }>;
    expect(isValidElement(list)).toBe(true);
    expect(list.props.initial).toEqual({ view: "quotes", who: "lyle irving", sort: "oldest", q: "okafor" });
  });

  it("lands on Home when there is no workspace to read", async () => {
    loadJobsList.mockResolvedValue(null);
    const { default: JobsPage } = await import("@/app/dashboard/jobs/page");
    await expect(JobsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("REDIRECT:/dashboard");
  });
});

describe("the screen", () => {
  it("has no count beside its title and no numbers on the views (rule 29)", () => {
    show(dataFor());
    /* Planning's List since 15 December 2026, its Year a press away */
    expect(screen.getByRole("heading", { name: "Planning" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "List" })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByText("3 open")).toBeNull();
    expect(tab(/^All/)).toHaveAttribute("aria-selected", "true");
    expect(tab(/^All/)).toHaveTextContent(/^All$/);
    expect(tab(/^To book/)).toHaveTextContent(/^To book$/);
    expect(tab(/^Quotes/)).toHaveTextContent(/^Quotes$/);
    expect(rowLinks()).toHaveLength(3);
  });

  it("opens a row on the job's page", () => {
    show(dataFor());
    const link = screen.getByRole("link", { name: /3342/ });
    expect(link).toHaveAttribute("href", "/dashboard/jobs/wo-booked");
    expect(link).toHaveTextContent("Booked");
    expect(link).toHaveTextContent("Today 9am");
    expect(link).toHaveTextContent("$24,600");
  });

  /* Isaac, 17 November 2026, the first-look fixes: who is on it is said by
     first name under Next, not a column of initials */
  it("names whoever is on the job by first name under Next, and no Who column", () => {
    show(dataFor());
    const link = screen.getByRole("link", { name: /3342/ });
    expect(link.querySelector(".jl-next")).toHaveTextContent("Lyle");
    expect(link.querySelector(".jl-next")).not.toHaveTextContent("Irving");
    expect(within(link).queryByRole("img", { name: "Lyle Irving" })).toBeNull();
    expect(screen.queryByText("Nobody yet")).toBeNull();
  });

  /* Isaac, 8 November 2026, then 17 November's first-look fixes: the Job
     column is the head of the job's page, its number in a square of the
     job's colour, the client over the kind and the suburb on one line */
  it("draws the job as its page's head, a quote in orange", () => {
    show(dataFor());
    const booked = screen.getByRole("link", { name: /3342/ });
    const card = booked.querySelector(".jl-card");
    expect(card).toHaveClass("jl-card--blue");
    expect(card?.querySelector(".jl-cn")).toHaveTextContent("3342");
    expect(card).toHaveTextContent("Fairweather, Jules");
    expect(card?.querySelector(".jl-sub")).toHaveTextContent("Installation, Bellevue Hill");
    expect(screen.getByRole("link", { name: /3361/ }).querySelector(".jl-card")).toHaveClass("jl-card--orange");
  });

  it("holds the view in the address as it changes", () => {
    show(dataFor());
    fireEvent.click(tab(/^Quotes/));
    expect(tab(/^Quotes/)).toHaveAttribute("aria-selected", "true");
    expect(rowLinks()).toHaveLength(1);
    expect(window.location.pathname + window.location.search).toBe("/dashboard/jobs?view=quotes");
    fireEvent.click(tab(/^All/));
    expect(window.location.search).toBe("");
  });

  it("searches as you type, and writes the words in the address", () => {
    show(dataFor());
    fireEvent.change(screen.getByRole("textbox", { name: "Search jobs, clients and sites" }), { target: { value: "bellevue" } });
    expect(rowLinks()).toHaveLength(1);
    expect(tab(/^All/)).toHaveTextContent(/^All$/);
    expect(window.location.search).toBe("?q=bellevue");
    fireEvent.click(screen.getByRole("button", { name: "Clear the search box" }));
    expect(rowLinks()).toHaveLength(3);
    expect(window.location.search).toBe("");
  });

  it("says when the search finds nothing, and clears it", () => {
    show(dataFor(), { q: "nobody-matches" });
    expect(screen.getByText('No jobs here match "nobody-matches"')).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear the search" }));
    expect(rowLinks()).toHaveLength(3);
  });

  it("narrows to nobody yet from the address", () => {
    show(dataFor(), { who: "nobody" });
    expect(rowLinks().map((a) => a.getAttribute("href")).sort()).toEqual(["/dashboard/jobs/q-1", "/dashboard/jobs/wo-waiting"]);
  });

  it("says when a person has nothing here, and shows everyone's again", () => {
    show(dataFor(), { who: "someone else" });
    expect(screen.getByText("Nothing here for this person")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show everyone's jobs" }));
    expect(rowLinks()).toHaveLength(3);
    expect(window.location.search).toBe("");
  });

  it("shows money only with the grant", () => {
    show(dataFor({}, false));
    expect(screen.queryByText("Value")).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /^Owed/ })).not.toBeInTheDocument();
    expect(screen.queryByText("$24,600")).not.toBeInTheDocument();
  });

  it("shows the Value column and Owed with the grant", () => {
    show(dataFor());
    expect(screen.getByText("Value")).toBeInTheDocument();
    expect(tab(/^Owed/)).toHaveTextContent(/^Owed$/);
  });
});

describe("an empty view", () => {
  const cases: [RegExp, string][] = [
    [/^To book/, "Every work order has a day"],
    [/^Quotes/, "No quotes waiting on an answer"],
    [/^To invoice/, "Nothing to invoice"],
    [/^Owed/, "Nothing owed on finished work"],
    [/^Projects/, "No projects running"],
    [/^Agreements/, "No service agreements"],
  ];
  it.each(cases)("%s says what's missing and leads back to all jobs", (name, words) => {
    show(dataFor({ jobs: [job({ remoteId: "x", nextBooking: `${TODAY} 09:00:00` })] }));
    fireEvent.click(tab(name));
    expect(screen.getByText(words)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "See all jobs" }));
    expect(tab(/^All/)).toHaveAttribute("aria-selected", "true");
    expect(rowLinks()).toHaveLength(1);
  });

  it("All says there are no open jobs", () => {
    show(dataFor({ jobs: [] }, true, { connected: true, syncing: false }));
    expect(screen.getByText("No open jobs")).toBeInTheDocument();
  });

  it("says ServiceM8 isn't connected, with the way to connect it", () => {
    show(dataFor({ jobs: [] }, true, { connected: false }));
    expect(screen.getByText("ServiceM8 isn't connected")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Connect ServiceM8" })).toHaveAttribute("href", "/dashboard/admin/integrations/servicem8");
  });

  it("says the first sync is still bringing the jobs across", () => {
    show(dataFor({ jobs: [] }, true, { syncing: true }));
    expect(screen.getByText("Bringing the jobs across from ServiceM8")).toBeInTheDocument();
  });
});

/* Isaac, 25 October 2026: Jobs took two seconds, all 971 rows drawn in the
   page. A view draws a hundred; the search and the views still read every job. */
describe("a hundred at a time", () => {
  const many = (n: number) =>
    dataFor({
      jobs: Array.from({ length: n }, (_, i) =>
        job({ remoteId: `wo-${i}`, jobNumber: String(4000 + i), clientName: i === n - 1 ? "Zebulon Last" : `Client ${i}` }),
      ),
    });

  it("(F) draws the first hundred, and Show more draws the next until there are none", () => {
    show(many(250));
    expect(rowLinks()).toHaveLength(100);
    expect(screen.getByRole("list")).toHaveAccessibleName(/250 jobs/);
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(rowLinks()).toHaveLength(200);
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(rowLinks()).toHaveLength(250);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("(F) searches every job, not only the hundred drawn", () => {
    show(many(250));
    expect(screen.queryByText("Zebulon Last")).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: "Search jobs, clients and sites" }), { target: { value: "zebulon" } });
    expect(rowLinks()).toHaveLength(1);
    expect(screen.getByText("Zebulon Last")).toBeInTheDocument();
  });

  it("starts again at a hundred when the search changes", () => {
    show(many(250));
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(rowLinks()).toHaveLength(200);
    const box = screen.getByRole("textbox", { name: "Search jobs, clients and sites" });
    fireEvent.change(box, { target: { value: "client" } });
    expect(rowLinks()).toHaveLength(100);
  });

  it("offers no Show more when a view fits", () => {
    show(dataFor());
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });
});
