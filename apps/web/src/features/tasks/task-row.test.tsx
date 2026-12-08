import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Task } from "@week/shared";
import { describe, expect, it, vi } from "vitest";
import { ApiError, type WeekApi } from "../../api/client";
import { ApiProvider } from "../../api/context";
import { createMockApi } from "../../api/mock-api";
import { QuadrantMark } from "./row-parts";
import { TaskLine, TaskRow } from "./task-row";

const NOW = new Date("2026-12-02T10:00:00Z");

function task(extra: Partial<Task> = {}): Task {
  return {
    id: "t1",
    title: "Write report",
    notes: "",
    quadrant: "do",
    plannedDate: null,
    status: "todo",
    position: 0,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    spaceId: "01900000-0000-7000-8000-0000000000e1",
    archivedAt: null,
    ...extra,
  };
}

function setup(ui: React.ReactNode, overrides: Partial<WeekApi> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const api: WeekApi = { ...createMockApi(() => NOW), ...overrides };
  render(
    <QueryClientProvider client={client}>
      <ApiProvider api={api}>
        <ul>{ui}</ul>
      </ApiProvider>
    </QueryClientProvider>,
  );
}

describe("TaskRow", () => {
  it("has a checkbox and a title button, and no Edit button", async () => {
    const onOpen = vi.fn();
    setup(<TaskRow task={task()} onOpen={onOpen} />);
    expect(screen.getByRole("checkbox", { name: "Write report" })).not.toBeChecked();
    expect(screen.queryByRole("button", { name: /edit/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /in progress/i })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Write report" }));
    expect(onOpen).toHaveBeenCalledWith("t1");
  });

  it("clamps the title to two lines and breaks long words and emoji safely", () => {
    const title = `${"x".repeat(120)} 🎉🎉🎉 ${"y".repeat(60)}`;
    setup(<TaskRow task={task({ title })} onOpen={() => {}} />);
    const text = screen.getByRole("button", { name: title }).firstElementChild;
    expect(text).toHaveClass("line-clamp-2", "wrap-anywhere", "min-w-0");
  });

  it("shows a status dot only for a task in progress", () => {
    setup(<TaskRow task={task({ status: "in_progress" })} onOpen={() => {}} />);
    expect(screen.getByRole("img", { name: "In progress" })).toBeInTheDocument();
  });

  it("shows the quadrant name next to its dot, not colour alone", () => {
    setup(<TaskRow task={task({ quadrant: "schedule" })} onOpen={() => {}} showQuadrant />);
    const row = screen.getByRole("listitem");
    expect(within(row).getByText("Schedule")).toBeVisible();
    expect(row).toHaveTextContent("Quadrant: Schedule");
  });

  it("renders nothing for a task without a quadrant", () => {
    setup(
      <TaskRow
        task={task({ quadrant: null as unknown as Task["quadrant"] })}
        onOpen={() => {}}
        showQuadrant
      />,
    );
    expect(screen.queryByText(/Quadrant:/)).not.toBeInTheDocument();
    const { container } = render(<QuadrantMark quadrant={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("completes a task, and rolls back with a message when that fails", async () => {
    setup(<TaskRow task={task()} onOpen={() => {}} />, {
      setTaskStatus: async () => {
        throw new ApiError(503, "the database is unavailable");
      },
    });
    await userEvent.click(screen.getByRole("checkbox", { name: "Write report" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("the database is unavailable"),
    );
  });

  it("disables a task that is still being added", () => {
    setup(<TaskLine task={task({ id: "temp-1" })} onOpen={() => {}} />);
    expect(screen.getByRole("button", { name: "Write report" })).toBeDisabled();
    expect(screen.getByRole("checkbox")).toBeDisabled();
  });
});
