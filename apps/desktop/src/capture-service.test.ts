import { describe, expect, it, vi } from "vitest";
import { createCaptureService } from "./capture-service";
import type { Loaded } from "./config-store";
import type { PostResult, PostTaskInput } from "./task-client";

const configured: Loaded = {
  settings: { apiUrl: "https://week.test", shortcut: "Alt+K" },
  token: "tok",
};

function setup(results: PostResult[], loaded: Loaded = configured) {
  const post = vi.fn(async (_: PostTaskInput) => results.shift() ?? { kind: "saved" as const });
  let n = 0;
  const service = createCaptureService({ load: () => loaded, post, newKey: () => `key-${++n}` });
  return { service, post };
}

describe("capture service", () => {
  it("reports not configured without calling the API", async () => {
    for (const loaded of [
      { settings: null, token: "tok" },
      { settings: configured.settings, token: null },
    ]) {
      const { service, post } = setup([], loaded);
      expect(await service.submit("x")).toEqual({ kind: "not-configured" });
      expect(post).not.toHaveBeenCalled();
    }
  });

  it("posts the trimmed text with the stored URL and token", async () => {
    const { service, post } = setup([{ kind: "saved" }]);
    expect(await service.submit("  Buy milk ")).toEqual({ kind: "saved" });
    expect(post).toHaveBeenCalledWith({
      apiUrl: "https://week.test",
      token: "tok",
      title: "Buy milk",
      idempotencyKey: "key-1",
    });
  });

  it("retries a failed text with the same idempotency key", async () => {
    const { service, post } = setup([{ kind: "network" }, { kind: "saved" }]);
    expect((await service.submit("Buy milk")).kind).toBe("network");
    expect((await service.submit("Buy milk ")).kind).toBe("saved");
    expect(post.mock.calls.map(([i]) => i.idempotencyKey)).toEqual(["key-1", "key-1"]);
  });

  it("uses a new key for edited text and after a save", async () => {
    const { service, post } = setup([{ kind: "network" }, { kind: "saved" }, { kind: "saved" }]);
    await service.submit("Buy milk");
    await service.submit("Buy oat milk");
    await service.submit("Buy oat milk");
    expect(post.mock.calls.map(([i]) => i.idempotencyKey)).toEqual(["key-1", "key-2", "key-3"]);
  });
});
