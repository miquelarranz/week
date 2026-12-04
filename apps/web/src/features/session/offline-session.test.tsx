import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, createApi, type WeekApi } from "@/api/client";
import { ApiProvider } from "@/api/context";
import { createQueryClient } from "./session-expiry";
import { LAST_SESSION_KEY, useSession } from "./use-session";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function Probe() {
  const session = useSession();
  if (session.isPending) return <p>loading</p>;
  if (session.isError) return <p>error: {session.error.message}</p>;
  return <p>user: {session.data?.email ?? "none"}</p>;
}

function renderProbe(api: Partial<WeekApi>) {
  render(
    <ApiProvider api={api as WeekApi}>
      <QueryClientProvider client={createQueryClient()}>
        <Probe />
      </QueryClientProvider>
    </ApiProvider>,
  );
}

describe("session while offline", () => {
  it("remembers the account, and uses it when there is no connection", async () => {
    renderProbe({ session: async () => ({ email: "me@example.com" }) });
    expect(await screen.findByText("user: me@example.com")).toBeInTheDocument();
    expect(localStorage.getItem(LAST_SESSION_KEY)).toContain("me@example.com");

    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    renderProbe({
      session: async () => {
        throw new ApiError(0, "you're offline");
      },
    });
    await waitFor(() => expect(screen.getAllByText("user: me@example.com")).toHaveLength(2));
  });

  it("still reports an error when offline and no account was remembered", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    renderProbe({
      session: async () => {
        throw new ApiError(0, "you're offline");
      },
    });
    expect(await screen.findByText("error: you're offline")).toBeInTheDocument();
  });

  it("does not use the remembered account when the server answers 401", async () => {
    localStorage.setItem(LAST_SESSION_KEY, JSON.stringify({ email: "old@example.com" }));
    renderProbe({ session: async () => null });
    expect(await screen.findByText("user: none")).toBeInTheDocument();
    expect(localStorage.getItem(LAST_SESSION_KEY)).toBeNull();
  });

  it("does not use it when the device is online but the server is down", async () => {
    localStorage.setItem(LAST_SESSION_KEY, JSON.stringify({ email: "me@example.com" }));
    renderProbe({
      session: async () => {
        throw new ApiError(0, "could not reach the server");
      },
    });
    expect(await screen.findByText(/error: could not reach/)).toBeInTheDocument();
  });
});

describe("api client offline message", () => {
  it("says you're offline when the device has no connection", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await expect(createApi("http://api").listTasks()).rejects.toMatchObject({
      status: 0,
      message: "you're offline",
    });
  });
});
