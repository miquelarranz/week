import type { Loaded } from "./config-store";
import type { PostResult, PostTaskInput } from "./task-client";

export type SubmitResult = PostResult | { kind: "not-configured" };

type Deps = {
  load: () => Loaded;
  post: (input: PostTaskInput) => Promise<PostResult>;
  newKey: () => string;
};

/**
 * Saves captured text through the API. A failed text keeps its idempotency key, so pressing Enter
 * again retries the same request: if the first one did reach the server, no second task is created.
 */
export function createCaptureService({ load, post, newKey }: Deps) {
  let pending: { title: string; key: string } | null = null;

  return {
    async submit(text: string): Promise<SubmitResult> {
      const { settings, token } = load();
      if (!settings || !token) return { kind: "not-configured" };
      const title = text.trim();
      if (pending?.title !== title) pending = { title, key: newKey() };
      const result = await post({
        apiUrl: settings.apiUrl,
        token,
        title,
        idempotencyKey: pending.key,
      });
      if (result.kind === "saved") pending = null;
      return result;
    },
  };
}

export type CaptureService = ReturnType<typeof createCaptureService>;
