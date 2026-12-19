import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Task } from "@week/shared";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type WeekApi } from "@/api/client";
import { ApiProvider } from "@/api/context";
import { App } from "../../app";
import { createQueryClient } from "../session/session-expiry";
import { resetDefaultStore } from "./use-capture-queue";

/** A server double that dedupes by Idempotency-Key, like the real API, and can be switched. */
function makeServer() {
  const tasks: Task[] = [];
  const keys = new Map<string, Task>();
  const state = {
    mode: "up" as "up" | "offline" | "down" | "signed-out" | "reject",
    calls: [] as { title: string; key?: string; plannedDate?: string }[],
    loggedOut: false,
  };
  const api = {
    session: async () => (state.loggedOut ? null : { email: "me@example.com" }),
    logout: async () => {
      state.loggedOut = true;
    },
    listTasks: async () => {
      if (state.mode === "offline") throw new ApiError(0, "could not reach the server");
      return [...tasks];
    },
    listArchived: async () => [],
    rolloverNotice: async () => 0,
    createTask: async (
      input: { title: string; plannedDate?: string },
      options?: { idempotencyKey?: string },
    ) => {
      state.calls.push({
        title: input.title,
        key: options?.idempotencyKey,
        plannedDate: input.plannedDate,
      });
      if (state.mode === "offline") throw new ApiError(0, "could not reach the server");
      if (state.mode === "down") throw new ApiError(503, "service unavailable");
      if (state.mode === "signed-out") throw new ApiError(401, "sign in required");
      if (state.mode === "reject") throw new ApiError(422, "title is not allowed");
      const key = options?.idempotencyKey;
      const seen = key ? keys.get(key) : undefined;
      if (seen) return seen;
      const created = {
        id: crypto.randomUUID(),
        title: input.title,
        notes: "",
        quadrant: "do",
        plannedDate: input.plannedDate ?? null,
        status: "todo",
        position: 0,
        createdAt: "2026-12-01T10:00:00.000Z",
        updatedAt: "2026-12-01T10:00:00.000Z",
        archivedAt: null,
      } as Task;
      tasks.push(created);
      if (key) keys.set(key, created);
      return created;
    },
  } as unknown as WeekApi;
  return { api, state, tasks };
}

function renderApp(api: WeekApi) {
  return render(
    <ApiProvider api={api}>
      <QueryClientProvider client={createQueryClient()}>
        <App history={createMemoryHistory({ initialEntries: ["/backlog"] })} />
      </QueryClientProvider>
    </ApiProvider>,
  );
}

function setOnline(online: boolean) {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
}

