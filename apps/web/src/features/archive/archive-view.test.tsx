import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Task } from "@week/shared";
import { describe, expect, it, vi } from "vitest";
import { ApiError, type WeekApi } from "../../api/client";
import { ApiProvider } from "../../api/context";
import { createMockApi } from "../../api/mock-api";
import { Backlog } from "../tasks/backlog";
import { PendingDeleteProvider } from "../tasks/pending-delete";
import { ArchiveView } from "./archive-view";

const NOW = new Date("2026-12-02T10:00:00Z");

function setup(overrides: Partial<WeekApi> = {}, ui: React.ReactNode = <ArchiveView />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const api: WeekApi = { ...createMockApi(() => NOW), ...overrides };
  render(
    <QueryClientProvider client={client}>
      <ApiProvider api={api}>
        <PendingDeleteProvider>{ui}</PendingDeleteProvider>
      </ApiProvider>
    </QueryClientProvider>,
  );
  return api;
}

describe("ArchiveView", () => {
  it("lists archived tasks newest first", async () => {
    setup();
    const items = await screen.findAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringContaining("Renew the passport"),
      expect.stringContaining("Send the tax forms"),
    ]);
  });

  it("restores a task and it leaves the archive", async () => {
    const api = setup();
    await userEvent.click(
      await screen.findByRole("button", { name: "Restore Renew the passport" }),
    );
    await waitFor(() => expect(screen.queryByText("Renew the passport")).toBeNull());
    expect((await api.listTasks()).map((t) => t.title)).toContain("Renew the passport");
  });

  it("shows an empty state", async () => {
    setup({ listArchived: async () => [] });
    expect(await screen.findByText(/nothing archived yet/i)).toBeTruthy();
  });

  it("shows loading, then an error with a retry", async () => {
    const listArchived = vi
      .fn<WeekApi["listArchived"]>()
      .mockRejectedValueOnce(new ApiError(0, "could not reach the server"))
      .mockResolvedValue([]);
    setup({ listArchived });
    expect(screen.getByText("Loading…")).toBeTruthy();
    expect((await screen.findByRole("alert")).textContent).toContain("could not reach the server");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/nothing archived yet/i)).toBeTruthy();
  });

  it("keeps the task and shows a message when the restore fails", async () => {
    setup({
      restoreTask: async () => {
        throw new ApiError(500, "boom");
      },
    });
    await userEvent.click(
      await screen.findByRole("button", { name: "Restore Renew the passport" }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    expect(screen.getByText("Renew the passport")).toBeTruthy();
  });

  it.each([404, 409])("treats a %i on restore as already restored elsewhere", async (status) => {
    let archived: Task[] | null = null;
    const base = createMockApi(() => NOW);
    setup({
      listArchived: async () => {
        archived ??= await base.listArchived();
        return archived;
      },
      restoreTask: async () => {
        archived = [];
        throw new ApiError(status, "gone");
      },
    });
    await userEvent.click(
      await screen.findByRole("button", { name: "Restore Renew the passport" }),
    );
    await waitFor(() => expect(screen.queryByText("Renew the passport")).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Done list archive note", () => {
  it("links to the archive when tasks are archived", async () => {
    const open = vi.fn();
    setup({}, <Backlog onOpen={() => undefined} onOpenArchive={open} />);
    expect(await screen.findByText(/2 older tasks are archived/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "View the archive" }));
    expect(open).toHaveBeenCalled();
  });

  it("shows no note when nothing is archived", async () => {
    setup(
      { listArchived: async () => [] },
      <Backlog onOpen={() => undefined} onOpenArchive={() => undefined} />,
    );
    await screen.findByText("Pay the electricity bill");
    expect(screen.queryByText(/archived/)).toBeNull();
  });
});
