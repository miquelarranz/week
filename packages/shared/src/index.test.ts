import { describe, expect, it } from "vitest";
import {
  createTaskInputSchema,
  NOTES_MAX_LENGTH,
  plannedDateSchema,
  quadrantSchema,
  TITLE_MAX_LENGTH,
} from "./index";

describe("quadrantSchema", () => {
  it("accepts the four quadrants and rejects others", () => {
    expect(quadrantSchema.options).toEqual(["do", "schedule", "delegate", "eliminate"]);
    expect(quadrantSchema.safeParse("later").success).toBe(false);
  });
});

describe("createTaskInputSchema", () => {
  it("trims the title and defaults notes to empty", () => {
    expect(createTaskInputSchema.parse({ title: "  Buy milk " })).toEqual({
      title: "Buy milk",
      notes: "",
    });
  });

  it("rejects an empty or whitespace-only title", () => {
    expect(createTaskInputSchema.safeParse({ title: "" }).success).toBe(false);
    expect(createTaskInputSchema.safeParse({ title: "   " }).success).toBe(false);
    expect(createTaskInputSchema.safeParse({}).success).toBe(false);
  });

  it("rejects an oversized title or notes", () => {
    const title = "a".repeat(TITLE_MAX_LENGTH + 1);
    expect(createTaskInputSchema.safeParse({ title }).success).toBe(false);
    const notes = "a".repeat(NOTES_MAX_LENGTH + 1);
    expect(createTaskInputSchema.safeParse({ title: "x", notes }).success).toBe(false);
  });
});

describe("plannedDateSchema", () => {
  it("accepts real dates only", () => {
    expect(plannedDateSchema.safeParse("2026-12-01").success).toBe(true);
    expect(plannedDateSchema.safeParse("2026-02-30").success).toBe(false);
    expect(plannedDateSchema.safeParse("Monday").success).toBe(false);
  });
});
