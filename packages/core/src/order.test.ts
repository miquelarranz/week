import { describe, expect, it } from "vitest";
import { MIN_GAP, placeAt, positionBetween, rebalancedPositions } from "./order";

describe("positionBetween", () => {
  it("returns 1 for an empty column", () => {
    expect(positionBetween(null, null)).toBe(1);
  });
  it("goes before the first and after the last", () => {
    expect(positionBetween(null, 3)).toBe(2);
    expect(positionBetween(3, null)).toBe(4);
  });
  it("takes the midpoint between two neighbours", () => {
    expect(positionBetween(1, 2)).toBe(1.5);
    expect(positionBetween(1, 4)).toBe(2.5);
  });
  it("returns null when the gap ran out, so the caller rebalances", () => {
    expect(positionBetween(1, 1 + MIN_GAP / 2)).toBeNull();
    expect(positionBetween(1, 1)).toBeNull();
  });
  it("returns null when the neighbours are out of order", () => {
    expect(positionBetween(5, 2)).toBeNull();
  });
  it("runs out of room after enough halvings", () => {
    let next = 2;
    let result = positionBetween(1, next);
    let steps = 0;
    while (result !== null) {
      next = result;
      result = positionBetween(1, next);
      steps++;
    }
    expect(steps).toBeGreaterThan(10);
    expect(steps).toBeLessThan(100);
  });
});

describe("rebalancedPositions", () => {
  it("spaces positions evenly from 1, keeping the order", () => {
    expect(rebalancedPositions(["a", "b", "c"])).toEqual({ a: 1, b: 2, c: 3 });
  });
  it("handles an empty list", () => {
    expect(rebalancedPositions([])).toEqual({});
  });
});

describe("placeAt", () => {
  const ids = ["a", "b", "c", "d"];
  it("finds the neighbours when moving down", () => {
    // a to index 2 -> b, c, a, d
    expect(placeAt(ids, "a", 2)).toEqual({ previousId: "c", nextId: "d" });
  });
  it("finds the neighbours when moving up", () => {
    expect(placeAt(ids, "d", 1)).toEqual({ previousId: "a", nextId: "b" });
  });
  it("uses null at the edges", () => {
    expect(placeAt(ids, "c", 0)).toEqual({ previousId: null, nextId: "a" });
    expect(placeAt(ids, "a", 3)).toEqual({ previousId: "d", nextId: null });
  });
  it("clamps an index out of range", () => {
    expect(placeAt(ids, "a", 99)).toEqual({ previousId: "d", nextId: null });
    expect(placeAt(ids, "d", -5)).toEqual({ previousId: null, nextId: "a" });
  });
  it("returns null for an unknown id", () => {
    expect(placeAt(ids, "z", 0)).toBeNull();
  });
  it("handles a single task", () => {
    expect(placeAt(["a"], "a", 0)).toEqual({ previousId: null, nextId: null });
  });
});
