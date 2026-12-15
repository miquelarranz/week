import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type WeekApi } from "../../api/client";
import { ApiProvider } from "../../api/context";
import { createQueryClient } from "../session/session-expiry";
import { BACKLOG, dayForKey } from "./day-picker";
import { QuickAdd } from "./quick-add";

// Wednesday 2026-12-16.
const TODAY = "2026-12-16";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-16T09:00:00Z"));
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe("dayForKey", () => {
  it("maps 1-7 to Mon-Sun of this week, never to a past day", () => {
    expect(dayForKey("3", TODAY)).toBe("2026-12-16");
    expect(dayForKey("7", TODAY)).toBe("2026-12-20");
    expect(dayForKey("1", TODAY)).toBeUndefined();
    expect(dayForKey("2", TODAY)).toBeUndefined();
  });
  it("maps 0 and B to backlog and T to today", () => {
    expect(dayForKey("0", TODAY)).toBe(BACKLOG);
    expect(dayForKey("b", TODAY)).toBe(BACKLOG);
    expect(dayForKey("B", TODAY)).toBe(BACKLOG);
    expect(dayForKey("t", TODAY)).toBe(TODAY);
  });
  it("ignores other keys", () => {
    expect(dayForKey("8", TODAY)).toBeUndefined();
    expect(dayForKey("x", TODAY)).toBeUndefined();
    expect(dayForKey("Enter", TODAY)).toBeUndefined();
  });
});

function setup(createTask: WeekApi["createTask"], plannedDate?: string) {
  const api = { createTask, listTasks: async () => [] } as unknown as WeekApi;
  render(
    <ApiProvider api={api}>
      <QueryClientProvider client={createQueryClient()}>
        <QuickAdd plannedDate={plannedDate ?? null} />
      </QueryClientProvider>
    </ApiProvider>,
  );
  return screen.getByRole("combobox", { name: "Day" });
}

const ok = vi.fn(async (input: { title: string; plannedDate?: string }) => ({
  id: "1",
  title: input.title,
  notes: "",
  quadrant: "do" as const,
  plannedDate: input.plannedDate ?? null,
  status: "todo" as const,
  position: 0,
  createdAt: "2026-12-16T10:00:00.000Z",
  updatedAt: "2026-12-16T10:00:00.000Z",
  archivedAt: null,
  spaceId: "s",
}));

describe("day picker in the new-task box", () => {
  beforeEach(() => {
    ok.mockClear();
  });

  it("defaults to Backlog and adds without a day", async () => {
    const picker = setup(ok);
    expect(picker).toHaveValue(BACKLOG);
    await userEvent.type(screen.getByLabelText("New task"), "Plain{Enter}");
    await waitFor(() => expect(ok).toHaveBeenCalled());
    expect(ok.mock.calls[0]?.[0]).not.toHaveProperty("plannedDate");
  });

  it("starts on the given day and sends it", async () => {
    const picker = setup(ok, "2026-12-18");
    expect(picker).toHaveValue("2026-12-18");
    await userEvent.type(screen.getByLabelText("New task"), "Friday{Enter}");
    await waitFor(() => expect(ok).toHaveBeenCalled());
    expect(ok.mock.calls[0]?.[0]).toMatchObject({ title: "Friday", plannedDate: "2026-12-18" });
  });

  it("selects with the shortcut keys and announces it", async () => {
    const picker = setup(ok);
    picker.focus();
    await userEvent.keyboard("5");
    expect(picker).toHaveValue("2026-12-18");
    expect(screen.getByText(/Planned for Fri 18 Dec/)).toBeInTheDocument();
    await userEvent.keyboard("t");
    expect(picker).toHaveValue(TODAY);
    await userEvent.keyboard("b");
    expect(picker).toHaveValue(BACKLOG);
    expect(screen.getByText("Goes to the backlog")).toBeInTheDocument();
    await userEvent.keyboard("6");
    await userEvent.keyboard("0");
    expect(picker).toHaveValue(BACKLOG);
  });

  it("ignores a past weekday and offers it disabled", async () => {
    const picker = setup(ok);
    picker.focus();
    await userEvent.keyboard("1");
    expect(picker).toHaveValue(BACKLOG);
    expect(screen.getByRole("option", { name: "Mon 14 Dec" })).toBeDisabled();
  });

  it("never changes the picker while typing in the title", async () => {
    const picker = setup(ok);
    await userEvent.type(screen.getByLabelText("New task"), "5 b t 0 buy 3 eggs");
    expect(picker).toHaveValue(BACKLOG);
    expect(screen.getByLabelText("New task")).toHaveValue("5 b t 0 buy 3 eggs");
  });

  it("keeps the title and the day when the add fails", async () => {
    const fail = vi.fn(async () => {
      throw new ApiError(422, "title is not allowed");
    });
    const picker = setup(fail as unknown as WeekApi["createTask"]);
    picker.focus();
    await userEvent.keyboard("5");
    await userEvent.type(screen.getByLabelText("New task"), "Doomed{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("title is not allowed");
    expect(screen.getByLabelText("New task")).toHaveValue("Doomed");
    expect(picker).toHaveValue("2026-12-18");
  });
});
