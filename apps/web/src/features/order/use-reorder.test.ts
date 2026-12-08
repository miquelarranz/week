import type { Task } from "@week/shared";
import { describe, expect, it } from "vitest";
import { applyReorder } from "./use-reorder";

const t = (id: string, position: number): Task => ({
  id,
  title: id,
  notes: "",
  quadrant: "do",
  plannedDate: null,
  status: "todo",
  position,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  spaceId: "01900000-0000-7000-8000-0000000000e1",
  archivedAt: null,
});
const ids = (tasks: Task[]) => tasks.map((x) => x.id);
const list = [t("a", 1), t("b", 2), t("c", 3), t("d", 4)];

describe("applyReorder", () => {
  it("moves between two neighbours with a position between theirs", () => {
    const result = applyReorder(list, { id: "a", previousId: "c", nextId: "d" });
    expect(ids(result)).toEqual(["b", "c", "a", "d"]);
    expect(result[2]?.position).toBe(3.5);
  });
  it("moves to the top and to the bottom", () => {
    const top = applyReorder(list, { id: "c", previousId: null, nextId: "a" });
    expect(ids(top)).toEqual(["c", "a", "b", "d"]);
    const bottom = applyReorder(list, { id: "a", previousId: "d", nextId: null });
    expect(ids(bottom)).toEqual(["b", "c", "d", "a"]);
  });
  it("leaves the list alone for an unknown task", () => {
    expect(applyReorder(list, { id: "z", previousId: null, nextId: null })).toBe(list);
  });
  it("keeps the order when the gap ran out", () => {
    const tight = [t("a", 1), t("b", 1 + 1e-9), t("c", 5)];
    const result = applyReorder(tight, { id: "c", previousId: "a", nextId: "b" });
    expect(ids(result)).toEqual(["a", "c", "b"]);
  });
});
