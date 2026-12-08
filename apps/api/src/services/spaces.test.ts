import { MAX_LIVE_SPACES } from "@week/shared";
import { describe, expect, it } from "vitest";
import { MemorySpaceStore } from "../store/space-store.memory";
import { createSpaceService, SpaceLimitError, SpaceNameTakenError } from "./spaces";

const setup = async () => {
  const store = new MemorySpaceStore();
  await store.seedDefaults("a");
  await store.seedDefaults("b");
  return { store, service: createSpaceService(store) };
};

describe("space service", () => {
  it("seeds Personal then Work once per user", async () => {
    const { store } = await setup();
    await store.seedDefaults("a");
    expect((await store.list("a")).map((s) => s.name)).toEqual(["Personal", "Work"]);
  });

  it("creates a space after the last one", async () => {
    const { service } = await setup();
    const created = await service.create("a", { name: "  Gym ", emoji: "💪" });
    expect(created).toMatchObject({ name: "Gym", emoji: "💪", accent: null, position: 3 });
  });

  it("refuses a duplicate name for the same user only", async () => {
    const { service } = await setup();
    await expect(service.create("a", { name: "Work" })).rejects.toBeInstanceOf(SpaceNameTakenError);
    await expect(service.create("b", { name: "Gym" })).resolves.toBeDefined();
  });

  it("refuses an empty or too long name", async () => {
    const { service } = await setup();
    await expect(service.create("a", { name: "   " })).rejects.toThrow();
    await expect(service.create("a", { name: "x".repeat(41) })).rejects.toThrow();
  });

  it("refuses a space past the cap", async () => {
    const { service } = await setup();
    for (let i = 3; i <= MAX_LIVE_SPACES; i++) await service.create("a", { name: `S${i}` });
    await expect(service.create("a", { name: "extra" })).rejects.toBeInstanceOf(SpaceLimitError);
    await expect(service.create("b", { name: "extra" })).resolves.toBeDefined();
  });

  it("never shows one user's spaces to another", async () => {
    const { store } = await setup();
    const [mine] = await store.list("a");
    expect(await store.findById("b", (mine as { id: string }).id)).toBeNull();
  });
});
