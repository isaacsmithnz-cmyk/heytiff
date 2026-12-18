import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TaskForm } from "../task-form";
import { WindowsContext } from "@/components/records/records-context";
import { completeTask, deleteTask, makeTasks, readTaskForEdit, taskPeople, updateTask, type TaskForEdit } from "@/app/actions/dashboard";
import { NoteScopeProvider } from "@/components/notes/note-context";

/* New › Task and a job's Add › Task (rules 44 and 51): what needs doing,
   the job (filled in on a job's page, clearable), when, and who; saving
   keeps you where you were, with a toast and Undo. */

jest.mock("@/app/actions/dashboard", () => ({
  makeTasks: jest.fn(async () => ({ ok: true, taskIds: ["t1"] })),
  deleteTask: jest.fn(async () => ({ ok: true })),
  taskPeople: jest.fn(async () => ({ me: "s-me", people: [] })),
  readTaskForEdit: jest.fn(),
  updateTask: jest.fn(async () => ({ ok: true })),
  completeTask: jest.fn(async () => ({ ok: true })),
  reopenTask: jest.fn(async () => ({ ok: true })),
}));
/** The engine, with its transcript handed over by the test. */
const heard: { say?: (words: string) => void } = {};
jest.mock("@/components/notes/dictation", () => {
  const actual = jest.requireActual("@/components/notes/dictation");
  return {
    ...actual,
    useDictation: (opts: { onTranscript: (w: string) => void }) => {
      const react = jest.requireActual("react") as typeof import("react");
      heard.say = opts.onTranscript;
      return { recording: false, arming: false, transcribing: false, interim: "", seconds: 0, barsRef: react.createRef(), start: jest.fn(), stop: jest.fn(), handOver: jest.fn(), cancel: jest.fn(), restart: jest.fn() };
    },
  };
});
jest.mock("@/app/actions/palette", () => ({
  searchPalette: jest.fn(async () => ({
    staff: [],
    clients: [],
    projects: [],
    photos: [],
    jobs: [{ remoteId: "j-3342", jobNumber: "3342", clientName: "Fairweather", suburb: "Bellevue Hill" }],
  })),
}));

const toast = jest.fn();
const draw = (job: { uuid: string; label: string } | null = null, onClose = jest.fn()) => {
  render(
    <WindowsContext.Provider value={{ toast } as never}>
      <TaskForm job={job} onClose={onClose} />
    </WindowsContext.Provider>,
  );
  return onClose;
};
const say = (words: string) => fireEvent.change(screen.getByLabelText("What needs doing"), { target: { value: words } });

afterEach(() => {
  cleanup();
  jest.clearAllMocks();
});

