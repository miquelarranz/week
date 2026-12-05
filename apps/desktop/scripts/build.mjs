// Bundles the main process, the preload script and the capture window into dist/.
import { copyFileSync, mkdirSync } from "node:fs";
import { build } from "esbuild";

const node = {
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  external: ["electron"],
};

await build({ ...node, entryPoints: ["src/main.ts"], outfile: "dist/main.cjs" });
await build({ ...node, entryPoints: ["src/preload.ts"], outfile: "dist/preload.cjs" });
await build({
  bundle: true,
  platform: "browser",
  target: "chrome140",
  format: "iife",
  entryPoints: ["src/renderer/renderer.ts"],
  outfile: "dist/renderer.js",
});
mkdirSync("dist", { recursive: true });
copyFileSync("src/renderer/index.html", "dist/index.html");
