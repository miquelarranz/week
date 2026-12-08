import { describe, expect, it, vi } from "vitest";
import { type FetchLike, postTask } from "./task-client";

const base = { apiUrl: "https://week.test", token: "secret-token", idempotencyKey: "key-1" };
const reply = (status: number) => vi.fn<FetchLike>(async () => new Response("{}", { status }));

describe("postTask", () => {
  it("posts the trimmed title with the bearer token and the idempotency key", async () => {
    const fetch = reply(201);
    expect(await postTask({ ...base, title: "  Buy milk ", fetch })).toEqual({ kind: "saved" });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe("https://week.test/tasks");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({
      authorization: "Bearer secret-token",
      "idempotency-key": "key-1",
    });
    expect(JSON.parse(String(init?.body))).toEqual({ title: "Buy milk" });
  });

  it("sends no space, so the server puts the task in the default space", async () => {
    const fetch = reply(201);
    await postTask({ ...base, title: "Buy milk", fetch });
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).not.toHaveProperty("spaceId");
  });

  it("counts 200 (a repeat of the same key) as saved", async () => {
    expect(await postTask({ ...base, title: "x", fetch: reply(200) })).toEqual({ kind: "saved" });
  });

  it("does not call the network for empty text", async () => {
    const fetch = reply(201);
    expect(await postTask({ ...base, title: "   ", fetch })).toEqual({ kind: "empty" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not call the network for a title that is too long", async () => {
    const fetch = reply(201);
    expect(await postTask({ ...base, title: "a".repeat(5000), fetch })).toEqual({
      kind: "too-long",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("maps a wrong or revoked token (401) and a refused one (403) to unauthorized", async () => {
    expect(await postTask({ ...base, title: "x", fetch: reply(401) })).toEqual({
      kind: "unauthorized",
    });
    expect(await postTask({ ...base, title: "x", fetch: reply(403) })).toEqual({
      kind: "unauthorized",
    });
  });

  it("maps 400 and 422 to rejected, and 5xx and 429 to server", async () => {
    expect(await postTask({ ...base, title: "x", fetch: reply(400) })).toEqual({
      kind: "rejected",
    });
    expect(await postTask({ ...base, title: "x", fetch: reply(422) })).toEqual({
      kind: "rejected",
    });
    expect(await postTask({ ...base, title: "x", fetch: reply(503) })).toEqual({ kind: "server" });
    expect(await postTask({ ...base, title: "x", fetch: reply(429) })).toEqual({ kind: "server" });
  });

  it("maps a network failure to network, without leaking the token", async () => {
    const fetch = vi.fn<FetchLike>(async () => {
      throw new TypeError("fetch failed: Bearer secret-token");
    });
    const result = await postTask({ ...base, title: "x", fetch });
    expect(result).toEqual({ kind: "network" });
    expect(JSON.stringify(result)).not.toContain("secret-token");
  });
});