describe("the task form", () => {
  it("from anywhere but a job: a general task for you", async () => {
    const onClose = draw();
    await act(async () => {});
    expect(screen.getByPlaceholderText("None, a general task")).toBeInTheDocument();
    say("Order the grilles");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add task" })));
    expect(makeTasks).toHaveBeenCalledWith({ text: "Order the grilles", jobUuid: null, dueDate: null, dueTime: null, forStaffId: "s-me", anyone: false });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(toast).toHaveBeenCalledWith("Task added", expect.any(Function));
    await toast.mock.calls[0][1]();
    expect(deleteTask).toHaveBeenCalledWith("t1");
  });

  /* 25 October 2026: a task made from New never reached the job's own To do */
  it("says on the page that a task changed, so a screen that read its tasks reads them again", async () => {
    const heard = jest.fn();
    window.addEventListener("heytiff:tasks-changed", heard);
    draw();
    await act(async () => {});
    say("Order the grilles");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add task" })));
    await waitFor(() => expect(heard).toHaveBeenCalledTimes(1));
    window.removeEventListener("heytiff:tasks-changed", heard);
  });

  it("on a job's page: the job is filled in, and saving puts the task on it", async () => {
    draw({ uuid: "j-3209", label: "3209 Rowland" });
    await act(async () => {});
    expect(screen.getByText("3209 Rowland")).toBeInTheDocument();
    say("Order the grilles");
    (makeTasks as jest.Mock).mockResolvedValueOnce({ ok: true, taskIds: ["t1"], jobKept: true });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add task" })));
    /* a job's task is anyone's until someone is chosen (Isaac, 24 October 2026) */
    expect((makeTasks as jest.Mock).mock.calls[0][0]).toMatchObject({ jobUuid: "j-3209", anyone: true, forStaffId: null });
    expect(toast).toHaveBeenCalledWith("Task added to 3209 Rowland", expect.any(Function));
  });

  it("clears the job to make it a general task, and can find another", async () => {
    draw({ uuid: "j-3209", label: "3209 Rowland" });
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Clear the job" }));
    expect(screen.queryByText("3209 Rowland")).toBeNull();
    jest.useFakeTimers();
    fireEvent.change(screen.getByPlaceholderText("None, a general task"), { target: { value: "Fairweather" } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    jest.useRealTimers();
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Job 3342, Fairweather, Bellevue Hill" }));
    expect(screen.getByText("Job 3342, Fairweather, Bellevue Hill")).toBeInTheDocument();
  });

  it("makes one task a line, says how many, and Undo takes them all back", async () => {
    draw({ uuid: "j-3209", label: "3209 Rowland" });
    await act(async () => {});
    say("Order the grilles\nBook the crane\n\nCall Fairweather");
    expect(screen.getByRole("button", { name: "Add 3 tasks" })).toBeInTheDocument();
    (makeTasks as jest.Mock).mockResolvedValueOnce({ ok: true, taskIds: ["a", "b", "c"], jobKept: true });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add 3 tasks" })));
    expect(toast).toHaveBeenCalledWith("3 tasks added to 3209 Rowland", expect.any(Function));
    await toast.mock.calls[0][1]();
    expect((deleteTask as jest.Mock).mock.calls.map((c) => c[0])).toEqual(["a", "b", "c"]);
  });

  it("asks who only of someone who may give work", async () => {
    draw();
    await act(async () => {});
    expect(screen.queryByText("Who")).toBeNull();
    cleanup();
    (taskPeople as jest.Mock).mockResolvedValueOnce({ me: "s-me", people: [{ id: "s-me", name: "Isaac Smith" }, { id: "s-lyle", name: "Lyle Irving" }] });
    draw();
    await act(async () => {});
    expect(screen.getByText("Who")).toBeInTheDocument();
    expect(screen.getByText("Isaac Smith, you")).toBeInTheDocument();
  });

  it("says why it won't save without words, and stays open", async () => {
    const onClose = draw();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add task" })));
    expect(screen.getByText("Say what needs doing.")).toBeInTheDocument();
    expect(makeTasks).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});

/* Add date, then Add time (Isaac, 24 October 2026): a day alone is due any
   time that day; a time comes only when Add time is pressed */
/* 7 November 2026 (Isaac: "Fix all of those"): the box takes the voice, as
   every other box does, where the workspace has it */
describe("what needs doing, said", () => {
  it("has the microphone where voice is on, and what is said is the task", async () => {
    const onClose = jest.fn();
    render(
      <NoteScopeProvider voiceEnabled>
        <WindowsContext.Provider value={{ toast } as never}>
          <TaskForm onClose={onClose} />
        </WindowsContext.Provider>
      </NoteScopeProvider>,
    );
    await act(async () => {});
    expect(screen.getByRole("button", { name: "Speak instead of typing — what needs doing" })).toBeInTheDocument();
    act(() => heard.say!("Order the grilles"));
    expect(screen.getByLabelText("What needs doing")).toHaveValue("Order the grilles");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add task" })));
    expect(makeTasks).toHaveBeenCalledWith(expect.objectContaining({ text: "Order the grilles" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("has none where voice is off, and the box is still the label's", async () => {
    draw();
    await act(async () => {});
    expect(screen.queryByRole("button", { name: /^Dictate/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText("What needs doing")).toHaveFocus();
  });
});

describe("when a task is due", () => {
  it("adds a date first, and a time only once there is a date", async () => {
    draw();
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Add time" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add date" }));
    expect(screen.queryByRole("button", { name: "Add date" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add time" })).toBeNull();
  });
});

/* A TASK OPENS ITS OWN FORM (Isaac, 24 October 2026) */
describe("an existing task's form", () => {
  const task: TaskForEdit = {
    id: "t9",
    title: "Proceed with 3450 Fakesford as do and charge",
    detail: null,
    job: null,
    suggestedJob: { uuid: "j-3450", label: "3450 Fakesford" },
    sm8: { lines: [], sender: null },
    assigneeId: null,
    dueDate: "2026-10-30",
    dueTime: null,
    done: null,
    madeBy: "Luke Ingold",
    madeAt: "2026-10-23T20:01:11Z",
    mayGive: true,
  };
  const open = async (over: Partial<TaskForEdit> = {}) => {
    (readTaskForEdit as jest.Mock).mockResolvedValue({ ok: true, task: { ...task, ...over } });
    render(
      <WindowsContext.Provider value={{ toast } as never}>
        <TaskForm taskId="t9" onClose={jest.fn()} />
      </WindowsContext.Provider>,
    );
    await act(async () => {});
  };

  it("fills in the task, the job its words name, Anyone, its date, and Add time beside it", async () => {
    await open();
    expect(screen.getByRole("heading", { name: "Task" })).toBeInTheDocument();
    expect(screen.getByLabelText("What needs doing")).toHaveValue(task.title);
    expect(screen.getByText("3450 Fakesford")).toBeInTheDocument();
    expect(screen.getByText("Anyone")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add time" })).toBeInTheDocument();
    expect(screen.getByText(/Made by Luke Ingold/)).toBeInTheDocument();
  });

  /* the notes and wrap-up mock, row 3, trip 9: a long list was cut at 200 letters and the rest was gone */
  it("shows every word of a long one, kept as its detail under its short title", async () => {
    const list = "Order for 3612: 2 drain traps, 2 return air plenums, 4 branches 16/12/12, 2 bags of 12 inch duct";
    await open({ title: "Order for 3612", detail: list });
    expect(screen.getByLabelText("What needs doing")).toHaveValue("Order for 3612");
    expect(screen.getByText(list)).toBeInTheDocument();
    cleanup();
    await open();
    expect(screen.queryByText("All of it")).toBeNull();
  });

  it("saves the job and Anyone, and ticks it done", async () => {
    await open();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(updateTask).toHaveBeenCalledWith("t9", expect.objectContaining({ jobUuid: "j-3450", anyone: true, dueDate: "2026-10-30", dueTime: null }));
    cleanup();
    await open();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Mark done" })));
    expect(completeTask).toHaveBeenCalledWith("t9", { postDone: true });
  });

  /* 25 October 2026: Mark done said "Saving" on Save */
  it("says the wait on the button that was pressed", async () => {
    await open();
    let done: (v: { ok: true }) => void = () => {};
    (completeTask as jest.Mock).mockImplementationOnce(() => new Promise((r) => (done = r)));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Mark done" })));
    expect(screen.getByRole("button", { name: "Marking it done" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await act(async () => done({ ok: true }));
  });

  it("says who ticked a done task and when, and deletes on Delete", async () => {
    await open({ done: { by: "Luke Ingold", at: "2026-10-24T03:10:00Z" } });
    expect(screen.getByText(/Done by Luke Ingold/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Not done yet" })).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Delete" })));
    expect(deleteTask).toHaveBeenCalledWith("t9");
  });
});