async function add(title: string) {
  await userEvent.type(await screen.findByLabelText("New task"), `${title}{Enter}`);
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  resetDefaultStore();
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function clickSignOut() {
  await userEvent.click(screen.getByRole("button", { name: /^Account menu/ }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
}

describe("offline capture", () => {
  it("keeps tasks added offline as waiting, then syncs each once when back online", async () => {
    const server = makeServer();
    renderApp(server.api);
    await screen.findByLabelText("New task");
    server.state.mode = "offline";
    setOnline(false);

    await add("First");
    await add("Second");

    const list = await screen.findByRole("list", { name: "Waiting to sync" });
    await waitFor(() => expect(within(list).getAllByText("waiting to sync")).toHaveLength(2));
    expect(await screen.findByText("2 waiting to sync")).toBeInTheDocument();
    expect(server.state.calls).toHaveLength(0); // offline: not even tried

    server.state.mode = "up";
    setOnline(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });

    await waitFor(() => expect(screen.queryByRole("list", { name: "Waiting to sync" })).toBeNull());
    expect(await screen.findByText("Synced")).toBeInTheDocument();
    expect(server.tasks.map((t) => t.title)).toEqual(["First", "Second"]);
    expect(server.state.calls).toHaveLength(2);
  });

  it("keeps the chosen day offline, shows it on that day, and syncs once with the day", async () => {
    const server = makeServer();
    // A task already exists, so Week shows its days instead of the welcome screen.
    server.tasks.push({
      id: "seed",
      title: "Seed",
      notes: "",
      quadrant: "do",
      plannedDate: null,
      status: "todo",
      position: 0,
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:00:00.000Z",
      archivedAt: null,
      spaceId: "s",
    } as Task);
    render(
      <ApiProvider api={server.api}>
        <QueryClientProvider client={createQueryClient()}>
          <App history={createMemoryHistory({ initialEntries: ["/week"] })} />
        </QueryClientProvider>
      </ApiProvider>,
    );
    await screen.findAllByRole("button", { name: /^Add a task to/ });
    server.state.mode = "offline";
    setOnline(false);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(
      new Date(),
    );
    const addButtons = await screen.findAllByRole("button", { name: /^Add a task to/ });
    await userEvent.click(addButtons[0] as HTMLElement);
    const picker = screen.getByRole("combobox", { name: "Day" });
    const planned = (picker as HTMLSelectElement).value;
    expect(planned).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(planned >= today).toBe(true);
    await userEvent.type(screen.getByLabelText("New task"), "Dated{Enter}");
    const list = await screen.findByRole("list", { name: "Waiting to sync" });
    expect(within(list).getByText("Dated")).toBeInTheDocument();

    server.state.mode = "up";
    setOnline(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(server.tasks).toHaveLength(2));
    expect(server.tasks[1]?.plannedDate).toBe(planned);
    expect(server.state.calls.map((c) => c.plannedDate)).toEqual([planned]);
  });

  it("queues a task when the server is down and sends it later with the same key", async () => {
    const server = makeServer();
    renderApp(server.api);
    await screen.findByLabelText("New task");
    server.state.mode = "down";
    await add("Later");

    expect(await screen.findByText("1 waiting to sync")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    const firstKey = server.state.calls[0]?.key;
    expect(firstKey).toBeTruthy();

    server.state.mode = "up";
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(server.tasks).toHaveLength(1));
    // Backoff: the first sync right after the failure is not due yet, so focus alone may wait.
    // Either way the key never changes and only one task exists.
    expect(new Set(server.state.calls.map((c) => c.key))).toEqual(new Set([firstKey]));
  });

  it("does not queue a task the server rejects at once", async () => {
    const server = makeServer();
    renderApp(server.api);
    await screen.findByLabelText("New task");
    server.state.mode = "reject";
    await add("Nope");
    expect(await screen.findByRole("alert")).toHaveTextContent("title is not allowed");
    expect(screen.queryByText(/waiting to sync/)).toBeNull();
  });

  it("keeps a task the server rejects during sync, with an error and Retry", async () => {
    const server = makeServer();
    renderApp(server.api);
    await screen.findByLabelText("New task");
    server.state.mode = "offline";
    setOnline(false);
    await add("Picky");
    await screen.findByText("1 waiting to sync");

    server.state.mode = "reject";
    setOnline(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    const status = await screen.findByRole("region", { name: "Sync status" });
    const alert = await within(status).findByRole("alert");
    expect(alert).toHaveTextContent("Could not sync “Picky”: title is not allowed");
    expect(screen.queryByText("1 waiting to sync")).toBeNull();

    server.state.mode = "up";
    await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(server.tasks.map((t) => t.title)).toEqual(["Picky"]));
    await waitFor(() => expect(screen.queryByText(/Could not sync/)).toBeNull());
  });

  it("a signed-out session during sync keeps the task and goes to the sign-in screen", async () => {
    const server = makeServer();
    renderApp(server.api);
    await screen.findByLabelText("New task");
    server.state.mode = "offline";
    setOnline(false);
    await add("Kept");
    await screen.findByText("1 waiting to sync");

    server.state.mode = "signed-out";
    setOnline(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(await screen.findByText(/session expired/i)).toBeInTheDocument();
    expect(server.tasks).toHaveLength(0);
  });

  it("does not lose a queued task across a reload", async () => {
    const server = makeServer();
    const first = renderApp(server.api);
    await screen.findByLabelText("New task");
    server.state.mode = "offline";
    setOnline(false);
    await add("Survivor");
    await screen.findByText("1 waiting to sync");
    first.unmount();
    resetDefaultStore(); // a fresh page: only IndexedDB remembers

    renderApp(server.api);
    expect(await screen.findByText("1 waiting to sync")).toBeInTheDocument();
    expect(screen.getByText("Survivor")).toBeInTheDocument();

    server.state.mode = "up";
    setOnline(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(server.tasks.map((t) => t.title)).toEqual(["Survivor"]));
  });

  it("warns before signing out with tasks waiting, and discards them on confirm", async () => {
    const server = makeServer();
    renderApp(server.api);
    await screen.findByLabelText("New task");
    server.state.mode = "offline";
    setOnline(false);
    await add("Unsent");
    await screen.findByText("1 waiting to sync");

    await clickSignOut();
    expect(screen.getByText(/1 task has not synced yet/)).toBeInTheDocument();
    expect(server.state.loggedOut).toBe(false);

    await userEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    expect(screen.getByText("1 waiting to sync")).toBeInTheDocument();

    await clickSignOut();
    await userEvent.click(screen.getByRole("button", { name: "Sign out and discard" }));
    await waitFor(() => expect(server.state.loggedOut).toBe(true));
    expect(
      await screen.findByRole("link", { name: /^sign in( with google)?$/i }),
    ).toBeInTheDocument();
  });

  it("signs out without a warning when nothing waits", async () => {
    const server = makeServer();
    renderApp(server.api);
    await screen.findByLabelText("New task");
    await clickSignOut();
    await waitFor(() => expect(server.state.loggedOut).toBe(true));
  });

  it("does not show or send another user's queue", async () => {
    const server = makeServer();
    const first = renderApp(server.api);
    await screen.findByLabelText("New task");
    server.state.mode = "offline";
    setOnline(false);
    await add("Mine");
    await screen.findByText("1 waiting to sync");
    first.unmount();
    resetDefaultStore();

    server.state.mode = "up";
    setOnline(true);
    const other = makeServer();
    other.api.session = async () => ({ email: "other@example.com" });
    renderApp(other.api);
    await screen.findByLabelText("New task");
    expect(screen.queryByText(/waiting to sync/)).toBeNull();
    expect(other.state.calls).toHaveLength(0);
    expect(server.tasks).toHaveLength(0);
  });
});
