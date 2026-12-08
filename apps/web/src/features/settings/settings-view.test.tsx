import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError, type WeekApi } from "../../api/client";
import { ApiProvider } from "../../api/context";
import { SESSION_KEY } from "../session/use-session";
import { SettingsView } from "./settings-view";

function setup(setTimezone: WeekApi["setTimezone"]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(SESSION_KEY, { email: "a@b.c", timezone: "Europe/Madrid" });
  const api = {
    setTimezone,
    listTokens: async () => [],
    listSpaces: async () => [],
    defaultSpaceId: async () => null,
    listArchived: async () => [],
    restoreTask: async () => {
      throw new Error("not used");
    },
    session: async () => client.getQueryData(SESSION_KEY),
  } as unknown as WeekApi;
  render(
    <QueryClientProvider client={client}>
      <ApiProvider api={api}>
        <SettingsView />
      </ApiProvider>
    </QueryClientProvider>,
  );
  return client;
}

describe("SettingsView", () => {
  it("shows the current zone and saves a change", async () => {
    const save = vi.fn(async (zone: string) => zone);
    const client = setup(save);
    const select = screen.getByLabelText("Timezone");
    expect(select).toHaveValue("Europe/Madrid");
    await userEvent.selectOptions(select, "Asia/Tokyo");
    expect(save).toHaveBeenCalledWith("Asia/Tokyo");
    await waitFor(() => expect(select).toHaveValue("Asia/Tokyo"));
    expect(client.getQueryData(SESSION_KEY)).toMatchObject({ timezone: "Asia/Tokyo" });
  });

  it("keeps the old zone and says so when the save fails", async () => {
    setup(async () => {
      throw new ApiError(400, "not a supported timezone");
    });
    const select = screen.getByLabelText("Timezone");
    await userEvent.selectOptions(select, "Asia/Tokyo");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save the timezone: not a supported timezone. Still on Europe/Madrid.",
    );
    expect(select).toHaveValue("Europe/Madrid");
  });

  it("stores the dictation language on this device", async () => {
    localStorage.clear();
    setup(async (zone) => zone);
    await userEvent.selectOptions(screen.getByLabelText("Dictation language"), "es-ES");
    expect(localStorage.getItem("week-speech-language")).toBe("es-ES");
  });
});
