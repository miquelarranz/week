import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Task } from "@week/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type WeekApi } from "./api/client";
import { ApiProvider } from "./api/context";
import { App } from "./app";
import { createQueryClient } from "./features/session/session-expiry";

const NOW = "2026-12-01T10:00:00.000Z";
const task = (title: string, id = title): Task => ({
  id,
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

class FakeRecognition {
  static last: FakeRecognition | null = null;
  static count = 0;
  lang = "";
  interimResults = false;
  continuous = false;
  onresult: ((e: { results: { transcript: string }[][] }) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
  abort = vi.fn();
  constructor() {
    FakeRecognition.last = this;
    FakeRecognition.count++;
  }
  partial(text: string) {
    this.onresult?.({ results: [[{ transcript: text }]] });
  }
  say(text: string) {
    this.partial(text);
    this.onend?.();
  }
  fail(error: string) {
    this.onerror?.({ error });
    this.onend?.();
  }
}

function phone() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

function renderApp(overrides: Partial<WeekApi> = {}) {
  const api = {
    session: async () => ({ email: "me@example.com", name: "Me" }),
    logout: async () => undefined,
    listTasks: async () => [],
    createTask: vi.fn(async ({ title }: { title: string }) => task(title, "new-1")),
    deleteTask: vi.fn(async () => undefined),
    listArchived: async () => [],
    rolloverNotice: async () => 0,
    ...overrides,
  } as unknown as WeekApi;
  render(
    <ApiProvider api={api}>
      <QueryClientProvider client={createQueryClient()}>
        <App history={createMemoryHistory({ initialEntries: ["/today"] })} />
      </QueryClientProvider>
    </ApiProvider>,
  );
  return api;
}

const mic = () => screen.findByRole("button", { name: "Dictate a task" });

beforeEach(() => {
  localStorage.clear();
  FakeRecognition.last = null;
  FakeRecognition.count = 0;
  vi.stubGlobal("SpeechRecognition", FakeRecognition);
  phone();
});
afterEach(() => vi.unstubAllGlobals());

describe("voice capture button", () => {
  it("sits on the phone with the add button", async () => {
    renderApp();
    expect(await mic()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add task" })).toBeInTheDocument();
  });

  it("shows a listening state with the live text, and a second tap stops", async () => {
    renderApp();
    await userEvent.click(await mic());
    expect(FakeRecognition.last?.interimResults).toBe(true);
    act(() => FakeRecognition.last?.partial("buy mi"));
    expect(await screen.findByText(/Listening… buy mi/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Stop dictation" }));
    expect(FakeRecognition.last?.stop).toHaveBeenCalled();
  });

  it("saves the phrase with default fields and offers Undo, which deletes it", async () => {
    const api = renderApp();
    await userEvent.click(await mic());
    act(() => FakeRecognition.last?.say("  buy milk "));
    expect(await screen.findByText(/Added: buy milk/)).toBeInTheDocument();
    expect(api.createTask).toHaveBeenCalledWith(
      { title: "buy milk" },
      { idempotencyKey: expect.any(String) },
    );
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(api.deleteTask).toHaveBeenCalledWith("new-1"));
    expect(screen.queryByText(/Added: buy milk/)).toBeNull();
  });

  it("queues offline and Undo discards the queued entry", async () => {
    const api = renderApp({
      createTask: vi.fn(async () => {
        throw new ApiError(0, "you're offline");
      }),
    });
    await userEvent.click(await mic());
    act(() => FakeRecognition.last?.say("offline idea"));
    expect(await screen.findByText(/Saved on this device: offline idea/)).toBeInTheDocument();
    expect(await screen.findByText("1 waiting to sync")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.queryByText("1 waiting to sync")).toBeNull());
    expect(api.deleteTask).not.toHaveBeenCalled();
  });

  it("saves nothing and says so when nothing was heard", async () => {
    const api = renderApp();
    await userEvent.click(await mic());
    act(() => FakeRecognition.last?.fail("no-speech"));
    expect(await screen.findByText("Didn't catch that.")).toBeInTheDocument();
    expect(api.createTask).not.toHaveBeenCalled();
  });

  it("explains a denied microphone and leaves + working", async () => {
    renderApp();
    await userEvent.click(await mic());
    act(() => FakeRecognition.last?.fail("not-allowed"));
    expect(await screen.findByText(/Microphone access was denied/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add task" }));
    expect(screen.getByRole("dialog", { name: "Capture a task" })).toBeInTheDocument();
  });

  it("explains itself when the browser has no speech recognition", async () => {
    vi.unstubAllGlobals();
    phone();
    renderApp();
    await userEvent.click(await mic());
    expect(await screen.findByText(/Dictation isn't available/)).toBeInTheDocument();
  });

  it("opens the capture sheet with the text when recognition breaks mid-way", async () => {
    renderApp();
    await userEvent.click(await mic());
    act(() => {
      FakeRecognition.last?.partial("half a thought");
      FakeRecognition.last?.fail("network");
    });
    const dialog = await screen.findByRole("dialog", { name: "Capture a task" });
    expect(within(dialog).getByRole("textbox", { name: "New task" })).toHaveValue("half a thought");
  });

  it("keeps the text in the sheet when the save fails", async () => {
    renderApp({
      createTask: vi.fn(async () => {
        throw new ApiError(422, "title is not allowed");
      }),
    });
    await userEvent.click(await mic());
    act(() => FakeRecognition.last?.say("bad one"));
    const dialog = await screen.findByRole("dialog", { name: "Capture a task" });
    expect(within(dialog).getByRole("textbox", { name: "New task" })).toHaveValue("bad one");
  });

  it("cuts a very long transcript to 200 characters", async () => {
    const api = renderApp();
    await userEvent.click(await mic());
    act(() => FakeRecognition.last?.say("x".repeat(500)));
    await waitFor(() => expect(api.createTask).toHaveBeenCalled());
    expect(vi.mocked(api.createTask).mock.calls[0]?.[0].title).toHaveLength(200);
  });

  it("starts one dictation at a time and stops the mic when the page is hidden", async () => {
    renderApp();
    await userEvent.click(await mic());
    expect(FakeRecognition.count).toBe(1);
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(FakeRecognition.last?.abort).toHaveBeenCalled();
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  });
});
