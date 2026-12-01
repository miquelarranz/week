import { describe, expect, it } from "vitest";
import { name, quadrants } from "./index";

describe("api", () => {
  it("is wired to @week/shared", () => {
    expect(name).toBe("@week/api");
    expect(quadrants).toContain("do");
  });
});
