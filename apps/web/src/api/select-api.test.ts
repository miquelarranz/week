import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./client";
import { selectApi } from "./select-api";

afterEach(() => vi.unstubAllEnvs());

describe("selectApi", () => {
  it("uses the mock when VITE_MOCK_API is true", async () => {
    vi.stubEnv("VITE_MOCK_API", "true");
    expect(await (await selectApi()).session()).toMatchObject({ email: "preview@example.com" });
  });

  it("talks to the real API otherwise", async () => {
    vi.stubEnv("VITE_MOCK_API", "");
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("failed")));
    // The real client was chosen: it fails to reach a server instead of answering with seed data.
    await expect((await selectApi()).session()).rejects.toBeInstanceOf(ApiError);
    vi.unstubAllGlobals();
  });
});
