import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type WeekApi } from "../../api/client";
import { ApiProvider } from "../../api/context";
import { createMockApi } from "../../api/mock-api";
import { App } from "../../app";
import { createQueryClient } from "../session/session-expiry";
import { deriveAccent } from "./space-accent";
import { SPACE_STORAGE_KEY } from "./use-spaces";

const NOW = new Date("2026-12-02T10:00:00Z");
const PERSONAL = "01900000-0000-7000-8000-0000000000e1";
const WORK = "01900000-0000-7000-8000-0000000000e2";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  localStorage.clear();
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

function renderApp(path = "/", overrides: Partial<WeekApi> = {}) {
  const api: WeekApi = { ...createMockApi(() => NOW), ...overrides };
  const view = render(
    <ApiProvider api={api}>
      <QueryClientProvider client={createQueryClient()}>
        <App history={createMemoryHistory({ initialEntries: [path] })} />
      </QueryClientProvider>
    </ApiProvider>,
  );
  return { api, ...view };
}

const chip = (name: string) => screen.findByRole("button", { name });

describe("space switcher", () => {
  it("shows every space in All, with a marker per task", async () => {
    renderApp();
    expect(await screen.findByText("Read a book chapter")).toBeInTheDocument();
    expect(screen.getByText("Clean the inbox")).toBeInTheDocument();
    const marks = screen.getAllByTestId("space-mark").map((m) => m.textContent);
    expect(marks).toContain("Space: Work");
    expect(marks).toContain("Space: Personal");
  });

  it("filters the backlog to one space and drops the markers", async () => {
    renderApp();
    await userEvent.click(await chip("Work"));
    expect(await screen.findByText("Clean the inbox")).toBeInTheDocument();
    expect(screen.queryByText("Read a book chapter")).not.toBeInTheDocument();
    expect(screen.queryByTestId("space-mark")).not.toBeInTheDocument();
  });

  it.each([
    ["/today", "Write the weekly report", "Book a dentist appointment"],
    ["/week", "Write the weekly report", "Plan the summer trip"],
    ["/matrix", "Write the weekly report", "Water the plants"],
    ["/triage", "Clean the inbox", "Read a book chapter"],
    ["/archive", "Send the tax forms", "Renew the passport"],
  ])("filters %s", async (path, inWork, inPersonal) => {
    renderApp(path);
    await userEvent.click(await chip("Work"));
    expect(await screen.findByText(inWork)).toBeInTheDocument();
    expect(screen.queryByText(inPersonal)).not.toBeInTheDocument();
  });

  it("remembers the choice after a reload", async () => {
    const first = renderApp();
    await userEvent.click(await chip("Work"));
    expect(localStorage.getItem(SPACE_STORAGE_KEY)).toBe(WORK);
    first.unmount();
    renderApp();
    expect(await screen.findByText("Clean the inbox")).toBeInTheDocument();
    expect(screen.queryByText("Read a book chapter")).not.toBeInTheDocument();
  });

  it("falls back to All when the stored space is gone or archived", async () => {
    localStorage.setItem(SPACE_STORAGE_KEY, "01900000-0000-7000-8000-0000000000ff");
    renderApp();
    expect(await screen.findByText("Read a book chapter")).toBeInTheDocument();
    expect(screen.getByText("Clean the inbox")).toBeInTheDocument();
    await waitFor(() => expect(localStorage.getItem(SPACE_STORAGE_KEY)).toBe("all"));
  });

  it("overrides the accent in one space and restores it in All", async () => {
    renderApp();
    const root = document.documentElement;
    await userEvent.click(await chip("Personal"));
    await waitFor(() => expect(root.style.getPropertyValue("--accent")).not.toBe(""));
    expect(root.style.getPropertyValue("--accent-foreground")).toMatch(/^#/);
    await userEvent.click(await chip("All"));
    await waitFor(() => expect(root.style.getPropertyValue("--accent")).toBe(""));
  });
});

describe("deriveAccent", () => {
  it("keeps an accent that already reads on the background", () => {
    expect(deriveAccent("#2b5bdc", "#f4f6f8").accent).toBe("#2b5bdc");
  });

  it("lightens a dark accent on a dark background and picks a readable foreground", () => {
    const { accent, foreground } = deriveAccent("#1a2a6c", "#0f1117");
    expect(accent).not.toBe("#1a2a6c");
    expect(foreground).toMatch(/^#/);
  });
});

describe("quick add into a space", () => {
  it("creates in the active space", async () => {
    const { api } = renderApp();
    const createTask = vi.spyOn(api, "createTask");
    await userEvent.click(await chip("Work"));
    expect(await screen.findByText("Adds to Work")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("New task"), "Plan the offsite");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(createTask).toHaveBeenCalled());
    expect(createTask.mock.calls[0]?.[0]).toMatchObject({
      title: "Plan the offsite",
      spaceId: WORK,
    });
  });

  it("says it uses the default space in All", async () => {
    const { api } = renderApp();
    const createTask = vi.spyOn(api, "createTask");
    expect(await screen.findByText("Adds to Personal (default space)")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("New task"), "Buy stamps");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(createTask).toHaveBeenCalled());
    expect(createTask.mock.calls[0]?.[0]).toMatchObject({ spaceId: PERSONAL });
  });
});

