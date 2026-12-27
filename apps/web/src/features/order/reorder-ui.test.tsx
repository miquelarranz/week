import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Task } from "@week/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openMore } from "@/test-nav";
import { ApiError, type WeekApi } from "../../api/client";
import { ApiProvider } from "../../api/context";
import { App } from "../../app";
import { createQueryClient } from "../session/session-expiry";
import { applyReorder } from "./use-reorder";

const day = "2026-12-02";

beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-02T10:00:00Z") });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function task(title: string, position: number, overrides: Partial<Task> = {}): Task {
  return {
    id: crypto.randomUUID(),
    title,
    notes: "",
    quadrant: "do",
    plannedDate: day,
    status: "todo",
    position,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    spaceId: "01900000-0000-7000-8000-0000000000e1",
    archivedAt: null,
    ...overrides,
  };
}

function fakeApi(initial: Task[], overrides: Partial<WeekApi> = {}): WeekApi {
  let tasks = [...initial];
  return {
    session: async () => ({ email: "me@example.com" }),
    setTaskSpace: async () => {
      throw new ApiError(404, "space not found");
    },
    logout: async () => undefined,
    listTasks: async () => [...tasks],
    createTask: async () => initial[0] as Task,
    updateTask: async () => initial[0] as Task,
    deleteTask: async () => undefined,
    rolloverNotice: async () => 0,
    dismissRolloverNotice: async () => undefined,
    metrics: async () => {
      throw new Error("not used");
    },
    listTokens: async () => [],
    listArchived: async () => [],
    restoreTask: async () => {
      throw new Error("not used");
    },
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
    setTaskStatus: async () => initial[0] as Task,
    setPlannedDate: async () => initial[0] as Task,
    setQuadrant: async () => initial[0] as Task,
    reorderTask: async (id, previousId, nextId) => {
      tasks = applyReorder(tasks, { id, previousId, nextId });
      return tasks.find((t) => t.id === id) as Task;
    },
    ...overrides,
  };
}

function renderApp(api: WeekApi) {
  return render(
    <ApiProvider api={api}>
      <QueryClientProvider client={createQueryClient()}>
        <App history={createMemoryHistory({ initialEntries: ["/"] })} />
      </QueryClientProvider>
    </ApiProvider>,
  );
}

const three = () => [task("First", 1), task("Second", 2), task("Third", 3)];
const open = async (name: string) => {
  if (name === "Matrix") await openMore();
  await userEvent.click(await screen.findByRole("link", { name }));
};
/** The three titles in the order they appear on screen. */
const titles = () => {
  const text = screen
    .getAllByRole("listitem")
    .map((li) => li.textContent)
    .join("|");
  return ["First", "Second", "Third"].sort((a, b) => text.indexOf(a) - text.indexOf(b));
};

describe("reordering a column", () => {
  it("sends the new neighbours when a task moves down", async () => {
    const reorderTask = vi.fn();
    const initial = three();
    renderApp(
      fakeApi(initial, {
        reorderTask: async (id, p, n) => {
          reorderTask(id, p, n);
          return initial[0] as Task;
        },
      }),
    );
    await open("Week");
    await userEvent.click(await screen.findByRole("button", { name: 'Move "First" down' }));
    expect(reorderTask).toHaveBeenCalledWith(initial[0]?.id, initial[1]?.id, initial[2]?.id);
  });

  it("shows the new order and keeps it when the list is loaded again", async () => {
    renderApp(fakeApi(three()));
    await open("Week");
    await userEvent.click(await screen.findByRole("button", { name: 'Move "Third" up' }));
    await waitFor(() => expect(titles()).toEqual(["First", "Third", "Second"]));
    await open("Matrix");
    await open("Week");
    await waitFor(() => expect(titles()).toEqual(["First", "Third", "Second"]));
  });

  it("disables up on the first task and down on the last", async () => {
    renderApp(fakeApi(three()));
    await open("Week");
    expect(await screen.findByRole("button", { name: 'Move "First" up' })).toBeDisabled();
    expect(screen.getByRole("button", { name: 'Move "Third" down' })).toBeDisabled();
  });

  it("rolls back and shows a message when the API says the column changed", async () => {
    renderApp(
      fakeApi(three(), {
        reorderTask: async () => {
          throw new ApiError(409, "the column changed, reload and try again");
        },
      }),
    );
    await open("Week");
    await userEvent.click(await screen.findByRole("button", { name: 'Move "Third" up' }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/column changed/);
    expect(titles()).toEqual(["First", "Second", "Third"]);
  });

  it("reorders inside a quadrant of the matrix", async () => {
    const reorderTask = vi.fn();
    const a = task("First", 1, { plannedDate: null });
    const b = task("Second", 2, { plannedDate: null });
    renderApp(
      fakeApi([a, b], {
        reorderTask: async (id, p, n) => {
          reorderTask(id, p, n);
          return a;
        },
      }),
    );
    await open("Matrix");
    await userEvent.click(await screen.findByRole("button", { name: 'Move "Second" up' }));
    expect(reorderTask).toHaveBeenCalledWith(b.id, null, a.id);
  });
});
