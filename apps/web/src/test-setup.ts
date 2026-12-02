import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => {
  // Node-environment tests (the build test) have no DOM to reset.
  if (typeof document === "undefined") return;
  cleanup();
  localStorage.clear();
  document.documentElement.classList.remove("dark");
});
