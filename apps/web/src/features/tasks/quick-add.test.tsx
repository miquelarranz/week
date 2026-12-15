import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WeekApi } from "../../api/client";
import { ApiProvider } from "../../api/context";
import { createQueryClient } from "../session/session-expiry";
import { QuickAdd } from "./quick-add";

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

const KEYED = { idempotencyKey: expect.any(String) };

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  FakeRecognition.last = null;
});

function setup() {
  const createTask = vi.fn(async ({ title }: { title: string }) => ({
    id: "1",
    title,
    notes: "",
    quadrant: "do" as const,
    plannedDate: null,
    status: "todo" as const,
    position: 0,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    archivedAt: null,
  }));
  const api = { createTask, listTasks: async () => [] } as unknown as WeekApi;
  render(
    <ApiProvider api={api}>
      <QueryClientProvider client={createQueryClient()}>
        <QuickAdd />
      </QueryClientProvider>
    </ApiProvider>,
  );
  return createTask;
}

const withSpeech = () => vi.stubGlobal("webkitSpeechRecognition", FakeRecognition);

describe("QuickAdd dictation", () => {
  it("hides the mic without speech support", () => {
    setup();
    expect(screen.queryByRole("button", { name: "Start dictation" })).toBeNull();
  });

  it("hides the mic on a phone even with speech support", () => {
    withSpeech();
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    setup();
    expect(screen.queryByRole("button", { name: "Start dictation" })).toBeNull();
  });

  it("fills the box and only saves when Add is tapped", async () => {
    withSpeech();
    const createTask = setup();
    await userEvent.click(screen.getByRole("button", { name: "Start dictation" }));
    expect(screen.getByText("Listening…")).toBeInTheDocument();
    act(() => FakeRecognition.last?.say(" call the bank "));
    expect(screen.getByLabelText("New task")).toHaveValue("call the bank");
    expect(createTask).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(createTask).toHaveBeenCalledWith({ title: "call the bank" }, KEYED));
  });

  it("uses the browser language, or the stored choice", async () => {
    withSpeech();
    localStorage.setItem("week-speech-language", "es-ES");
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Start dictation" }));
    expect(FakeRecognition.last?.lang).toBe("es-ES");
  });

  it("shows a message when the microphone is denied", async () => {
    withSpeech();
    const createTask = setup();
    await userEvent.click(screen.getByRole("button", { name: "Start dictation" }));
    act(() => FakeRecognition.last?.fail("not-allowed"));
    expect(screen.getByRole("alert")).toHaveTextContent("Microphone access was denied");
    expect(createTask).not.toHaveBeenCalled();
  });

  it("shows a message and creates nothing when no speech is heard", async () => {
    withSpeech();
    const createTask = setup();
    await userEvent.click(screen.getByRole("button", { name: "Start dictation" }));
    act(() => FakeRecognition.last?.fail("no-speech"));
    expect(screen.getByRole("alert")).toHaveTextContent("Didn't catch anything");
    expect(screen.getByLabelText("New task")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    expect(createTask).not.toHaveBeenCalled();
  });

  it("treats a blank result as nothing heard", async () => {
    withSpeech();
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Start dictation" }));
    act(() => FakeRecognition.last?.say("   "));
    expect(screen.getByRole("alert")).toHaveTextContent("Didn't catch anything");
  });
});
