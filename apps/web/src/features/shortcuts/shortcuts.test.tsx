import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openMore } from "@/test-nav";
import type { WeekApi } from "../../api/client";
import { ApiProvider } from "../../api/context";
import { createMockApi } from "../../api/mock-api";
import { App } from "../../app";
import { createQueryClient } from "../session/session-expiry";
import { GO_TIMEOUT_MS } from "./shortcut-keys";

const NOW = new Date("2026-12-02T10:00:00Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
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
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderApp(path = "/backlog") {
  const api: WeekApi = createMockApi(() => NOW);
  render(
    <ApiProvider api={api}>
      <QueryClientProvider client={createQueryClient()}>
        <App history={createMemoryHistory({ initialEntries: [path] })} />
      </QueryClientProvider>
    </ApiProvider>,
  );
}

const pageTitle = () => screen.getByRole("heading", { level: 1 }).textContent;
const ready = () => screen.findByText("Read a book chapter");
const spaceButtons = () =>
  within(screen.getByRole("group", { name: "Spaces" })).getAllByRole("button");

describe("go to shortcuts (G then a key)", () => {
  it.each([
    ["w", "Week"],
    ["m", "Matrix"],
    ["r", "Triage"],
    ["a", "Archive"],
    ["s", "Settings"],
  ])("G then %s opens %s", async (key, title) => {
    renderApp();
    await ready();
    await userEvent.keyboard(`g${key}`);
    await waitFor(() => expect(pageTitle()).toBe(title));
  });

  it("G then B goes back to the backlog", async () => {
    renderApp("/");
    await screen.findByText("Write the weekly report");
    await userEvent.keyboard("gb");
    await waitFor(() => expect(pageTitle()).toBe("Backlog"));
  });

  it("shows the keys next to the views and spaces after G, and hides them after the next key", async () => {
    renderApp();
    await ready();
    expect(screen.queryAllByTestId("go-key")).toHaveLength(0);
    await openMore();
    await userEvent.keyboard("g");
    const views = screen.getByRole("navigation", { name: "Views" });
    expect(
      within(views)
        .getAllByTestId("go-key")
        .map((k) => k.textContent),
    ).toEqual(["W", "B", "M", "R", "A"]);
    const spaces = screen.getByRole("group", { name: "Spaces" });
    expect(
      within(spaces)
        .getAllByTestId("go-key")
        .map((k) => k.textContent),
    ).toEqual(["0", "1", "2"]);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryAllByTestId("go-key")).toHaveLength(0);
    // The sequence is over: T alone does nothing.
    await userEvent.keyboard("t");
    expect(pageTitle()).toBe("Backlog");
  });

  it("hides the keys again when nothing follows G", async () => {
    renderApp();
    await ready();
    await userEvent.keyboard("g");
    expect(screen.getAllByTestId("go-key").length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.queryAllByTestId("go-key")).toHaveLength(0), {
      timeout: GO_TIMEOUT_MS + 1000,
    });
  });

  it("G then a number picks that space, 0 is All", async () => {
    renderApp();
    await ready();
    await userEvent.keyboard("g2");
    await waitFor(() => expect(spaceButtons()[2]).toHaveAttribute("aria-pressed", "true"));
    expect(screen.queryByText("Read a book chapter")).not.toBeInTheDocument();
    await userEvent.keyboard("g0");
    await waitFor(() => expect(spaceButtons()[0]).toHaveAttribute("aria-pressed", "true"));
    // No space 9: nothing changes.
    await userEvent.keyboard("g9");
    expect(spaceButtons()[0]).toHaveAttribute("aria-pressed", "true");
  });

  it("ignores the keys while typing, or with a modifier held", async () => {
    renderApp();
    await ready();
    await userEvent.type(screen.getByLabelText("New task"), "gt");
    expect(screen.getByLabelText("New task")).toHaveValue("gt");
    expect(pageTitle()).toBe("Backlog");
    await userEvent.click(document.body);
    await userEvent.keyboard("{Alt>}g{/Alt}t");
    expect(pageTitle()).toBe("Backlog");
  });
});

describe("keyboard shortcut list", () => {
  it("opens with ? and lists the shortcuts", async () => {
    renderApp();
    await ready();
    await userEvent.keyboard("?");
    const dialog = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    expect(within(dialog).getByText("Week")).toBeInTheDocument();
    expect(within(dialog).getByText("New task")).toBeInTheDocument();
    expect(within(dialog).getByText("Command palette")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });
});

describe("command palette", () => {
  const openPalette = async (keys = "{Meta>}k{/Meta}") => {
    await userEvent.keyboard(keys);
    return screen.findByRole("dialog", { name: "Command palette" });
  };

  it("opens with Cmd+K, filters as you type and goes to a view", async () => {
    renderApp();
    await ready();
    const dialog = await openPalette();
    const input = within(dialog).getByRole("combobox");
    expect(input).toHaveFocus();
    await userEvent.type(input, "matr");
    expect(
      within(dialog)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual([expect.stringContaining("Matrix")]);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(pageTitle()).toBe("Matrix"));
    expect(dialog).not.toBeInTheDocument();
  });

  it("opens with Ctrl+K even from a field, and Cmd+K closes it again", async () => {
    renderApp();
    await ready();
    await userEvent.click(screen.getByLabelText("New task"));
    const dialog = await openPalette("{Control>}k{/Control}");
    await userEvent.keyboard("{Meta>}k{/Meta}");
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it("opens from the sidebar search button", async () => {
    renderApp();
    await ready();
    await userEvent.click(screen.getByRole("button", { name: /search/i }));
    expect(await screen.findByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
  });

  it("switches the space", async () => {
    renderApp();
    await ready();
    const dialog = await openPalette();
    await userEvent.type(within(dialog).getByRole("combobox"), "work");
    await userEvent.click(within(dialog).getByRole("option", { name: /work/i }));
    await waitFor(() => expect(spaceButtons()[2]).toHaveAttribute("aria-pressed", "true"));
  });

  it("runs actions: new task and the theme", async () => {
    renderApp();
    await ready();
    let dialog = await openPalette();
    await userEvent.type(within(dialog).getByRole("combobox"), "dark");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(document.documentElement).toHaveClass("dark"));
    // The sidebar switch follows the change made elsewhere.
    expect(screen.getByRole("button", { name: "Switch to light theme" })).toBeInTheDocument();

    dialog = await openPalette();
    await userEvent.type(within(dialog).getByRole("combobox"), "new task");
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByRole("dialog", { name: "Capture a task" })).toBeInTheDocument();
  });

  it("finds tasks by title and opens one", async () => {
    renderApp();
    await ready();
    const dialog = await openPalette();
    // The task list only shows once something is typed.
    expect(within(dialog).queryByRole("group", { name: "Tasks" })).not.toBeInTheDocument();
    await userEvent.type(within(dialog).getByRole("combobox"), "dentist");
    await userEvent.click(
      within(dialog).getByRole("option", { name: /book a dentist appointment/i }),
    );
    expect(await screen.findByDisplayValue("Book a dentist appointment")).toBeInTheDocument();
  });

  it("says when nothing matches", async () => {
    renderApp();
    await ready();
    const dialog = await openPalette();
    await userEvent.type(within(dialog).getByRole("combobox"), "zzzz");
    expect(within(dialog).getByText("No results")).toBeInTheDocument();
  });
});
