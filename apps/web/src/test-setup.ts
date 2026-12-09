import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { resetDefaultStore } from "./features/offline/use-capture-queue";

// jsdom lacks these; cmdk (the command palette) scrolls the selected item into view and
// measures its list.
if (typeof window !== "undefined") {
  Element.prototype.scrollIntoView ??= () => {};
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

afterEach(() => {
  // Node-environment tests (the build test) have no DOM to reset.
  if (typeof document === "undefined") return;
  cleanup();
  resetDefaultStore();
  localStorage.clear();
  document.documentElement.classList.remove("dark");
});
