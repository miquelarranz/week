import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WeekApi } from "@/api/client";
import { ApiProvider } from "@/api/context";
import { App } from "@/app";
import { createQueryClient } from "./session-expiry";
import { loginHref } from "./sign-in";

beforeEach(() => {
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

/** Signed out: only `session` is ever called. */
const signedOut = { session: async () => null } as unknown as WeekApi;

async function signInLinkAt(url: string) {
  render(
    <ApiProvider api={signedOut}>
      <QueryClientProvider client={createQueryClient()}>
        <App history={createMemoryHistory({ initialEntries: [url] })} />
      </QueryClientProvider>
    </ApiProvider>,
  );
  return screen.findByRole("link", { name: /sign in with google/i });
}

describe("sign-in return target", () => {
  it("sends a deep link along so the server returns to it", async () => {
    const link = await signInLinkAt("/tasks/abc");
    expect(link).toHaveAttribute("href", "/api/auth/login?return=%2Ftasks%2Fabc");
  });

  it("keeps the query of the deep link", async () => {
    const link = await signInLinkAt("/matrix?move=t1");
    expect(link).toHaveAttribute("href", "/api/auth/login?return=%2Fmatrix%3Fmove%3Dt1");
  });

  it("sends nothing from the default view", async () => {
    expect(await signInLinkAt("/")).toHaveAttribute("href", "/api/auth/login");
  });

  it("drops anything that is not a same-origin relative path", () => {
    for (const bad of [
      "//evil.example",
      "https://evil.example/x",
      "/\\evil.example",
      "javascript:alert(1)",
      "/api/tasks",
      "/auth/callback",
      "",
    ]) {
      expect(loginHref(bad), bad).toBe("/api/auth/login");
    }
  });
});
