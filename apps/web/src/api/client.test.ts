import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, createApi } from "./client";

function respond(status: number, body?: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(body === undefined ? null : JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        }),
    ),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("api client", () => {
  it("returns null for a 401 on the session check", async () => {
    respond(401, { error: "unauthorized", message: "sign in required" });
    expect(await createApi("http://api").session()).toBeNull();
  });

  it("throws ApiError with the server message", async () => {
    respond(503, { error: "database_unavailable", message: "the database is unavailable" });
    await expect(createApi("http://api").listTasks()).rejects.toMatchObject({
      status: 503,
      message: "the database is unavailable",
    });
  });

  it("maps a network failure to ApiError status 0", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("failed")));
    await expect(createApi("http://api").listTasks()).rejects.toBeInstanceOf(ApiError);
  });

  it("unwraps the task list", async () => {
    respond(200, { tasks: [] });
    expect(await createApi("http://api").listTasks()).toEqual([]);
  });
});
