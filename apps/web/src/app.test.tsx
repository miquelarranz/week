import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Task } from "@week/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openMore } from "@/test-nav";
import { ApiError, type WeekApi } from "./api/client";
import { ApiProvider } from "./api/context";
import { App } from "./app";
import { applyReorder } from "./features/order/use-reorder";
import { createQueryClient } from "./features/session/session-expiry";
import { UNDO_WINDOW_MS } from "./features/tasks/pending-delete";

beforeEach(() => {
  // jsdom has no matchMedia; the theme toggle in the shell needs it.
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
});
afterEach(() => vi.unstubAllGlobals());

function task(title: string, overrides: Partial<Task> = {}): Task {
  return {
    id: crypto.randomUUID(),
    title,
    notes: "",
    quadrant: "do",
    plannedDate: null,
    status: "todo",
    position: 0,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    spaceId: "01900000-0000-7000-8000-0000000000e1",
    archivedAt: null,
    ...overrides,
  };
}

/** An in-memory API double; override single methods per test. */
function fakeApi(overrides: Partial<WeekApi> = {}, initial: Task[] = []): WeekApi {
  const tasks = [...initial];
  return {
    session: async () => ({ email: "me@example.com" }),
    setTaskSpace: async () => {
      throw new ApiError(404, "space not found");
    },
    logout: async () => undefined,
    listTasks: async () => [...tasks],
    setTaskStatus: async (id, status) => {
      const found = tasks.find((t) => t.id === id);
      if (!found) throw new ApiError(404, "task not found");
      found.status = status;
      return { ...found };
    },
    deleteTask: async (id) => {
      const index = tasks.findIndex((t) => t.id === id);
      if (index < 0) throw new ApiError(404, "task not found");
      tasks.splice(index, 1);
    },
    updateTask: async (id, input) => {
      const index = tasks.findIndex((t) => t.id === id);
      const current = tasks[index];
      if (!current) throw new ApiError(404, "task not found");
      const updated = { ...current, ...input };
      tasks[index] = updated;
      return updated;
    },
    createTask: async ({ title }) => {
      const created = task(title);
      tasks.push(created);
      return created;
    },
    listArchived: async () => [],
    restoreTask: async () => {
      throw new ApiError(404, "task not found");
    },
    rolloverNotice: async () => 0,
    dismissRolloverNotice: async () => undefined,
    metrics: async () => {
      throw new Error("not used");
    },
    listTokens: async () => [],
    createToken: async () => {
      throw new ApiError(500, "not used");
    },
    revokeToken: async () => undefined,
    setTimezone: async (timezone) => timezone,
    setTheme: async (theme) => theme,
    defaultSpaceId: async () => null,
    setDefaultSpace: async (id) => id,
    listSpaces: async () => [],
    createSpace: async () => {
      throw new Error("not used");
    },
    updateSpace: async () => {
      throw new Error("not used");
    },
    archiveSpace: async () => {
      throw new Error("not used");
    },
    setPlannedDate: async (id, plannedDate) => {
      const found = tasks.find((t) => t.id === id);
      if (!found) throw new ApiError(404, "task not found");
      found.plannedDate = plannedDate;
      return { ...found };
    },
    setQuadrant: async (id, quadrant) => {
      const found = tasks.find((t) => t.id === id);
      if (!found) throw new ApiError(404, "task not found");
      found.quadrant = quadrant;
      return { ...found };
    },
    reorderTask: async (id, previousId, nextId) => {
      const found = tasks.find((t) => t.id === id);
      if (!found) throw new ApiError(404, "task not found");
      const next = applyReorder(tasks, { id, previousId, nextId });
      tasks.splice(0, tasks.length, ...next);
      return { ...found };
    },
    ...overrides,
  };
}

function renderApp(api: WeekApi, path = "/backlog") {
  return render(
    <ApiProvider api={api}>
      <QueryClientProvider client={createQueryClient()}>
        <App history={createMemoryHistory({ initialEntries: [path] })} />
      </QueryClientProvider>
    </ApiProvider>,
  );
}

