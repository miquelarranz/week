import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PALETTE_INFO } from "./palette-info";
import { PALETTES } from "./theme";

const css = readFileSync("src/index.css", "utf8");

function lightVars(name: string): Record<string, string> {
  const selector = name === "original" ? ":root" : `:root[data-theme="${name}"]`;
  const escaped = selector.replace(/[.[\]"]/g, "\\$&");
  const match = new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`).exec(css);
  if (!match?.[1]) throw new Error(`missing ${selector}`);
  return Object.fromEntries(
    [...match[1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], (m[2] ?? "").trim()]),
  );
}

describe("PALETTE_INFO", () => {
  it.each(PALETTES)("%s preview colours match index.css", (name) => {
    const vars = { ...lightVars("original"), ...(name === "original" ? {} : lightVars(name)) };
    const info = PALETTE_INFO[name];
    expect(info.background).toBe(vars.background);
    expect(info.surface).toBe(vars.surface);
    expect(info.foreground).toBe(vars.foreground);
    expect(info.accent).toBe(vars.accent);
    expect(info.description.length).toBeGreaterThan(0);
  });
});

describe("default accent", () => {
  it("is Forest green in light and dark", () => {
    expect(css).toMatch(/:root \{[^}]*--accent: #1f6b4a;/);
    expect(css).toMatch(/\.dark \{[^}]*--accent: #5fc294;/);
  });
});
