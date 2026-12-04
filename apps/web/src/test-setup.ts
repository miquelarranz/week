import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { resetDefaultStore } from "./features/offline/use-capture-queue";

afterEach(() => {
  // Node-environment tests (the build test) have no DOM to reset.
  if (typeof document === "undefined") return;
  cleanup();
  resetDefaultStore();
  localStorage.clear();
  document.documentElement.classList.remove("dark");
});
