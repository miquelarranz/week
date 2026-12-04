import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WeekApi } from "../../api/client";
import { ApiProvider } from "../../api/context";
import { useToday } from "../plan/use-plan";

function today(timezone: string | undefined) {
  const api = { session: async () => ({ email: "a@b.c", timezone }) } as unknown as WeekApi;
  const client = new QueryClient();
  client.setQueryData(["session"], { email: "a@b.c", timezone });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ApiProvider api={api}>{children}</ApiProvider>
    </QueryClientProvider>
  );
  return renderHook(() => useToday(), { wrapper }).result.current;
}

describe("useToday", () => {
  afterEach(() => vi.useRealTimers());

  it("follows the user's timezone, falling back to Europe/Madrid", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T23:30:00Z"));
    expect(today("Europe/Madrid")).toBe("2026-12-03");
    expect(today("America/Los_Angeles")).toBe("2026-12-02");
    expect(today("Pacific/Auckland")).toBe("2026-12-03");
    expect(today(undefined)).toBe("2026-12-03");
  });
});