describe("new task sheet", () => {
  const openSheet = async () => {
    await userEvent.click(await screen.findByRole("button", { name: /new task/i }));
    return screen.findByRole("dialog", { name: "Capture a task" });
  };

  it("picks the space, defaulting to the default space in All", async () => {
    const { api } = renderApp("/week");
    const createTask = vi.spyOn(api, "createTask");
    await openSheet();
    const space = await screen.findByRole("combobox", { name: "Space" });
    await waitFor(() => expect(space).toHaveValue(PERSONAL));
    await userEvent.selectOptions(space, "Work");
    await userEvent.type(screen.getByLabelText("New task"), "Book the venue{Enter}");
    await waitFor(() => expect(createTask).toHaveBeenCalled());
    expect(createTask.mock.calls[0]?.[0]).toMatchObject({ title: "Book the venue", spaceId: WORK });
  });

  it("defaults to the selected space", async () => {
    renderApp("/week");
    await userEvent.click(await chip("Work"));
    await openSheet();
    expect(await screen.findByRole("combobox", { name: "Space" })).toHaveValue(WORK);
  });

  it("plans the task for today when added from Today", async () => {
    const { api } = renderApp("/today");
    const setPlannedDate = vi.spyOn(api, "setPlannedDate");
    const dialog = await openSheet();
    expect(within(dialog).getByTitle("Planned for today")).toHaveTextContent("Today");
    await userEvent.type(screen.getByLabelText("New task"), "Call the plumber{Enter}");
    await waitFor(() =>
      expect(setPlannedDate).toHaveBeenCalledWith(expect.any(String), "2026-12-02"),
    );
    const main = screen.getByRole("main");
    expect(await within(main).findByText("Call the plumber")).toBeInTheDocument();
  });

  it("keeps the task in the backlog when planning it for today fails", async () => {
    renderApp("/today", {
      setPlannedDate: async () => {
        throw new ApiError(500, "planning failed");
      },
    });
    await openSheet();
    await userEvent.type(screen.getByLabelText("New task"), "Unplanned{Enter}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Capture a task" })).not.toBeInTheDocument(),
    );
    await userEvent.click(screen.getByRole("link", { name: "Backlog" }));
    expect(await screen.findByText("Unplanned")).toBeInTheDocument();
  });

  it("leaves the task in the backlog when added from another view", async () => {
    const { api } = renderApp("/week");
    const setPlannedDate = vi.spyOn(api, "setPlannedDate");
    const dialog = await openSheet();
    expect(within(dialog).getByTitle("Goes to the backlog")).toHaveTextContent("Backlog");
    await userEvent.type(screen.getByLabelText("New task"), "Someday task{Enter}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Capture a task" })).not.toBeInTheDocument(),
    );
    expect(setPlannedDate).not.toHaveBeenCalled();
  });
});

describe("move a task to another space", () => {
  it("moves it and it leaves the filtered view", async () => {
    renderApp();
    await userEvent.click(await chip("Personal"));
    await userEvent.click(await screen.findByRole("button", { name: "Back up the photos" }));
    await userEvent.selectOptions(await screen.findByLabelText("Space"), "Work");
    await waitFor(() => expect(screen.getByLabelText("Space")).toHaveValue(WORK));
    await userEvent.click(screen.getByRole("button", { name: /back to backlog/i }));
    expect(await screen.findByText("Read a book chapter")).toBeInTheDocument();
    expect(screen.queryByText("Back up the photos")).not.toBeInTheDocument();
    await userEvent.click(await chip("Work"));
    expect(await screen.findByText("Back up the photos")).toBeInTheDocument();
  });

  it("rolls back with an error when the move fails", async () => {
    renderApp("/", {
      setTaskSpace: async () => {
        throw new ApiError(404, "space not found");
      },
    });
    await userEvent.click(await screen.findByRole("button", { name: "Back up the photos" }));
    await userEvent.selectOptions(await screen.findByLabelText("Space"), "Work");
    expect(await screen.findByText(/could not move the task: space not found/i)).toBeVisible();
    expect(screen.getByLabelText("Space")).toHaveValue(PERSONAL);
  });
});
