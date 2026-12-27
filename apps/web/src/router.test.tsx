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
import { createQueryClient } from "./features/session/session-expiry";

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

function task(id: string, title: string): Task {
  return {
    id,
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
  };
}

function setup(initial: string, tasks: Task[] = [task("t1", "Write report")]) {
  const history = createMemoryHistory({ initialEntries: [initial] });
  const api = {
    session: async () => ({ email: "me@example.com" }),
    listTasks: async () => tasks.map((t) => ({ ...t })),
    listArchived: async () => [],
    rolloverNotice: async () => 0,
    createTask: async () => {
      throw new ApiError(500, "x");
    },
    setQuadrant: async (id: string) => ({ ...(tasks.find((t) => t.id === id) as Task) }),
  } as unknown as WeekApi;
  render(
    <ApiProvider api={api}>
      <QueryClientProvider client={createQueryClient()}>
        <App history={history} />
      </QueryClientProvider>
    </ApiProvider>,
  );
  return history;
}

const heading = (name: string) => screen.findByRole("heading", { name });

describe("routes", () => {
  const table: [string, string][] = [
    ["/", "Week"],
    ["/backlog", "Backlog"],
    ["/triage", "Triage"],
    ["/week", "Week"],
    ["/matrix", "Matrix"],
    ["/archive", "Archive"],
    ["/account", "Settings"],
    ["/metrics", "Metrics"],
    ["/capture", "Capture"],
  ];
  for (const [path, name] of table) {
    it(`${path} opens ${name}`, async () => {
      setup(path);
      expect(await heading(name)).toBeInTheDocument();
    });
  }

  it("keeps Settings out of the nav; the account menu opens it", async () => {
    const history = setup("/");
    const nav = await screen.findByRole("navigation", { name: "Views" });
    expect(within(nav).queryByRole("link", { name: "Settings" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /^Account menu/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Settings" }));
    expect(await heading("Settings")).toBeInTheDocument();
    expect(history.location.pathname).toBe("/account");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("shows a not-found screen with a link home for an unknown URL", async () => {
    const history = setup("/nope");
    expect(await heading("Page not found")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: /go to the backlog/i }));
    expect(await heading("Backlog")).toBeInTheDocument();
    expect(history.location.pathname).toBe("/backlog");
  });

  it("shows a not-found screen for a task that does not exist", async () => {
    setup("/tasks/missing");
    expect(await heading("Task not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /go to the backlog/i })).toBeInTheDocument();
  });

  it("opens a task by its URL", async () => {
    setup("/tasks/t1");
    expect(await screen.findByLabelText("Title")).toHaveValue("Write report");
  });
});

describe("history", () => {
  it("Back and Forward move between views", async () => {
    const history = setup("/");
    await heading("Week");
    await userEvent.click(screen.getByRole("link", { name: "Backlog" }));
    await heading("Backlog");
    await openMore();
    await userEvent.click(screen.getByRole("link", { name: "Matrix" }));
    await heading("Matrix");

    history.back();
    await heading("Backlog");
    history.back();
    await heading("Week");
    history.forward();
    await heading("Backlog");
  });

  it("opening a task pushes an entry and closing it goes back", async () => {
    const history = setup("/backlog");
    await userEvent.click(await screen.findByRole("button", { name: /write report/i }));
    expect(await screen.findByLabelText("Title")).toBeInTheDocument();
    expect(history.location.pathname).toBe("/tasks/t1");
    await userEvent.click(screen.getByRole("button", { name: /^← back$/i }));
    expect(await heading("Backlog")).toBeInTheDocument();
    expect(history.location.pathname).toBe("/backlog");
  });

  it("closing a deep-linked task goes to Week", async () => {
    const history = setup("/tasks/t1");
    await userEvent.click(await screen.findByRole("button", { name: /^← back$/i }));
    expect(await heading("Week")).toBeInTheDocument();
    expect(history.location.pathname).toBe("/");
  });

  it("Back closes the Move sheet before leaving the view", async () => {
    const history = setup("/");
    await heading("Week");
    await openMore();
    await userEvent.click(screen.getByRole("link", { name: "Matrix" }));
    await userEvent.click(await screen.findByRole("button", { name: 'Move "Write report"' }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(history.location.search).toContain("move=t1");

    history.back();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("heading", { name: "Matrix" })).toBeInTheDocument();
    history.back();
    await heading("Week");
  });

  it.each(["/today", "/week"])("redirects %s to Week", async (old) => {
    const history = setup(old);
    expect(await heading("Week")).toBeInTheDocument();
    expect(history.location.pathname).toBe("/");
  });

  it("keeps the week offset when /week?week=1 redirects", async () => {
    const history = setup("/week?week=1");
    expect(await heading("Week")).toBeInTheDocument();
    expect(history.location.pathname).toBe("/");
    expect(history.location.search).toContain("week=1");
  });

  it("restores the Move sheet from a pasted link", async () => {
    setup("/matrix?move=t1");
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });
});

describe("state kept across navigation", () => {
  it("keeps unsent add-task text when leaving and returning to the backlog", async () => {
    setup("/backlog");
    await userEvent.type(await screen.findByLabelText("New task"), "Call mum");
    await userEvent.click(screen.getByRole("link", { name: "Week" }));
    await heading("Week");
    await userEvent.click(screen.getByRole("link", { name: "Backlog" }));
    expect(await screen.findByLabelText("New task")).toHaveValue("Call mum");
  });

  it("moves focus to the heading on a route change", async () => {
    setup("/");
    await heading("Week");
    await openMore();
    await userEvent.click(screen.getByRole("link", { name: "Matrix" }));
    const h1 = await heading("Matrix");
    await waitFor(() => expect(h1).toHaveFocus());
  });
});
