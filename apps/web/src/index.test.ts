import { describe, expect, it } from "vitest";
import { name, quadrants } from "./index";

describe("web", () => {
  it("is wired to @week/shared", () => {
    expect(name).toBe("@week/web");
    expect(quadrants).toContain("do");
  });
});
