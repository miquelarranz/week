// @vitest-environment node
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { describe, expect, it } from "vitest";

const root = new URL("../..", import.meta.url).pathname;

async function bundleText(mock: boolean): Promise<string> {
  const outDir = mkdtempSync(join(tmpdir(), "week-build-"));
  try {
    await build({
      root,
      logLevel: "silent",
      define: { "import.meta.env.VITE_MOCK_API": JSON.stringify(mock ? "true" : "") },
      build: { outDir, emptyOutDir: true },
    });
    const assets = join(outDir, "assets");
    return readdirSync(assets)
      .filter((f) => f.endsWith(".js"))
      .map((f) => readFileSync(join(assets, f), "utf8"))
      .join("\n");
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}

describe("mock flag in the build", () => {
  it("ships no mock code without the flag, and ships it with the flag", async () => {
    const production = await bundleText(false);
    expect(production).not.toContain("preview@example.com");
    const preview = await bundleText(true);
    expect(preview).toContain("preview@example.com");
  }, 120_000);
});
