import { describe, expect, it } from "vitest";
import {
  accentProblem,
  contrastRatio,
  DARK_BACKGROUND,
  LIGHT_BACKGROUND,
  MIN_ACCENT_CONTRAST,
} from "./accent";

describe("contrastRatio", () => {
  it("is 21 for black on white and 1 for the same colour", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#3b82f6", "#3b82f6")).toBe(1);
  });
});

describe("accentProblem", () => {
  it("accepts a mid-tone blue and mixed-case hex", () => {
    expect(accentProblem("#3b82f6")).toBeNull();
    expect(accentProblem("#3B82F6")).toBeNull();
  });

  it.each(["red", "#fff", "3b82f6", "#3b82f6aa", "#gggggg", ""])(
    "rejects %j as not a colour",
    (v) => {
      expect(accentProblem(v)).toMatch(/colour/);
    },
  );

  it("rejects an accent too pale for the light background", () => {
    expect(accentProblem("#fde68a")).toMatch(/light background/);
  });

  it("rejects an accent too dark for the dark background", () => {
    expect(accentProblem("#1e1b4b")).toMatch(/dark background/);
  });

  it("keeps the minimum at 3 because 4.5 on both backgrounds is impossible", () => {
    expect(MIN_ACCENT_CONTRAST).toBe(3);
    expect(contrastRatio(LIGHT_BACKGROUND, DARK_BACKGROUND)).toBeLessThan(20.25);
    let passing = 0;
    for (let v = 0; v < 256; v++) {
      const hex = `#${v.toString(16).padStart(2, "0").repeat(3)}`;
      if (accentProblem(hex, 4.5) === null) passing++;
    }
    expect(passing).toBe(0);
  });
});
