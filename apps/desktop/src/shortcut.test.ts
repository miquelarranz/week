import { describe, expect, it, vi } from "vitest";
import { createShortcutManager } from "./shortcut";

function fakeApi(taken: string[] = [], invalid: string[] = []) {
  const registered = new Set<string>();
  return {
    registered,
    register: vi.fn((acc: string, _cb: () => void) => {
      if (invalid.includes(acc)) throw new TypeError(`Invalid accelerator: ${acc}`);
      if (taken.includes(acc)) return false;
      registered.add(acc);
      return true;
    }),
    unregister: vi.fn((acc: string) => void registered.delete(acc)),
  };
}

describe("shortcut manager", () => {
  it("registers the shortcut and calls back on press", () => {
    const api = fakeApi();
    const press = vi.fn();
    const manager = createShortcutManager(api, press);
    expect(manager.apply("Alt+K")).toBe("registered");
    expect(manager.active()).toBe("Alt+K");
    api.register.mock.calls[0]?.[1]();
    expect(press).toHaveBeenCalledOnce();
  });

  it("reports a shortcut that is already taken", () => {
    const manager = createShortcutManager(fakeApi(["Alt+K"]), () => {});
    expect(manager.apply("Alt+K")).toBe("taken");
    expect(manager.active()).toBeNull();
  });

  it("reports an invalid accelerator instead of throwing", () => {
    const manager = createShortcutManager(fakeApi([], ["nonsense"]), () => {});
    expect(manager.apply("nonsense")).toBe("invalid");
  });

  it("keeps the previous shortcut when a change fails", () => {
    const api = fakeApi(["Alt+J"]);
    const manager = createShortcutManager(api, () => {});
    manager.apply("Alt+K");
    expect(manager.apply("Alt+J")).toBe("taken");
    expect(manager.active()).toBe("Alt+K");
    expect(api.registered).toEqual(new Set(["Alt+K"]));
  });

  it("replaces the previous shortcut on success and unregisters on dispose", () => {
    const api = fakeApi();
    const manager = createShortcutManager(api, () => {});
    manager.apply("Alt+K");
    expect(manager.apply("Alt+L")).toBe("registered");
    expect(api.registered).toEqual(new Set(["Alt+L"]));
    manager.dispose();
    expect(api.registered.size).toBe(0);
  });
});
