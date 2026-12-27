import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Task } from "@week/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openMore } from "@/test-nav";
import { ApiError, type WeekApi } from "../../api/client";
import { ApiProvider } from "../../api/context";
import { App } from "../../app";
import { createQueryClient } from "../session/session-expiry";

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

function fakeApi(initial: Task[], overrides: Partial<WeekApi> = {}) {
  const tasks = [...initial];
  const api: WeekApi = {
    session: async () => ({ email: "me@example.com" }),
    setTaskSpace: async () => {
      throw new ApiError(404, "space not found");
    },
    logout: async () => undefined,
    listTasks: async () => tasks.map((t) => ({ ...t })),
    reorderTask: async () => {
      throw new Error("unused");
    },
    deleteTask: async () => {
      throw new Error("unused");
    },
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
    updateTask: async () => {
      throw new Error("unused");
    },
    setTaskStatus: async () => {
      throw new Error("unused");
    },
    createTask: async () => {
      throw new Error("unused");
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
    ...overrides,
  };
  return { api, tasks };
}

async function openTriage(api: WeekApi) {
  render(
    <ApiProvider api={api}>
      <QueryClientProvider client={createQueryClient()}>
        <App history={createMemoryHistory({ initialEntries: ["/backlog"] })} />
      </QueryClientProvider>
    </ApiProvider>,
  );
  await openMore();
  await userEvent.click(await screen.findByRole("link", { name: "Triage" }));
}

const today = () => screen.getByRole("button", { name: /^Today,/ });

describe("triage", () => {
  it("places a backlog in two taps per task and ends with a summary", async () => {
    const { api, tasks } = fakeApi([task("One"), task("Two")]);
    await openTriage(api);

    expect(await screen.findByText("Task 1 of 2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Schedule" }));
    await userEvent.click(today());
    expect(await screen.findByText("Task 2 of 2")).toBeInTheDocument();
    await userEvent.click(today());

    expect(await screen.findByText("All done: 2 placed, 0 skipped.")).toBeInTheDocument();
    expect(tasks[0]).toMatchObject({ quadrant: "schedule" });
    expect(tasks.every((t) => t.plannedDate !== null)).toBe(true);
  });

  it("shows an empty state for an empty backlog", async () => {
    const { api } = fakeApi([task("Planned", { plannedDate: "2026-12-03" })]);
    await openTriage(api);
    expect(await screen.findByText(/nothing to triage/i)).toBeInTheDocument();
  });

  it("skips a task and leaves it in the backlog", async () => {
    const { api, tasks } = fakeApi([task("One"), task("Two")]);
    await openTriage(api);
    await userEvent.click(await screen.findByRole("button", { name: "Skip" }));
    await userEvent.click(await screen.findByRole("button", { name: /^Today,/ }));

    expect(await screen.findByText("All done: 1 placed, 1 skipped.")).toBeInTheDocument();
    expect(tasks[0]?.plannedDate).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Review the backlog again" }));
    expect(await screen.findByText("Task 1 of 1")).toBeInTheDocument();
  });

  it("stays on the card with an error when a move fails, and retries", async () => {
    let fail = true;
    const { api, tasks } = fakeApi([task("One")], {
      setPlannedDate: async (id, plannedDate) => {
        if (fail) throw new ApiError(503, "the database is unavailable");
        const found = tasks.find((t) => t.id === id);
        if (!found) throw new ApiError(404, "task not found");
        found.plannedDate = plannedDate;
        return { ...found };
      },
    });
    await openTriage(api);
    await userEvent.click(await screen.findByRole("button", { name: "Eliminate" }));
    await userEvent.click(today());

    expect(await screen.findByRole("alert")).toHaveTextContent("the database is unavailable");
    expect(screen.getByText("Task 1 of 1")).toBeInTheDocument();

    fail = false;
    await userEvent.click(today());
    expect(await screen.findByText("All done: 1 placed, 0 skipped.")).toBeInTheDocument();
    expect(tasks[0]).toMatchObject({ quadrant: "eliminate" });
  });

  it("shows an error when the quadrant call fails and does not plan the task", async () => {
    const { api, tasks } = fakeApi([task("One")], {
      setQuadrant: async () => {
        throw new ApiError(0, "could not reach the server");
      },
    });
    await openTriage(api);
    await userEvent.click(await screen.findByRole("button", { name: "Delegate" }));
    await userEvent.click(today());
    expect(await screen.findByRole("alert")).toHaveTextContent("could not reach the server");
    expect(tasks[0]?.plannedDate).toBeNull();
  });
});
