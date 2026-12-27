import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type WeekApi } from "../../api/client";
import { ApiProvider } from "../../api/context";
import { createQueryClient } from "../session/session-expiry";
import { Capture } from "./capture";

const KEYED = { idempotencyKey: expect.any(String) };

class FakeRecognition {
  static last: FakeRecognition | null = null;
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
  }
  say(text: string) {
    this.onresult?.({ results: [[{ transcript: text }]] });
    this.onend?.();
  }
  fail(error: string) {
    this.onerror?.({ error });
    this.onend?.();
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  FakeRecognition.last = null;
});

function api(overrides: Partial<WeekApi> = {}): WeekApi {
  return {
    session: async () => ({ email: "me@example.com" }),
    setTaskSpace: async () => {
      throw new ApiError(404, "space not found");
    },
    logout: async () => undefined,
    listTasks: async () => [],
    // Capture never changes a status; fail loudly if it ever starts to.
    updateTask: async () => {
      throw new Error("updateTask is not used by capture");
    },
    setTaskStatus: async () => {
      throw new Error("setTaskStatus is not used by capture");
    },
    rolloverNotice: async () => 0,
    dismissRolloverNotice: async () => undefined,
    metrics: async () => {
      throw new Error("not used");
    },
    listTokens: async () => [],
    listArchived: async () => [],
    restoreTask: async () => {
      throw new Error("not used");
    },
    createToken: async () => {
      throw new ApiError(500, "not used");
    },
    revokeToken: async () => undefined,
    setTimezone: async (timezone) => timezone,
    setTheme: async (theme) => theme,
    defaultSpaceId: async () => null,
    setDefaultSpace: async (id) => id,
    listSpaces: async () => [],
    createSpace: async () => {
      throw new Error("not used");
    },
    updateSpace: async () => {
      throw new Error("not used");
    },
    archiveSpace: async () => {
      throw new Error("not used");
    },
    setPlannedDate: async () => {
      throw new Error("setPlannedDate is not used by capture");
    },
    setQuadrant: async () => {
      throw new Error("setQuadrant is not used by capture");
    },
    deleteTask: async () => {
      throw new Error("deleteTask is not used by capture");
    },
    reorderTask: async () => {
      throw new Error("reorderTask is not used by capture");
    },
    createTask: vi.fn(async ({ title }) => ({
      id: "1",
      title,
      notes: "",
      quadrant: "do" as const,
      plannedDate: null,
      status: "todo" as const,
      position: 0,
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:00:00.000Z",
      spaceId: "01900000-0000-7000-8000-0000000000e1",
      archivedAt: null,
    })),
    ...overrides,
  };
}

function renderCapture(a: WeekApi) {
  return render(
    <ApiProvider api={a}>
      <QueryClientProvider client={createQueryClient()}>
        <Capture />
      </QueryClientProvider>
    </ApiProvider>,
  );
}

function withSpeech() {
  vi.stubGlobal("webkitSpeechRecognition", FakeRecognition);
}

describe("dictation", () => {
  it("saves what was said as a task with default fields", async () => {
    withSpeech();
    const a = api();
    renderCapture(a);
    await userEvent.click(screen.getByRole("button", { name: "Start dictation" }));
    expect(FakeRecognition.last?.start).toHaveBeenCalled();
    expect(screen.getByText("Listening…")).toBeInTheDocument();

    act(() => FakeRecognition.last?.say("  call the bank "));
    expect(await screen.findByText("Added to the backlog: call the bank")).toBeInTheDocument();
    expect(a.createTask).toHaveBeenCalledWith({ title: "call the bank" }, KEYED);
  });

  it("says so when the microphone is denied", async () => {
    withSpeech();
    const a = api();
    renderCapture(a);
    await userEvent.click(screen.getByRole("button", { name: "Start dictation" }));
    act(() => FakeRecognition.last?.fail("not-allowed"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/microphone access was denied/i);
    expect(a.createTask).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Or type it")).toBeInTheDocument();
  });

  it("does not create a task from empty dictation", async () => {
    withSpeech();
    const a = api();
    renderCapture(a);
    await userEvent.click(screen.getByRole("button", { name: "Start dictation" }));
    act(() => FakeRecognition.last?.say("   "));
    expect(await screen.findByRole("alert")).toHaveTextContent(/didn't catch anything/i);
    expect(a.createTask).not.toHaveBeenCalled();
  });

  it("treats a no-speech error as empty dictation", async () => {
    withSpeech();
    renderCapture(api());
    await userEvent.click(screen.getByRole("button", { name: "Start dictation" }));
    act(() => FakeRecognition.last?.fail("no-speech"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/didn't catch anything/i);
  });

  it("keeps the dictated text and shows an error when the network is down", async () => {
    withSpeech();
    const createTask = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(0, "could not reach the server"))
      .mockResolvedValue({});
    renderCapture(api({ createTask }));
    await userEvent.click(screen.getByRole("button", { name: "Start dictation" }));
    act(() => FakeRecognition.last?.say("water plants"));

    expect(await screen.findByRole("alert")).toHaveTextContent("could not reach the server");
    expect(screen.getByLabelText("Or type it")).toHaveValue("water plants");

    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByText("Added to the backlog: water plants")).toBeInTheDocument();
    expect(screen.getByLabelText("Or type it")).toHaveValue("");
  });
});

describe("text fallback", () => {
  it("explains and still works when speech recognition is unsupported", async () => {
    const a = api();
    renderCapture(a);
    expect(screen.getByText(/speech recognition isn't available/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /dictation/i })).not.toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Or type it"), "Buy milk{Enter}");
    await waitFor(() => expect(a.createTask).toHaveBeenCalledWith({ title: "Buy milk" }, KEYED));
    expect(await screen.findByText("Added to the backlog: Buy milk")).toBeInTheDocument();
  });

  it("does not add a blank title", async () => {
    const a = api();
    renderCapture(a);
    await userEvent.type(screen.getByLabelText("Or type it"), "   {Enter}");
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    expect(a.createTask).not.toHaveBeenCalled();
  });
});
