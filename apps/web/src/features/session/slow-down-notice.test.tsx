import { QueryClientProvider, useMutation } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import { createQueryClient, SLOW_DOWN_MS } from "./session-expiry";
import { SlowDownNotice } from "./slow-down-notice";

function Trigger({ status }: { status: number }) {
  const m = useMutation({
    mutationFn: async () => {
      throw new ApiError(status, "nope");
    },
  });
  return (
    <button type="button" onClick={() => m.mutate()}>
      go
    </button>
  );
}

function setup(status: number) {
  const client = createQueryClient();
  render(
    <QueryClientProvider client={client}>
      <SlowDownNotice />
      <Trigger status={status} />
    </QueryClientProvider>,
  );
}

afterEach(() => vi.useRealTimers());

describe("SlowDownNotice", () => {
  it("shows nothing until the API answers 429", () => {
    setup(429);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows a short notice after a 429 and hides it again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setup(429);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(screen.getByRole("button", { name: "go" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/slow down/i);
    await act(async () => {
      vi.advanceTimersByTime(SLOW_DOWN_MS);
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("does not show for other errors", async () => {
    setup(500);
    await userEvent.click(screen.getByRole("button", { name: "go" }));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
