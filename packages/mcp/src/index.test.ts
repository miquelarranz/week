import { describe, expect, it } from "vitest";
import { name, quadrants } from "./index";

describe("mcp", () => {
  it("is wired to @week/shared", () => {
    expect(name).toBe("@week/mcp");
    expect(quadrants).toContain("do");
  });
});
