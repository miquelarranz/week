import { describe, expect, it } from "vitest";
import { quadrantSchema } from "./index";

describe("shared", () => {
  it("accepts a valid quadrant", () => {
    expect(quadrantSchema.parse("do")).toBe("do");
  });
  it("rejects an unknown quadrant", () => {
    expect(quadrantSchema.safeParse("later").success).toBe(false);
  });
});
