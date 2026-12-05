/** The part of Electron's `globalShortcut` the manager needs. */
export type ShortcutApi = {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
};

/** `taken`: another app owns the key (or the session, such as Wayland, does not allow it). */
export type ShortcutStatus = "registered" | "taken" | "invalid";

/** Registers one global shortcut at a time. A failed change leaves the previous shortcut in place. */
export function createShortcutManager(api: ShortcutApi, onPress: () => void) {
  let active: string | null = null;

  const tryRegister = (accelerator: string): ShortcutStatus => {
    try {
      return api.register(accelerator, onPress) ? "registered" : "taken";
    } catch {
      return "invalid";
    }
  };

  return {
    active: () => active,
    apply(accelerator: string): ShortcutStatus {
      if (accelerator === active) return "registered";
      const previous = active;
      if (previous) api.unregister(previous);
      const status = tryRegister(accelerator);
      if (status === "registered") {
        active = accelerator;
      } else {
        active = previous && tryRegister(previous) === "registered" ? previous : null;
      }
      return status;
    },
    dispose() {
      if (active) api.unregister(active);
      active = null;
    },
  };
}