describe("sign-in", () => {
  it("shows the landing page with sign in and request access", async () => {
    renderApp(fakeApi({ session: async () => null }), "/");
    const link = await screen.findByRole("link", { name: "Sign in" });
    expect(link).toHaveAttribute("href", "/api/auth/login");
    expect(screen.getByRole("link", { name: "Request access" })).toHaveAttribute(
      "href",
      expect.stringMatching(/^mailto:hello@miquelarranz\.com/),
    );
    expect(screen.getAllByRole("img").length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByText(/session expired/i)).not.toBeInTheDocument();
  });

  it("keeps the short sign-in screen on a deep link", async () => {
    renderApp(fakeApi({ session: async () => null }), "/matrix");
    expect(
      await screen.findByRole("link", { name: /^sign in( with google)?$/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Request access" })).not.toBeInTheDocument();
    expect(screen.queryByText(/session expired/i)).not.toBeInTheDocument();
  });

  it("shows an error with retry when the server cannot be reached", async () => {
    let calls = 0;
    renderApp(
      fakeApi({
        session: async () => {
          calls++;
          if (calls === 1) throw new ApiError(0, "could not reach the server");
          return { email: "me@example.com" };
        },
      }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("could not reach the server");
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByRole("heading", { name: "Backlog" })).toBeInTheDocument();
  });

  it("returns to the signed-out screen with a notice when the session expires", async () => {
    renderApp(
      fakeApi({
        listTasks: async () => {
          throw new ApiError(401, "sign in required");
        },
      }),
    );
    expect(await screen.findByText(/session expired/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^sign in( with google)?$/i })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Backlog" })).not.toBeInTheDocument();
  });

  it("shows the signed-in name and falls back to the email", async () => {
    renderApp(fakeApi({ session: async () => ({ email: "me@example.com", name: "Me" }) }));
    expect(await screen.findByText("Me")).toBeInTheDocument();
  });

  it("shows the email when there is no name", async () => {
    renderApp(fakeApi());
    expect(await screen.findByText("me@example.com")).toBeInTheDocument();
  });

  it("explains a refused account and cleans the URL", async () => {
    window.history.replaceState(null, "", "/?signin=not_allowed");
    renderApp(fakeApi({ session: async () => null }), "/");
    expect(await screen.findByRole("alert")).toHaveTextContent(/not on the allowlist/i);
    expect(window.location.search).toBe("");
    window.history.replaceState(null, "", "/");
  });

  it("stays signed in and says so when sign-out fails", async () => {
    renderApp(
      fakeApi({
        logout: async () => {
          throw new ApiError(0, "could not reach the server");
        },
      }),
    );
    await userEvent.click(await screen.findByRole("button", { name: /^account menu/i }));
    await userEvent.click(screen.getByRole("menuitem", { name: /sign out/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not sign out/i);
    expect(screen.getByRole("heading", { name: "Backlog" })).toBeInTheDocument();
  });

  it("signs out", async () => {
    renderApp(fakeApi(), "/");
    await userEvent.click(await screen.findByRole("button", { name: /^account menu/i }));
    await userEvent.click(screen.getByRole("menuitem", { name: /sign out/i }));
    expect(
      await screen.findByRole("link", { name: /^sign in( with google)?$/i }),
    ).toBeInTheDocument();
  });
});

describe("backlog", () => {
  it("shows a loading state, then only unplanned open tasks", async () => {
    renderApp(
      fakeApi({}, [
        task("In backlog"),
        task("Planned", { plannedDate: "2026-12-03" }),
        task("Finished", { status: "done" }),
      ]),
    );
    expect(await screen.findByText("Loading…")).toBeInTheDocument();
    expect(await screen.findByText("In backlog")).toBeInTheDocument();
    expect(screen.queryByText("Planned")).not.toBeInTheDocument();
    // Done tasks are listed apart, so they can be reopened.
    expect(screen.getByRole("heading", { name: "Done" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Finished" })).toBeChecked();
  });

  it("shows the empty state when every task is planned", async () => {
    renderApp(fakeApi({}, [task("Planned", { plannedDate: "2026-12-03" })]));
    expect(await screen.findByText(/nothing in the backlog/i)).toBeInTheDocument();
  });

  it("shows an error with retry when loading fails", async () => {
    let calls = 0;
    renderApp(
      fakeApi({
        listTasks: async () => {
          calls++;
          if (calls === 1) throw new ApiError(503, "the database is unavailable");
          return [task("Back again")];
        },
      }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("the database is unavailable");
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText("Back again")).toBeInTheDocument();
  });
});

describe("quick add", () => {
  it("shows the new task before the API answers", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const api = fakeApi();
    const create = api.createTask;
    api.createTask = async (input) => {
      await gate;
      return create(input);
    };
    renderApp(api);

    await userEvent.type(await screen.findByLabelText("New task"), "Buy milk{Enter}");
    expect(screen.getByText("Buy milk")).toBeInTheDocument(); // still pending
    expect(screen.getByLabelText("New task")).toHaveValue("");

    release();
    await waitFor(() => expect(screen.getAllByText("Buy milk")).toHaveLength(1));
  });

  it("keeps the task after the server confirms it (reload shows it too)", async () => {
    const api = fakeApi();
    const first = renderApp(api);
    await userEvent.type(await screen.findByLabelText("New task"), "Persisted{Enter}");
    await waitFor(() => expect(screen.getByText("Persisted")).toBeInTheDocument());
    first.unmount();

    renderApp(api); // a reload: fresh client, same server
    expect(await screen.findByText("Persisted")).toBeInTheDocument();
  });

  it("rolls back and shows a message when the API fails", async () => {
    renderApp(
      fakeApi({
        createTask: async () => {
          throw new ApiError(400, "the title is not allowed");
        },
      }),
    );
    await userEvent.type(await screen.findByLabelText("New task"), "Doomed{Enter}");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not add the task: the title is not allowed",
    );
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument(); // rolled back
    expect(screen.getByLabelText("New task")).toHaveValue("Doomed"); // text kept
  });

  it("does not add a blank title", async () => {
    let calls = 0;
    renderApp(
      fakeApi({
        createTask: async () => {
          calls++;
          return task("x");
        },
      }),
    );
    await userEvent.type(await screen.findByLabelText("New task"), "   {Enter}");
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    expect(calls).toBe(0);
  });

  it("goes to the signed-out screen when the session expires during an add", async () => {
    renderApp(
      fakeApi({
        createTask: async () => {
          throw new ApiError(401, "sign in required");
        },
      }),
    );
    await userEvent.type(await screen.findByLabelText("New task"), "Late{Enter}");
    expect(await screen.findByText(/session expired/i)).toBeInTheDocument();
  });
});

describe("task status", () => {
  it("completes a task, shows it under Done, and reopens it", async () => {
    renderApp(fakeApi({}, [task("Write report")]));
    await userEvent.click(await screen.findByRole("checkbox", { name: "Write report" }));
    expect(await screen.findByRole("heading", { name: "Done" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Write report" })).toBeChecked();

    await userEvent.click(screen.getByRole("checkbox", { name: "Write report" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Done" })).toBeNull());
    expect(screen.getByRole("checkbox", { name: "Write report" })).not.toBeChecked();
  });

  it("persists across a reload", async () => {
    const api = fakeApi({}, [task("Stay done")]);
    const first = renderApp(api);
    await userEvent.click(await screen.findByRole("checkbox", { name: "Stay done" }));
    await screen.findByRole("heading", { name: "Done" });
    first.unmount();
    renderApp(api);
    expect(await screen.findByRole("checkbox", { name: "Stay done" })).toBeChecked();
  });

  it("marks a task in progress from the detail, with a status dot on the row", async () => {
    renderApp(fakeApi({}, [task("Doing it")]));
    expect(screen.queryByRole("button", { name: "In progress" })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Doing it" }));
    const button = await screen.findByRole("button", { name: /mark in progress/i });
    expect(button).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(button);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^in progress/i })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: /^← back$/i }));
    expect(await screen.findByRole("img", { name: "In progress" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Edit / })).not.toBeInTheDocument();
  });

  it("rolls back and shows the error when the API fails", async () => {
    renderApp(
      fakeApi(
        {
          setTaskStatus: async () => {
            throw new ApiError(409, "task is already done");
          },
        },
        [task("Contested")],
      ),
    );
    await userEvent.click(await screen.findByRole("checkbox", { name: "Contested" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not update the task: task is already done",
    );
    expect(screen.getByRole("checkbox", { name: "Contested" })).not.toBeChecked();
  });
});

describe("task detail", () => {
  it("edits the title and notes, and the edit survives a reload", async () => {
    const api = fakeApi({}, [task("Old title", { notes: "old" })]);
    const first = renderApp(api);
    await userEvent.click(await screen.findByRole("button", { name: "Old title" }));
    const title = screen.getByLabelText("Title");
    await userEvent.clear(title);
    await userEvent.type(title, "New title");
    const notes = screen.getByLabelText(/notes/i);
    await userEvent.clear(notes);
    await userEvent.type(notes, "# Heading");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Saved.");
    first.unmount();

    renderApp(api);
    expect(await screen.findByText("New title")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "New title" }));
    expect(screen.getByLabelText(/notes/i)).toHaveValue("# Heading");
  });

  it("previews Markdown without running embedded HTML", async () => {
    renderApp(fakeApi({}, [task("T", { notes: '**bold** <img src=x onerror="alert(1)">' })]));
    await userEvent.click(await screen.findByRole("button", { name: "T" }));
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    const preview = screen.getByTestId("notes-preview");
    expect(preview.querySelector("strong")).toHaveTextContent("bold");
    expect(preview.querySelector("img")).toBeNull();
  });

  it("blocks saving an empty title", async () => {
    renderApp(fakeApi({}, [task("Keep")]));
    await userEvent.click(await screen.findByRole("button", { name: "Keep" }));
    await userEvent.clear(screen.getByLabelText("Title"));
    expect(screen.getByText(/title cannot be empty/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("shows the error and keeps the text when saving fails", async () => {
    renderApp(
      fakeApi(
        {
          updateTask: async () => {
            throw new ApiError(503, "the database is unavailable");
          },
        },
        [task("Fragile")],
      ),
    );
    await userEvent.click(await screen.findByRole("button", { name: "Fragile" }));
    await userEvent.type(screen.getByLabelText("Title"), " edited");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save the task: the database is unavailable",
    );
    expect(screen.getByLabelText("Title")).toHaveValue("Fragile edited");
  });

  it("goes back to the backlog", async () => {
    renderApp(fakeApi({}, [task("Somewhere")]));
    await userEvent.click(await screen.findByRole("button", { name: "Somewhere" }));
    await userEvent.click(screen.getByRole("button", { name: /^← back$/i }));
    expect(await screen.findByRole("heading", { name: "Backlog" })).toBeInTheDocument();
  });
});

describe("planning", () => {
  // Wednesday 2 Dec 2026, so the week is 30 Nov to 6 Dec.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-02T10:00:00Z") });
  });
  afterEach(() => vi.useRealTimers());

  const open = async (name: string) => userEvent.click(await screen.findByRole("link", { name }));

  it("plans a task to Saturday and shows it in the Week view", async () => {
    renderApp(fakeApi({}, [task("Hike")]));
    await userEvent.selectOptions(await screen.findByLabelText('Plan "Hike"'), "2026-12-05");
    await waitFor(() => expect(screen.queryByText("Hike")).not.toBeInTheDocument()); // left backlog

    await open("Week");
    const saturday = await screen.findByRole("listitem", { name: "Sat 5 Dec" });
    expect(within(saturday).getByText("Hike")).toBeInTheDocument();
  });

  it("shows a task planned to today in the Week view, under today's header", async () => {
    renderApp(fakeApi({}, [task("Now", { plannedDate: "2026-12-02" })]), "/");
    const wednesday = await screen.findByRole("listitem", { name: "Wed 2 Dec" });
    expect(within(wednesday).getByText("Now")).toBeInTheDocument();
    expect(wednesday).toHaveAttribute("data-today", "true");
  });

  it("shows all seven days Monday to Sunday, with empty days marked", async () => {
    renderApp(
      fakeApi({}, [
        task("Late Mon", { plannedDate: "2026-11-30" }),
        task("Late Tue", { plannedDate: "2026-12-01" }),
        task("Hike", { plannedDate: "2026-12-06" }),
      ]),
    );
    await open("Week");
    // Past days with open work collapse into one line; expand to see them.
    await userEvent.click(
      await screen.findByRole("button", { name: "Mon to Tue: 0 done, 2 left" }),
    );
    const days = await screen.findAllByRole("heading", { level: 2 });
    expect(days.map((d) => d.textContent)).toEqual([
      "Mon 30 Nov",
      "Tue 1 Dec",
      "Wed 2 Dec",
      "Thu 3 Dec",
      "Fri 4 Dec",
      "Sat 5 Dec",
      "Sun 6 Dec",
    ]);
    expect(screen.getAllByText("Nothing planned")).toHaveLength(4);
  });

  it("moves to the next and previous week from the header, and back to this week", async () => {
    renderApp(fakeApi({}, [task("Next week hike", { plannedDate: "2026-12-09" })]));
    await open("Week");
    expect(await screen.findByText("30 Nov – 6 Dec")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "This week" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("link", { name: "Next week" }));
    expect(await screen.findByText("7 – 13 Dec")).toBeInTheDocument();
    // Another week shows every day, nothing collapsed, and its tasks.
    expect(screen.getAllByRole("heading", { level: 2 }).map((d) => d.textContent)).toEqual([
      "Mon 7 Dec",
      "Tue 8 Dec",
      "Wed 9 Dec",
      "Thu 10 Dec",
      "Fri 11 Dec",
      "Sat 12 Dec",
      "Sun 13 Dec",
    ]);
    expect(within(screen.getByRole("listitem", { name: "Wed 9 Dec" })).getByText("Next week hike"));

    await userEvent.click(screen.getByRole("link", { name: "Previous week" }));
    await userEvent.click(screen.getByRole("link", { name: "Previous week" }));
    expect(await screen.findByText("23 – 29 Nov")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("link", { name: "This week" }));
    expect(await screen.findByText("30 Nov – 6 Dec")).toBeInTheDocument();
  });

  it("shows the week by quadrant: open tasks per quadrant and done of total", async () => {
    renderApp(
      fakeApi({}, [
        task("A", { plannedDate: "2026-12-02", quadrant: "do" }),
        task("B", { plannedDate: "2026-12-03", quadrant: "do" }),
        task("C", { plannedDate: "2026-12-04", quadrant: "schedule" }),
        task("D", { plannedDate: "2026-12-01", quadrant: "delegate", status: "done" }),
        task("Not this week", { plannedDate: "2026-12-09", quadrant: "eliminate" }),
        task("Backlog", { quadrant: "eliminate" }),
      ]),
    );
    await open("Week");
    const summary = await screen.findByRole("complementary", { name: "This week by quadrant" });
    const count = (label: string) =>
      within(within(summary).getByRole("group", { name: label })).getByTestId("count").textContent;
    await waitFor(() => expect(count("Do")).toBe("2"));
    expect(count("Schedule")).toBe("1");
    expect(count("Delegate")).toBe("0");
    expect(count("Eliminate")).toBe("0");
    expect(within(summary).getByText("1 / 4")).toBeInTheDocument();
  });

  it("opens the new task sheet from the header and with C, but not while typing", async () => {
    renderApp(fakeApi({}, [task("Hike", { plannedDate: "2026-12-02" })]));
    await open("Week");
    await userEvent.click(await screen.findByRole("button", { name: /new task/i }));
    const dialog = await screen.findByRole("dialog", { name: "Capture a task" });
    // Rendered at the top of the page: a blurred or sticky ancestor (the header bar) would
    // clip a fixed overlay to its own box.
    expect(dialog.closest("header, main")).toBeNull();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(dialog).not.toBeInTheDocument());

    await userEvent.keyboard("c");
    expect(await screen.findByRole("dialog", { name: "Capture a task" })).toBeInTheDocument();
    // The sheet's field has focus: typing a "c" there is just a letter.
    await userEvent.keyboard("c");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("textbox", { name: "New task" })).toHaveValue("c");
  });

  it("collapses past days into a summary line and keeps today and later", async () => {
    renderApp(
      fakeApi({}, [
        task("Old done", { plannedDate: "2026-12-01", status: "done" }),
        task("Old open", { plannedDate: "2026-12-01" }),
        task("Hike", { plannedDate: "2026-12-06" }),
      ]),
    );
    await open("Week");
    // Monday has nothing pending, so only Tuesday is in the row.
    expect(await screen.findByRole("button", { name: "Tue: 1 done, 1 left" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(screen.getAllByRole("heading", { level: 2 }).map((d) => d.textContent)).toEqual([
      "Wed 2 Dec",
      "Thu 3 Dec",
      "Fri 4 Dec",
      "Sat 5 Dec",
      "Sun 6 Dec",
    ]);
    expect(screen.queryByText("Old open")).not.toBeInTheDocument();
  });

  it("shows no past-days row when earlier days have nothing pending", async () => {
    renderApp(
      fakeApi({}, [
        task("Old done", { plannedDate: "2026-12-01", status: "done" }),
        task("Hike", { plannedDate: "2026-12-06" }),
      ]),
      "/",
    );
    await screen.findByRole("listitem", { name: "Wed 2 Dec" });
    expect(screen.queryByRole("button", { name: /done, \d+ left/ })).not.toBeInTheDocument();
  });

  it("expands the past-days row to the days with pending work only", async () => {
    renderApp(
      fakeApi({}, [
        task("Old open", { plannedDate: "2026-12-01" }),
        task("Old done", { plannedDate: "2026-11-30", status: "done" }),
      ]),
      "/",
    );
    await userEvent.click(await screen.findByRole("button", { name: "Tue: 0 done, 1 left" }));
    expect(screen.getByRole("listitem", { name: "Tue 1 Dec" })).toBeInTheDocument();
    expect(screen.queryByRole("listitem", { name: "Mon 30 Nov" })).not.toBeInTheDocument();
  });

  it("marks today's header", async () => {
    renderApp(fakeApi({}, [task("Hike", { plannedDate: "2026-12-06" })]), "/");
    const today = await screen.findByRole("listitem", { name: "Wed 2 Dec" });
    expect(today).toHaveAttribute("data-today", "true");
    expect(within(today).getByRole("heading", { level: 2 })).toHaveClass("text-accent");
  });

  it("sends a task back to the backlog", async () => {
    renderApp(fakeApi({}, [task("Back", { plannedDate: "2026-12-04" })]));
    await open("Week");
    await userEvent.selectOptions(await screen.findByLabelText('Plan "Back"'), "");
    await open("Backlog");
    expect(await screen.findByText("Back")).toBeInTheDocument();
  });

  it("rolls back and shows a message when planning fails", async () => {
    renderApp(
      fakeApi(
        {
          setPlannedDate: async () => {
            throw new ApiError(503, "the database is unavailable");
          },
        },
        [task("Stuck")],
      ),
    );
    await userEvent.selectOptions(await screen.findByLabelText('Plan "Stuck"'), "2026-12-05");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not plan the task: the database is unavailable",
    );
    expect(screen.getByText("Stuck")).toBeInTheDocument(); // back in the backlog
  });

  it("shows an error with retry in the Week view", async () => {
    let calls = 0;
    renderApp(
      fakeApi({
        listTasks: async () => {
          calls++;
          if (calls <= 2) throw new ApiError(503, "the database is unavailable");
          return [task("Later")];
        },
      }),
    );
    await open("Week");
    expect(await screen.findByText(/could not load the week/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText("Sun 6 Dec")).toBeInTheDocument();
  });
});

describe("matrix", () => {
  const open = async () => {
    await openMore();
    await userEvent.click(await screen.findByRole("link", { name: "Matrix" }));
  };
  const quadrant = (name: string) => screen.findByRole("region", { name });

  it("groups open tasks by quadrant and shows empty quadrants", async () => {
    renderApp(
      fakeApi({}, [
        task("Taxes"),
        task("Plan trip", { quadrant: "schedule" }),
        task("Finished", { quadrant: "schedule", status: "done" }),
      ]),
    );
    await open();
    expect(within(await quadrant("Do")).getByText("Taxes")).toBeInTheDocument();
    expect(within(await quadrant("Schedule")).getByText("Plan trip")).toBeInTheDocument();
    expect(screen.queryByText("Finished")).not.toBeInTheDocument();
    expect(within(await quadrant("Delegate")).getByText("Nothing here")).toBeInTheDocument();
    expect(within(await quadrant("Eliminate")).getByText("Nothing here")).toBeInTheDocument();
  });

  it("moves a task with the tap-to-move sheet and persists it", async () => {
    const setQuadrant = vi.fn();
    const api = fakeApi({}, [task("Taxes")]);
    renderApp({
      ...api,
      setQuadrant: async (id, q) => {
        setQuadrant(id, q);
        return api.setQuadrant(id, q);
      },
    });
    await open();
    await userEvent.click(await screen.findByRole("button", { name: 'Move "Taxes"' }));
    const sheet = screen.getByRole("dialog");
    await userEvent.click(within(sheet).getByRole("button", { name: /^Delegate/ }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(within(await quadrant("Delegate")).getByText("Taxes")).toBeInTheDocument();
    expect(within(await quadrant("Do")).queryByText("Taxes")).not.toBeInTheDocument();
    expect(setQuadrant).toHaveBeenCalledWith(expect.any(String), "delegate");
  });

  it("closes the sheet on Cancel without calling the API", async () => {
    const setQuadrant = vi.fn();
    renderApp(fakeApi({ setQuadrant }, [task("Taxes")]));
    await open();
    await userEvent.click(await screen.findByRole("button", { name: 'Move "Taxes"' }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(setQuadrant).not.toHaveBeenCalled();
  });

  it("rolls the task back and shows a message when the API fails", async () => {
    renderApp(
      fakeApi(
        {
          setQuadrant: async () => {
            throw new ApiError(503, "the database is unavailable");
          },
        },
        [task("Taxes")],
      ),
    );
    await open();
    await userEvent.click(await screen.findByRole("button", { name: 'Move "Taxes"' }));
    await userEvent.click(screen.getByRole("button", { name: /^Eliminate/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not move the task: the database is unavailable",
    );
    expect(within(await quadrant("Do")).getByText("Taxes")).toBeInTheDocument();
  });

  it("shows an error with retry when the list cannot load", async () => {
    let calls = 0;
    renderApp(
      fakeApi({
        listTasks: async () => {
          calls++;
          if (calls <= 2) throw new ApiError(503, "the database is unavailable");
          return [task("Later")];
        },
      }),
    );
    await open();
    expect(await screen.findByText(/could not load the matrix/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByRole("region", { name: "Do" })).toBeInTheDocument();
  });
});

describe("delete a task", () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  async function deleteFirst(api: WeekApi, title: string) {
    renderApp(api);
    await userEvent.click(await screen.findByRole("button", { name: title }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
  }

  it("hides the task at once and deletes it when the undo window ends", async () => {
    const api = fakeApi({}, [task("Doomed"), task("Keeper")]);
    const deleteTask = vi.spyOn(api, "deleteTask");
    await deleteFirst(api, "Doomed");
    expect(await screen.findByRole("heading", { name: "Backlog" })).toBeInTheDocument();
    expect(screen.queryByText("Doomed")).not.toBeInTheDocument();
    expect(screen.getByText("Keeper")).toBeInTheDocument();
    expect(deleteTask).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS + 100);
    expect(deleteTask).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument(),
    );
    expect(screen.queryByText("Doomed")).not.toBeInTheDocument();
  });

  it("brings the task back on undo and never calls the API", async () => {
    const deleteTask = vi.fn(async () => undefined);
    await deleteFirst(fakeApi({ deleteTask }, [task("Oops")]), "Oops");
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(screen.getByText("Oops")).toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS + 100);
    expect(deleteTask).not.toHaveBeenCalled();
    expect(screen.getByText("Oops")).toBeInTheDocument();
  });

  it("offers no undo after the window has passed", async () => {
    await deleteFirst(fakeApi({}, [task("Late")]), "Late");
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS + 100);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument(),
    );
    expect(screen.queryByText("Late")).not.toBeInTheDocument();
  });

  it("treats a task already deleted elsewhere (404) as deleted", async () => {
    const deleteTask = async () => {
      throw new ApiError(404, "task not found");
    };
    await deleteFirst(fakeApi({ deleteTask }, [task("Twice")]), "Twice");
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS + 100);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the task again with a message when the API fails", async () => {
    const deleteTask = async () => {
      throw new ApiError(503, "the database is unavailable");
    };
    await deleteFirst(fakeApi({ deleteTask }, [task("Stuck")]), "Stuck");
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS + 100);
    expect(await screen.findByText(/Could not delete "Stuck"/)).toHaveTextContent(
      'Could not delete "Stuck": the database is unavailable',
    );
    expect(await screen.findByText("Stuck")).toBeInTheDocument();
  });
});

describe("weekly rollover notice", () => {
  it("shows 'N tasks moved to backlog' once and hides it for good when dismissed", async () => {
    let pending = 3;
    const dismiss = vi.fn(async () => {
      pending = 0;
    });
    const api = fakeApi({ rolloverNotice: async () => pending, dismissRolloverNotice: dismiss });
    const first = renderApp(api);
    expect(await screen.findByRole("status")).toHaveTextContent("3 tasks moved to backlog");
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
    expect(dismiss).toHaveBeenCalledTimes(1);

    first.unmount();
    renderApp(api); // a reload: nothing left to show
    await screen.findByRole("heading", { name: "Backlog" });
    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
  });

  it("uses the singular for one task", async () => {
    renderApp(fakeApi({ rolloverNotice: async () => 1 }));
    expect(await screen.findByRole("status")).toHaveTextContent("1 task moved to backlog");
  });

  it("shows nothing when no task moved", async () => {
    renderApp(fakeApi({ rolloverNotice: async () => 0 }));
    await screen.findByRole("heading", { name: "Backlog" });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("keeps the notice and says so when dismissing fails", async () => {
    renderApp(
      fakeApi({
        rolloverNotice: async () => 2,
        dismissRolloverNotice: async () => {
          throw new ApiError(503, "the database is unavailable");
        },
      }),
    );
    await userEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/could not dismiss/i);
    expect(screen.getByRole("status")).toHaveTextContent("2 tasks moved to backlog");
  });

  it("does not ask for the notice before the task list loaded", async () => {
    const notice = vi.fn(async () => 1);
    renderApp(
      fakeApi({
        listTasks: async () => {
          throw new ApiError(503, "the database is unavailable");
        },
        rolloverNotice: notice,
      }),
    );
    await screen.findByText(/could not load the backlog/i);
    expect(notice).not.toHaveBeenCalled();
  });
});

describe("first run", () => {
  for (const view of ["Backlog", "Triage", "Week", "Matrix"]) {
    it(`welcomes a new user in ${view}`, async () => {
      renderApp(fakeApi(), "/backlog");
      await screen.findByRole("heading", { name: "Backlog" });
      if (view === "Matrix" || view === "Triage") await openMore();
      await userEvent.click(screen.getByRole("link", { name: view }));
      expect(await screen.findByRole("heading", { name: /welcome to week/i })).toBeInTheDocument();
      expect(screen.getAllByLabelText("New task")).toHaveLength(1);
    });
  }
});
