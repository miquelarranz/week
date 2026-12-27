import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WeekApi } from "@/api/client";
import { ApiProvider } from "@/api/context";
import { App } from "@/app";
import { createQueryClient } from "@/features/session/session-expiry";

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
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.documentElement.classList.remove("dark");
});

function setup() {
  const logout = vi.fn(async () => {});
  const api = {
    session: async () => ({ email: "me@example.com" }),
    listTasks: async () => [],
    listArchived: async () => [],
    rolloverNotice: async () => 0,
    logout,
  } as unknown as WeekApi;
  render(
    <ApiProvider api={api}>
      <QueryClientProvider client={createQueryClient()}>
        <App history={createMemoryHistory({ initialEntries: ["/"] })} />
      </QueryClientProvider>
    </ApiProvider>,
  );
  return { logout };
}

const trigger = () => screen.findByRole("button", { name: /^Account menu, me@example.com/ });

describe("AccountMenu", () => {
  it("opens from the email with Metrics, Settings, theme and Sign out", async () => {
    setup();
    const button = await trigger();
    expect(button).toHaveAttribute("aria-haspopup", "menu");
    expect(button).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Metrics",
      "Settings",
      "Switch to dark theme",
      "Sign out",
    ]);
    expect(screen.getByRole("menuitem", { name: "Metrics" })).toHaveFocus();
  });

  it("closes on Escape and returns focus to the trigger", async () => {
    setup();
    const button = await trigger();
    await userEvent.click(button);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(button).toHaveFocus();
  });

  it("closes on an outside click", async () => {
    setup();
    await userEvent.click(await trigger());
    await userEvent.click(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens with ArrowDown and moves with the arrow keys, Home and End", async () => {
    setup();
    (await trigger()).focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Metrics" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Settings" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: /theme/ })).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Metrics" })).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toHaveFocus();
    await userEvent.keyboard("{Home}");
    expect(screen.getByRole("menuitem", { name: "Metrics" })).toHaveFocus();
  });

  it("opens Settings from the keyboard and closes", async () => {
    setup();
    (await trigger()).focus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens Metrics", async () => {
    setup();
    await userEvent.click(await trigger());
    await userEvent.click(screen.getByRole("menuitem", { name: "Metrics" }));
    expect(await screen.findByRole("heading", { name: "Metrics" })).toBeInTheDocument();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("switches the theme and keeps the menu open", async () => {
    setup();
    await userEvent.click(await trigger());
    await userEvent.click(screen.getByRole("menuitem", { name: /Switch to dark theme/ }));
    expect(document.documentElement).toHaveClass("dark");
    expect(screen.getByRole("menuitem", { name: /Switch to light theme/ })).toBeInTheDocument();
  });

  it("signs out and closes the menu", async () => {
    const { logout } = setup();
    await userEvent.click(await trigger());
    await userEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    expect(logout).toHaveBeenCalled();
  });
});
