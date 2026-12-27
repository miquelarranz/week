import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AccessToken } from "@week/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type WeekApi } from "../../api/client";
import { ApiProvider } from "../../api/context";
import { createMockApi } from "../../api/mock-api";
import { TokensSection } from "./tokens-section";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

function setup(overrides: Partial<WeekApi> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const api = { ...createMockApi(() => new Date("2026-12-02T10:00:00Z")), ...overrides };
  render(
    <QueryClientProvider client={client}>
      <ApiProvider api={api}>
        <TokensSection />
      </ApiProvider>
    </QueryClientProvider>,
  );
  return { client, api };
}

async function createToken(name: string, scope?: "capture") {
  await userEvent.click(screen.getByRole("button", { name: "New token" }));
  const form = screen.getByRole("form", { name: "New token" });
  await userEvent.type(within(form).getByLabelText("Name"), name);
  if (scope) await userEvent.selectOptions(within(form).getByLabelText("Scope"), scope);
  await userEvent.click(within(form).getByRole("button", { name: "Create token" }));
}

describe("TokensSection", () => {
  it("lists tokens with name, scope, created and last used", async () => {
    setup();
    const row = (await screen.findByText("laptop (MCP)")).closest("li") as HTMLElement;
    expect(row).toHaveTextContent("full");
    expect(row).toHaveTextContent("Created");
    expect(row).toHaveTextContent("Last used never");
  });

  it("shows a last used date once the token has been used", async () => {
    const used: AccessToken = {
      id: "00000000-0000-4000-8000-0000000000aa",
      name: "cli",
      scope: "capture",
      createdAt: "2026-12-01T10:00:00.000Z",
      revokedAt: null,
      lastUsedAt: "2026-12-02T09:00:00.000Z",
    };
    setup({ listTokens: async () => [used] });
    const row = (await screen.findByText("cli")).closest("li") as HTMLElement;
    expect(row).not.toHaveTextContent("never");
  });

  it("creates a token, shows the secret once, copies it and forgets it", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { client } = setup();
    await screen.findByText("laptop (MCP)");
    await createToken("phone", "capture");

    const panel = await screen.findByRole("region", { name: "Your new token" });
    const secret = within(panel).getByText(/^wk_preview_/).textContent as string;
    expect(panel).toHaveTextContent("only once");
    // The examples carry a placeholder, never the secret itself.
    expect(within(panel).getAllByText(/<YOUR_TOKEN>/).length).toBeGreaterThan(0);
    expect(panel.querySelector("pre")?.textContent).not.toContain(secret);

    await userEvent.click(within(panel).getByRole("button", { name: "Copy token" }));
    expect(writeText).toHaveBeenCalledWith(secret);
    expect(await within(panel).findByText("Copied.")).toBeInTheDocument();

    await userEvent.click(within(panel).getByRole("button", { name: "Done" }));
    expect(screen.queryByText(secret)).not.toBeInTheDocument();
    expect(await screen.findByText("phone")).toBeInTheDocument();

    // Not in the query cache or in browser storage.
    expect(
      JSON.stringify(
        client
          .getQueryCache()
          .getAll()
          .map((q) => q.state.data),
      ),
    ).not.toContain(secret);
    expect(JSON.stringify(client.getMutationCache().getAll())).not.toContain(secret);
    expect(JSON.stringify({ ...localStorage })).not.toContain(secret);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(secret);
  });

  it("says so when copying is refused", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async () => {
          throw new Error("denied");
        },
      },
      configurable: true,
    });
    setup();
    await createToken("phone");
    await userEvent.click(await screen.findByRole("button", { name: "Copy token" }));
    expect(await screen.findByText(/Could not copy/)).toBeInTheDocument();
  });

  it("refuses an empty or too long name without calling the API", async () => {
    const createFn = vi.fn();
    setup({ createToken: createFn });
    await userEvent.click(await screen.findByRole("button", { name: "New token" }));
    const form = screen.getByRole("form", { name: "New token" });
    await userEvent.click(within(form).getByRole("button", { name: "Create token" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Give the token a name");
    await userEvent.click(screen.getByLabelText("Name"));
    await userEvent.paste("a".repeat(101));
    await userEvent.click(within(form).getByRole("button", { name: "Create token" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("at most 100");
    expect(createFn).not.toHaveBeenCalled();
  });

  it("keeps the form and shows the message when the create fails", async () => {
    setup({
      createToken: async () => {
        throw new ApiError(503, "the database is unavailable");
      },
    });
    await createToken("phone");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not create the token: the database is unavailable",
    );
    expect(screen.getByRole("form", { name: "New token" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Your new token" })).not.toBeInTheDocument();
  });

  it("revokes only after a confirmation, and the token leaves the list", async () => {
    const { api } = setup();
    const revoke = vi.spyOn(api, "revokeToken");
    await userEvent.click(await screen.findByRole("button", { name: "Revoke laptop (MCP)" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(revoke).not.toHaveBeenCalled();
    expect(screen.getByText("laptop (MCP)")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Revoke laptop (MCP)" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, revoke" }));
    await waitFor(() => expect(screen.queryByText("laptop (MCP)")).not.toBeInTheDocument());
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it("treats a token another tab already revoked as revoked", async () => {
    const { api } = setup();
    const [token] = await api.listTokens();
    if (!token) throw new Error("no seed");
    await userEvent.click(await screen.findByRole("button", { name: "Revoke laptop (MCP)" }));
    await api.revokeToken(token.id); // the second tab
    await userEvent.click(screen.getByRole("button", { name: "Yes, revoke" }));
    await waitFor(() => expect(screen.queryByText("laptop (MCP)")).not.toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the token and shows a message when the revoke fails", async () => {
    setup({
      revokeToken: async () => {
        throw new ApiError(503, "the database is unavailable");
      },
    });
    await userEvent.click(await screen.findByRole("button", { name: "Revoke laptop (MCP)" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, revoke" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not revoke the token: the database is unavailable",
    );
    expect(screen.getByText("laptop (MCP)")).toBeInTheDocument();
  });

  it("explains a failed load and retries", async () => {
    let calls = 0;
    setup({
      metrics: async () => {
        throw new Error("not used");
      },
      listTokens: async () => {
        calls += 1;
        if (calls === 1) throw new ApiError(0, "could not reach the server");
        return [];
      },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("could not reach the server");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No tokens yet.")).toBeInTheDocument();
  });
});
