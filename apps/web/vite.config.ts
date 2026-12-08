import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";
import { SW_NAVIGATION_DENYLIST } from "./src/sw-navigation";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["apple-touch-icon.png", "favicon.svg", "favicon.ico", "og-image.png"],
      manifest: {
        name: "Week",
        short_name: "Week",
        description: "A calm weekly planner",
        // `id` keeps the app identity stable; `scope` covers every view, so a link to
        // /week or /tasks/<id> opens in the installed app where the platform supports it.
        id: "/",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#f4f6f8",
        theme_color: "#1f6b4a",
        shortcuts: [
          {
            name: "Capture",
            short_name: "Capture",
            description: "Dictate a task into the backlog",
            url: "/capture",
            icons: [{ src: "pwa-192.png", sizes: "192x192", type: "image/png" }],
          },
        ],
        icons: [
          { src: "pwa-192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "pwa-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        // Inter is self-hosted: precache its font files so text renders offline.
        globPatterns: ["**/*.{js,css,html,woff2}"],
        // Background Sync for the offline capture queue (public/capture-sync.js).
        importScripts: ["capture-sync.js"],
        // Never answer server routes from the cache: the API (the unreachable-API state
        // must be real) and the OAuth callback (it must reach the server to sign in).
        navigateFallbackDenylist: SW_NAVIGATION_DENYLIST,
      },
    }),
  ],
  resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } },
  // The API has no /api prefix: strip it, so the session cookie stays same-origin in dev.
  server: {
    proxy: {
      "/api": {
        target: "http://localhost:3000",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    // Node 25+ ships its own localStorage global, which hides jsdom's. Turn it off in the workers.
    poolOptions: { forks: { execArgv: ["--no-experimental-webstorage"] } },
  },
});
