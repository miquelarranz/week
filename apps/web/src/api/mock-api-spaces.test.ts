import { describe, expect, it } from "vitest";
import { createMockApi } from "./mock-api";

const api = () => createMockApi(() => new Date("2026-12-02T10:00:00Z"));

describe("mock api spaces", () => {
  it("lists, creates, edits and refuses a taken name or a bad accent", async () => {
    const mock = api();
    expect((await mock.listSpaces()).map((s) => s.name)).toEqual(["Personal", "Work"]);
    const home = await mock.createSpace({ name: "Home", emoji: "🏠", accent: "#16a34a" });
    await expect(mock.createSpace({ name: "home" })).rejects.toMatchObject({ status: 409 });
    await expect(mock.createSpace({ name: "X", accent: "#f4f6f8" })).rejects.toMatchObject({
      status: 400,
    });
    expect((await mock.updateSpace(home.id, { name: "House" })).name).toBe("House");
    await expect(mock.updateSpace(home.id, { name: "Work" })).rejects.toMatchObject({
      status: 409,
    });
    await expect(mock.updateSpace("nope", { name: "Z" })).rejects.toMatchObject({ status: 404 });
  });

  it("stops at 8 live spaces", async () => {
    const mock = api();
    for (let i = 0; i < 6; i++) await mock.createSpace({ name: `S${i}` });
    await expect(mock.createSpace({ name: "Nine" })).rejects.toMatchObject({ status: 409 });
  });

  it("archives with moveTo, refuses live tasks without it, and moves the default", async () => {
    const mock = api();
    const [personal, work] = await mock.listSpaces();
    await expect(mock.archiveSpace(personal?.id ?? "")).rejects.toMatchObject({ status: 409 });
    await mock.archiveSpace(personal?.id ?? "", work?.id);
    expect((await mock.listTasks()).every((t) => t.spaceId === work?.id)).toBe(true);
    expect(await mock.defaultSpaceId()).toBe(work?.id);
    await expect(mock.archiveSpace(work?.id ?? "")).rejects.toMatchObject({ status: 409 });
  });

  it("sets the default to a live space only", async () => {
    const mock = api();
    const [, work] = await mock.listSpaces();
    expect(await mock.setDefaultSpace(work?.id ?? "")).toBe(work?.id);
    await expect(mock.setDefaultSpace("nope")).rejects.toMatchObject({ status: 404 });
  });
});
