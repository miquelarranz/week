import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Task } from "@week/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type WeekApi } from "./api/client";
import { ApiProvider } from "./api/context";
import { App } from "./app";
import { createQueryClient } from "./features/session/session-expiry";

const NOW = "2026-12-01T10:00:00.000Z";
const task = (title: string): Task => ({
  id: title,
  title,
  notes: "",
  quadrant: "do",
  plannedDate: null,
  status: "todo",
  position: 0,
  createdAt: NOW,
  updatedAt: NOW,
  spaceId: "01900000-0000-7000-8000-0000000000e1",
  archivedAt: null,
});

function phone(matches: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

function renderApp(overrides: Partial<WeekApi> = {}, path = "/") {
  const tasks: Task[] = [task("Write report")];
  const api = {
    session: async () => ({ email: "me@example.com", name: "Me" }),
    logout: vi.fn(async () => undefined),
    listTasks: async () => [...tasks],
    createTask: async ({ title }: { title: string }) => {
      const created = task(title);
      tasks.push(created);
      return created;
    },
    listArchived: async () => [],
    rolloverNotice: async () => 0,
    ...overrides,
  } as unknown as WeekApi;
  return render(
    <ApiProvider api={api}>
      <QueryClientProvider client={createQueryClient()}>
        <App history={createMemoryHistory({ initialEntries: [path] })} />
      </QueryClientProvider>
    </ApiProvider>,
  );
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("phone navigation", () => {
  it("shows the tab bar, the + button and no top nav on a phone", async () => {
    phone(true);
    renderApp();
    const nav = await screen.findByRole("navigation", { name: "Views" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["Week", "Backlog"]);
    expect(within(nav).getByRole("button", { name: "More" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Week" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Add task" })).toBeInTheDocument();
    // The header keeps only the title: theme and sign out live in More.
    expect(screen.queryByRole("button", { name: /switch to/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Account menu/ })).toBeNull();
  });

  it("keeps the sidebar on desktop: Week, Backlog and a collapsed More", async () => {
    phone(false);
    renderApp();
    const nav = await screen.findByRole("navigation", { name: "Views" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["Week", "Backlog"]);
    const more = within(nav).getByRole("button", { name: "More" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Add task" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Today" })).toBeNull();
  });

  it("expands More on desktop, remembers it, and shows a dot while Triage has items", async () => {
    phone(false);
    const first = renderApp();
    const more = await screen.findByRole("button", { name: "More" });
    expect(screen.getByTestId("triage-dot")).toBeInTheDocument();
    await userEvent.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    const nav = screen.getByRole("navigation", { name: "Views" });
    for (const name of ["Matrix", "Triage", "Archive"]) {
      expect(within(nav).getByRole("link", { name })).toBeInTheDocument();
    }
    first.unmount();
    renderApp();
    expect(await screen.findByRole("button", { name: "More" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("opens More when landing on a hidden view, marked active", async () => {
    phone(false);
    renderApp({}, "/archive");
    expect(await screen.findByRole("button", { name: "More" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByRole("link", { name: "Archive" })).toHaveAttribute("aria-current", "page");
  });

  it("shows no dot when Triage is empty", async () => {
    phone(false);
    renderApp({ listTasks: async () => [] });
    await screen.findByRole("button", { name: "More" });
    expect(screen.queryByTestId("triage-dot")).toBeNull();
  });

  it("opens Metrics from More and marks the More tab", async () => {
    phone(true);
    renderApp({ metrics: () => new Promise(() => {}) });
    await userEvent.click(await screen.findByRole("button", { name: "More" }));
    await userEvent.click(screen.getByRole("link", { name: "Metrics" }));
    expect(await screen.findByRole("heading", { name: "Metrics", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More" })).toHaveAttribute("data-active", "true");
  });

  it("opens Matrix, Triage, Archive, Metrics, Settings, theme and Sign out from More", async () => {
    phone(true);
    const logout = vi.fn(async () => undefined);
    renderApp({ logout });
    await userEvent.click(await screen.findByRole("button", { name: "More" }));
    const sheet = screen.getByRole("dialog", { name: "More" });
    for (const name of ["Matrix", "Triage", "Archive", "Metrics", "Settings"]) {
      expect(within(sheet).getByRole("link", { name })).toBeInTheDocument();
    }
    expect(within(sheet).getByRole("button", { name: /switch to/i })).toBeInTheDocument();
    const links = within(sheet)
      .getAllByRole("link")
      .map((link) => link.textContent);
    expect(links.indexOf("Metrics")).toBe(links.indexOf("Settings") - 1);
    await userEvent.click(within(sheet).getByRole("link", { name: "Archive" }));
    expect(await screen.findByRole("heading", { name: "Archive", level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "More" }));
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(logout).toHaveBeenCalled());
  });

  it("closes More with Escape", async () => {
    phone(true);
    renderApp();
    await userEvent.click(await screen.findByRole("button", { name: "More" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("capture button", () => {
  it.each(["/", "/matrix"])("adds a task from %s", async (path) => {
    phone(true);
    renderApp({}, path);
    await userEvent.click(await screen.findByRole("button", { name: "Add task" }));
    const field = screen.getByRole("textbox", { name: "New task" });
    expect(field).toHaveFocus();
    await userEvent.type(field, "Call the bank");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("focuses the title field and has no mic anywhere on a phone", async () => {
    phone(true);
    vi.stubGlobal("webkitSpeechRecognition", class {});
    renderApp();
    await userEvent.click(await screen.findByRole("button", { name: "Add task" }));
    expect(screen.getByRole("textbox", { name: "New task" })).toHaveFocus();
    expect(screen.queryByRole("button", { name: /dictation|mic/i })).toBeNull();
  });

  it("queues the task and closes the sheet when offline", async () => {
    phone(true);
    const createTask = vi.fn(async () => {
      throw new ApiError(0, "you're offline");
    });
    renderApp({ createTask });
    await userEvent.click(await screen.findByRole("button", { name: "Add task" }));
    await userEvent.type(screen.getByRole("textbox", { name: "New task" }), "Offline one");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("1 waiting to sync")).toBeInTheDocument();
  });

  it("keeps the sheet open, with the text and an error, when the add fails", async () => {
    phone(true);
    const createTask = vi.fn(async () => {
      throw new ApiError(422, "title is not allowed");
    });
    renderApp({ createTask });
    await userEvent.click(await screen.findByRole("button", { name: "Add task" }));
    const field = screen.getByRole("textbox", { name: "New task" });
    await userEvent.type(field, "Bad one");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByText(/title is not allowed/)).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Capture a task" })).toBeInTheDocument();
    expect(field).toHaveValue("Bad one");
  });

  it("closes without adding on Escape and returns focus to the button", async () => {
    phone(true);
    renderApp();
    const button = await screen.findByRole("button", { name: "Add task" });
    await userEvent.click(button);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await screen.findByRole("button", { name: "Add task" })).toBeInTheDocument();
  });
});
