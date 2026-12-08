import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { accentProblem, MAX_LIVE_SPACES, type Space } from "@week/shared";
import { describe, expect, it, vi } from "vitest";
import { ApiError, type WeekApi } from "../../api/client";
import { ApiProvider } from "../../api/context";
import { createMockApi } from "../../api/mock-api";
import { ACCENT_PALETTE } from "./accent-palette";
import { SpacesSection } from "./spaces-section";

const NOW = new Date("2026-12-02T10:00:00Z");

function setup(overrides: Partial<WeekApi> = {}, base: WeekApi = createMockApi(() => NOW)) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const api = { ...base, ...overrides } as WeekApi;
  render(
    <QueryClientProvider client={client}>
      <ApiProvider api={api}>
        <SpacesSection />
      </ApiProvider>
    </QueryClientProvider>,
  );
  return api;
}

const names = () =>
  screen
    .getAllByRole("button", { name: /^Edit / })
    .map((button) => (button.getAttribute("aria-label") ?? "").replace("Edit ", ""));

const editForm = () => screen.getByRole("button", { name: "Save" }).closest("form") as HTMLElement;

describe("spaces section", () => {
  it("has a palette that passes the contrast rule", () => {
    for (const swatch of ACCENT_PALETTE) expect(accentProblem(swatch.value)).toBeNull();
  });

  it("lists the spaces and marks the default", async () => {
    setup();
    expect(await screen.findByRole("button", { name: "Edit Personal" })).toBeInTheDocument();
    expect(screen.getByText("Default")).toBeInTheDocument();
    expect(screen.getByLabelText("Default space")).toHaveValue(
      "01900000-0000-7000-8000-0000000000e1",
    );
  });

  it("creates a space with an emoji and an accent", async () => {
    const api = setup();
    const create = vi.spyOn(api, "createSpace");
    await screen.findByRole("button", { name: "Edit Personal" });
    const form = screen.getByRole("heading", { name: "New space" }).closest("form") as HTMLElement;
    await userEvent.type(within(form).getByLabelText("Name"), "Home");
    await userEvent.type(within(form).getByLabelText("Emoji"), "🏠");
    await userEvent.click(within(form).getByRole("radio", { name: "Teal" }));
    await userEvent.click(within(form).getByRole("button", { name: "Add space" }));
    expect(create).toHaveBeenCalledWith({ name: "Home", emoji: "🏠", accent: "#0d9488" });
    expect(await screen.findByRole("button", { name: "Edit Home" })).toBeInTheDocument();
    expect(within(form).getByLabelText("Name")).toHaveValue("");
  });

  it("shows the server's rejection when the name is taken", async () => {
    setup();
    await screen.findByRole("button", { name: "Edit Personal" });
    await userEvent.type(screen.getByLabelText("Name"), "work");
    await userEvent.click(screen.getByRole("button", { name: "Add space" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not add the space: a space with that name already exists",
    );
  });

  it("stops adding at the cap", async () => {
    const spaces: Space[] = Array.from({ length: MAX_LIVE_SPACES }, (_, i) => ({
      id: `00000000-0000-4000-8000-00000000010${i}`,
      name: `S${i}`,
      emoji: null,
      accent: null,
      position: i,
      archivedAt: null,
      createdAt: NOW.toISOString(),
    }));
    setup({ listSpaces: async () => spaces });
    expect(await screen.findByText(/most allowed/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add space" })).toBeNull();
  });

  it("renames, changes the emoji and recolours a space", async () => {
    const api = setup();
    const update = vi.spyOn(api, "updateSpace");
    await screen.findByRole("button", { name: "Edit Work" });
    await userEvent.click(screen.getByRole("button", { name: "Edit Work" }));
    const name = within(editForm()).getByLabelText("Name");
    await userEvent.clear(name);
    await userEvent.type(name, "Gym");
    await userEvent.type(within(editForm()).getByLabelText("Emoji"), "💪");
    await userEvent.type(within(editForm()).getByLabelText(/Custom colour/), "#16a34a");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(expect.any(String), {
        name: "Gym",
        emoji: "💪",
        accent: "#16a34a",
      }),
    );
    expect(await screen.findByRole("button", { name: "Edit Gym" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("rejects a low-contrast custom accent with a clear message", async () => {
    const api = setup();
    const update = vi.spyOn(api, "updateSpace");
    await screen.findByRole("button", { name: "Edit Work" });
    await userEvent.click(screen.getByRole("button", { name: "Edit Work" }));
    await userEvent.type(within(editForm()).getByLabelText(/Custom colour/), "#f4f6f8");
    expect(within(editForm()).getByRole("alert")).toHaveTextContent(
      /contrast .* on the light background/,
    );
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(update).not.toHaveBeenCalled();
  });

  it("shows a server rejection on save and keeps the form", async () => {
    setup({
      updateSpace: async () => {
        throw new ApiError(409, "a space with that name already exists");
      },
    });
    await screen.findByRole("button", { name: "Edit Work" });
    await userEvent.click(screen.getByRole("button", { name: "Edit Work" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save the space: a space with that name already exists",
    );
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
  });

  it("reorders with the up and down buttons", async () => {
    setup();
    await screen.findByRole("button", { name: "Edit Personal" });
    expect(names().slice(0, 2)).toEqual(["Personal", "Work"]);
    await userEvent.click(screen.getByRole("button", { name: "Move Work up" }));
    await waitFor(() => expect(names().slice(0, 2)).toEqual(["Work", "Personal"]));
    expect(screen.getByRole("button", { name: "Move Work up" })).toBeDisabled();
  });

  it("changes the default space", async () => {
    const api = setup();
    const save = vi.spyOn(api, "setDefaultSpace");
    await screen.findByRole("button", { name: "Edit Work" });
    const work = (await api.listSpaces()).find((s) => s.name === "Work");
    await userEvent.selectOptions(screen.getByLabelText("Default space"), work?.id ?? "");
    expect(save).toHaveBeenCalledWith(work?.id);
    await waitFor(() => expect(screen.getByLabelText("Default space")).toHaveValue(work?.id));
  });

  it("shows an error when the default cannot be saved", async () => {
    setup({
      setDefaultSpace: async () => {
        throw new ApiError(404, "space not found");
      },
    });
    await screen.findByRole("button", { name: "Edit Work" });
    const select = screen.getByLabelText("Default space");
    await userEvent.selectOptions(select, screen.getByRole("option", { name: "Work" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save the default space: space not found",
    );
  });

  it("archives a space with no tasks without asking where they go", async () => {
    const base = createMockApi(() => NOW);
    await base.createSpace({ name: "Empty", emoji: null, accent: null });
    const api = setup({}, base);
    const archive = vi.spyOn(api, "archiveSpace");
    await screen.findByRole("button", { name: "Edit Empty" });
    await userEvent.click(screen.getByRole("button", { name: "Archive Empty" }));
    expect(await screen.findByText(/It has no tasks\./)).toBeInTheDocument();
    expect(screen.queryByLabelText("Move tasks to")).toBeNull();
    expect(screen.queryByLabelText("New default space")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Archive space" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Edit Empty" })).toBeNull());
    expect(archive).toHaveBeenCalledWith(expect.any(String), undefined);
  });

  it("asks where the tasks go, and for a new default, when archiving the default space", async () => {
    const api = setup();
    const archive = vi.spyOn(api, "archiveSpace");
    const setDefault = vi.spyOn(api, "setDefaultSpace");
    // Wait for the task counts.
    await screen.findByRole("button", { name: "Edit Personal" });
    await waitFor(async () => expect((await api.listTasks()).length).toBeGreaterThan(0));
    await userEvent.click(screen.getByRole("button", { name: "Archive Personal" }));
    expect(await screen.findByLabelText("Move tasks to")).toBeInTheDocument();
    expect(screen.getByLabelText("New default space")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Archive space" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Edit Personal" })).toBeNull());
    const work = (await api.listSpaces())[0];
    expect(setDefault).toHaveBeenCalledWith(work?.id);
    expect(archive).toHaveBeenCalledWith(expect.any(String), work?.id);
    expect(screen.getByLabelText("Default space")).toHaveValue(work?.id);
  });

  it("shows the server's refusal when archiving fails", async () => {
    setup({
      archiveSpace: async () => {
        throw new ApiError(409, "the space has live tasks");
      },
    });
    await screen.findByRole("button", { name: "Edit Work" });
    await userEvent.click(screen.getByRole("button", { name: "Archive Work" }));
    await userEvent.click(screen.getByRole("button", { name: "Archive space" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not archive the space: the space has live tasks",
    );
  });

  it("cannot archive the last space", async () => {
    const one: Space = {
      id: "00000000-0000-4000-8000-000000000100",
      name: "Personal",
      emoji: null,
      accent: null,
      position: 0,
      archivedAt: null,
      createdAt: NOW.toISOString(),
    };
    setup({ listSpaces: async () => [one] });
    expect(await screen.findByRole("button", { name: "Archive Personal" })).toBeDisabled();
  });

  it("says so when the API is down and retries", async () => {
    let up = false;
    const base = createMockApi(() => NOW);
    setup({
      listSpaces: async () => {
        if (!up) throw new ApiError(0, "could not reach the server");
        return base.listSpaces();
      },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not load your spaces: could not reach the server",
    );
    up = true;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Edit Personal" })).toBeInTheDocument();
  });
});
