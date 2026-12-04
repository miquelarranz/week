import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { ApiError } from "../../api/client";
import { EXPIRED_KEY, SESSION_KEY, SLOW_DOWN_KEY } from "./use-session";

/**
 * A query client where any 401 means the session ended: the app drops back to the
 * signed-out screen with an "expired" notice.
 */
export function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: (err) => handle(client, err) }),
    mutationCache: new MutationCache({ onError: (err) => handle(client, err) }),
    defaultOptions: { queries: { retry: false } },
  });
  return client;
}

/** How long the "slow down" notice stays after a 429. */
export const SLOW_DOWN_MS = 8_000;
const slowDownTimers = new WeakMap<QueryClient, ReturnType<typeof setTimeout>>();

function handle(client: QueryClient, err: unknown) {
  if (err instanceof ApiError && err.status === 429) {
    client.setQueryData(SLOW_DOWN_KEY, true);
    clearTimeout(slowDownTimers.get(client));
    slowDownTimers.set(
      client,
      setTimeout(() => client.setQueryData(SLOW_DOWN_KEY, false), SLOW_DOWN_MS),
    );
    return;
  }
  if (err instanceof ApiError && err.status === 401) {
    client.setQueryData(EXPIRED_KEY, true);
    client.setQueryData(SESSION_KEY, null);
  }
}
