import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { THEME_STORAGE_KEY } from "@/theme/theme";
import { ThemeToggle } from "./theme-toggle";

function mockSystemTheme(dark: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: dark && query.includes("dark"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("ThemeToggle", () => {
  it("follows a dark system theme when nothing is stored", () => {
    mockSystemTheme(true);
    render(<ThemeToggle />);
    expect(document.documentElement).toHaveClass("dark");
    expect(screen.getByRole("button", { name: "Switch to light theme" })).toBeInTheDocument();
  });

  it("follows a light system theme when nothing is stored", () => {
    mockSystemTheme(false);
    render(<ThemeToggle />);
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("toggles the theme and persists the choice", async () => {
    mockSystemTheme(false);
    render(<ThemeToggle />);
    await userEvent.click(screen.getByRole("button", { name: "Switch to dark theme" }));
    expect(document.documentElement).toHaveClass("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
  });

  it("a stored choice wins over the system theme", () => {
    mockSystemTheme(true);
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    render(<ThemeToggle />);
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("applies the stored palette and keeps it when toggling", async () => {
    mockSystemTheme(false);
    localStorage.setItem("week-palette", "bloom");
    render(<ThemeToggle />);
    expect(document.documentElement.getAttribute("data-theme")).toBe("bloom");
    await userEvent.click(screen.getByRole("button", { name: "Switch to dark theme" }));
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("bloom");
  });

  it("uses Original when the stored palette is corrupted", () => {
    mockSystemTheme(false);
    localStorage.setItem("week-palette", "%%garbage");
    render(<ThemeToggle />);
    expect(document.documentElement.getAttribute("data-theme")).toBe("original");
  });

  it("still toggles when storage is blocked", async () => {
    mockSystemTheme(false);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    render(<ThemeToggle />);
    await userEvent.click(screen.getByRole("button", { name: "Switch to dark theme" }));
    expect(document.documentElement).toHaveClass("dark");
    vi.restoreAllMocks();
  });
});
