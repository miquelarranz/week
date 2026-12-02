import { createApi, type WeekApi } from "./client";

/**
 * The API the app talks to. `VITE_MOCK_API=true` (build time) swaps in the in-memory mock.
 * The flag is a compile-time constant, so the production build drops the branch and the
 * dynamic import: no mock code ships (checked by `select-api.build.test.ts`).
 */
export async function selectApi(): Promise<WeekApi> {
  if (import.meta.env.VITE_MOCK_API === "true") {
    const { createMockApi } = await import("./mock-api");
    return createMockApi();
  }
  return createApi();
}
