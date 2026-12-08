import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type WeekApi } from "../../api/client";
import { ApiProvider } from "../../api/context";
import { PALETTE_STORAGE_KEY } from "../../theme/theme";
import { SESSION_KEY, useSession } from "../session/use-session";
import { SettingsView } from "./settings-view";
import { useApplyAccountPalette } from "./use-palette";

function Applier() {
  useApplyAccountPalette();
  useSession();
  return null;
}

function setup(options: {
  setTheme?: WeekApi["setTheme"];
  session?: () => Promise<unknown>;
  cached?: { theme?: string };
}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (options.cached) client.setQueryData(SESSION_KEY, { email: "a@b.c", ...options.cached });
  const api = {
    setTheme: options.setTheme ?? (async (t: string) => t),
    session: options.session ?? (async () => client.getQueryData(SESSION_KEY)),
    listTokens: async () => [],
    listSpaces: async () => [],
    defaultSpaceId: async () => null,
    listArchived: async () => [],
  } as unknown as WeekApi;
  render(
    <QueryClientProvider client={client}>
      <ApiProvider api={api}>
        <Applier />
        <SettingsView />
      </ApiProvider>
    </QueryClientProvider>,
  );
  return client;
}

const palette = () => document.documentElement.getAttribute("data-theme");

beforeEach(() => {
  localStorage.clear();
  document.documentElement.setAttribute("data-theme", "original");
});

describe("theme picker", () => {
  it("lists a card for every theme with its description", () => {
    setup({ cached: { theme: "original" } });
    expect(screen.getAllByRole("radio")).toHaveLength(7);
    expect(screen.getByRole("radio", { name: /Fjord/ })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Original/ })).toBeChecked();
  });

  it("applies and saves the chosen theme", async () => {
    const save = vi.fn(async (theme: string) => theme);
    const client = setup({ setTheme: save as WeekApi["setTheme"], cached: { theme: "original" } });
    await userEvent.click(screen.getByRole("radio", { name: /Fjord/ }));
    await waitFor(() => expect(palette()).toBe("fjord"));
    expect(save).toHaveBeenCalledWith("fjord");
    expect(screen.getByRole("radio", { name: /Fjord/ })).toBeChecked();
    expect(client.getQueryData(SESSION_KEY)).toMatchObject({ theme: "fjord" });
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe("fjord");
  });

  it("shows an error and goes back to the previous theme when the save fails", async () => {
    setup({
      setTheme: async () => {
        throw new ApiError(500, "boom");
      },
      cached: { theme: "paper" },
    });
    await userEvent.click(screen.getByRole("radio", { name: /Bloom/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save the theme: boom. Back on Paper.",
    );
    await waitFor(() => expect(palette()).toBe("paper"));
    expect(screen.getByRole("radio", { name: /Paper/ })).toBeChecked();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe("paper");
  });

  it("takes the initial theme from the account", async () => {
    setup({ session: async () => ({ email: "a@b.c", theme: "dune" }) });
    await waitFor(() => expect(palette()).toBe("dune"));
    expect(screen.getByRole("radio", { name: /Dune/ })).toBeChecked();
  });

  it("keeps the cached theme (no flash) until the account answers", async () => {
    localStorage.setItem(PALETTE_STORAGE_KEY, "slate");
    document.documentElement.setAttribute("data-theme", "slate");
    let answer: (value: unknown) => void = () => {};
    setup({ session: () => new Promise((resolve) => (answer = resolve)) });
    expect(palette()).toBe("slate");
    expect(screen.getByRole("radio", { name: /Slate/ })).toBeChecked();
    answer({ email: "a@b.c", theme: "bloom" });
    await waitFor(() => expect(palette()).toBe("bloom"));
  });

  it("ignores an unknown theme from the account", async () => {
    setup({ session: async () => ({ email: "a@b.c", theme: "neon" }) });
    await waitFor(() => expect(screen.getAllByRole("radio")).toHaveLength(7));
    expect(palette()).toBe("original");
  });
});
