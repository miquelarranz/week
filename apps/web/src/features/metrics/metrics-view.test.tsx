import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Metrics } from "@week/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type WeekApi } from "../../api/client";
import { ApiProvider } from "../../api/context";
import { createMockApi } from "../../api/mock-api";
import { App } from "../../app";
import { createQueryClient } from "../session/session-expiry";

const NOW = new Date("2026-12-27T10:00:00Z");
const WORK_ID = "01900000-0000-7000-8000-0000000000e2";

/** 12 weeks ending with the one of 21 Dec, all empty. */
function emptyMetrics(): Metrics {
  const first = Date.parse("2026-10-05T00:00:00Z");
  return {
    weeks: Array.from({ length: 12 }, (_, i) => ({
      weekStart: new Date(first + i * 7 * 86_400_000).toISOString().slice(0, 10),
      closed: 0,
      added: 0,
    })),
    closedByQuadrant: { do: 0, schedule: 0, delegate: 0, eliminate: 0 },
    backlog: {
      total: 0,
      age: { underOneWeek: 0, oneToFourWeeks: 0, oneToThreeMonths: 0, overThreeMonths: 0 },
    },
    thisWeek: { weekStart: "2026-12-21", planned: 0, done: 0 },
  };
}

function sample(): Metrics {
  const data = emptyMetrics();
  Object.assign(data.weeks[10] as Metrics["weeks"][number], { closed: 8, added: 9 });
  Object.assign(data.weeks[11] as Metrics["weeks"][number], { closed: 9, added: 7 });
  data.closedByQuadrant = { do: 44, schedule: 31, delegate: 12, eliminate: 10 };
  data.backlog = {
    total: 23,
    age: { underOneWeek: 5, oneToFourWeeks: 9, oneToThreeMonths: 6, overThreeMonths: 3 },
  };
  data.thisWeek = { weekStart: "2026-12-21", planned: 11, done: 8 };
  return data;
}

function renderPage(overrides: Partial<WeekApi> = {}) {
  const api: WeekApi = { ...createMockApi(() => NOW), ...overrides };
  render(
    <ApiProvider api={api}>
      <QueryClientProvider client={createQueryClient()}>
        <App history={createMemoryHistory({ initialEntries: ["/metrics"] })} />
      </QueryClientProvider>
    </ApiProvider>,
  );
  return api;
}

const card = async (name: string) => within(await screen.findByRole("group", { name }));
/** The text of each row of a list section. */
const rows = async (name: string) =>
  within(await screen.findByRole("region", { name }))
    .getAllByRole("listitem")
    .map((li) => li.textContent);

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("Metrics page", () => {
  it("shows the four numbers of this week", async () => {
    renderPage({ metrics: async () => sample() });
    expect(await screen.findByRole("heading", { level: 1, name: "Metrics" })).toBeTruthy();
    const closed = await card("Closed this week");
    expect(closed.getByText("9")).toBeTruthy();
    expect(closed.getByText("8 last week")).toBeTruthy();
    const added = await card("Added this week");
    expect(added.getByText("7")).toBeTruthy();
    expect(added.getByText("9 last week")).toBeTruthy();
    const planned = await card("Planned and done");
    expect(planned.getByText("73%")).toBeTruthy();
    expect(planned.getByText("8 of 11 planned")).toBeTruthy();
    const backlog = await card("In backlog");
    expect(backlog.getByText("23")).toBeTruthy();
    expect(backlog.getByText("3 older than 3 months")).toBeTruthy();
  });

  it("shows the 12 weeks, the quadrants and the backlog age, without a range switch", async () => {
    renderPage({ metrics: async () => sample() });
    const weeks = await rows("Closed and added per week");
    expect(weeks).toHaveLength(12);
    expect(weeks[0]).toContain("Week of 5 Oct: 0 closed, 0 added");
    expect(weeks[11]).toContain("Week of 21 Dec: 9 closed, 7 added");
    expect(await rows("Closed by quadrant")).toEqual([
      "Do44",
      "Schedule31",
      "Delegate12",
      "Eliminate10",
    ]);
    expect(await rows("Backlog age")).toEqual([
      "Under 1 week5",
      "1 to 4 weeks9",
      "1 to 3 months6",
      "Over 3 months3",
    ]);
    expect(screen.queryByRole("button", { name: /4 weeks|12 weeks|Year/ })).toBeNull();
  });

  it("shows a dash, not 0%, when nothing is planned this week", async () => {
    renderPage({ metrics: async () => emptyMetrics() });
    const planned = await card("Planned and done");
    expect(planned.getByText("—")).toBeTruthy();
    expect(planned.queryByText("0%")).toBeNull();
  });

  it("shows zeros and empty bars for a new account", async () => {
    renderPage({ metrics: async () => emptyMetrics() });
    expect((await card("Closed this week")).getByText("0")).toBeTruthy();
    expect((await card("In backlog")).getByText("0")).toBeTruthy();
    expect(await rows("Closed by quadrant")).toEqual([
      "Do0",
      "Schedule0",
      "Delegate0",
      "Eliminate0",
    ]);
    const bars = screen.getAllByTestId("bar");
    expect(bars).toHaveLength(12 * 2 + 4 + 4);
    for (const bar of bars) expect(bar.style.getPropertyValue("--share")).toBe("0");
  });

  it("scales each bar to the largest value of its chart", async () => {
    renderPage({ metrics: async () => sample() });
    const region = await screen.findByRole("region", { name: "Closed by quadrant" });
    const shares = within(region)
      .getAllByTestId("bar")
      .map((bar) => Number(bar.style.getPropertyValue("--share")));
    expect(shares[0]).toBe(1);
    expect(shares[1]).toBeCloseTo(31 / 44);
  });

  it("says it is loading", async () => {
    renderPage({ metrics: () => new Promise<Metrics>(() => {}) });
    expect(await screen.findByText("Loading…")).toBeTruthy();
  });

  it("shows an error with Try again, and recovers", async () => {
    const metrics = vi
      .fn<WeekApi["metrics"]>()
      .mockRejectedValueOnce(new ApiError(0, "you're offline"))
      .mockResolvedValue(sample());
    renderPage({ metrics });
    expect((await screen.findByRole("alert")).textContent).toContain("you're offline");
    expect(screen.queryByRole("group", { name: "Closed this week" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect((await card("Closed this week")).getByText("9")).toBeTruthy();
  });

  it("filters every number by the chosen Space", async () => {
    const metrics = vi.fn<WeekApi["metrics"]>(async (spaceId) =>
      spaceId ? emptyMetrics() : sample(),
    );
    renderPage({ metrics });
    expect((await card("Closed this week")).getByText("9")).toBeTruthy();
    await userEvent.click(await screen.findByRole("button", { name: "Work" }));
    await waitFor(() => expect(metrics).toHaveBeenLastCalledWith(WORK_ID));
    expect((await card("In backlog")).getByText("0")).toBeTruthy();
    expect(await rows("Closed by quadrant")).toEqual([
      "Do0",
      "Schedule0",
      "Delegate0",
      "Eliminate0",
    ]);
  });
});
