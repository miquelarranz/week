import { describe, expect, it } from "vitest";
import { DEFAULT_TIMEZONE, isBacklog } from "./index";

describe("core", () => {
  it("treats a task without a planned day as backlog", () => {
    expect(isBacklog(null)).toBe(true);
    expect(isBacklog("2026-12-07")).toBe(false);
  });
  it("defaults to Europe/Madrid", () => {
    expect(DEFAULT_TIMEZONE).toBe("Europe/Madrid");
  });
});
