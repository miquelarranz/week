import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../../api/client";
import { useApi } from "../../api/context";

export const SESSION_KEY = ["session"] as const;
export const EXPIRED_KEY = ["session-expired"] as const;

/** Last signed-in account (email, name, timezone, theme; no secrets), so the app opens offline. */
export const LAST_SESSION_KEY = "week-last-session";

type Account = { email: string; name?: string; timezone?: string; theme?: string };

function readLastSession(): Account | null {
  try {
    const raw = localStorage.getItem(LAST_SESSION_KEY);
    const value = raw ? (JSON.parse(raw) as Account) : null;
    return value && typeof value.email === "string" ? value : null;
  } catch {
    return null;
  }
}

/** Forget the remembered account (sign-out, expired session). */
export function forgetLastSession() {
  try {
    localStorage.removeItem(LAST_SESSION_KEY);
  } catch {
    // Storage unavailable: nothing to forget.
  }
}

/**
 * The session check. With no connection (ApiError 0) the last known account is used, so
 * capture still opens offline; every other call then fails with a clear message.
 */
async function loadSession(api: ReturnType<typeof useApi>): Promise<Account | null> {
  try {
    const account = await api.session();
    if (account) {
      try {
        localStorage.setItem(LAST_SESSION_KEY, JSON.stringify(account));
      } catch {
        // Storage full or blocked: the offline start just needs a connection.
      }
    } else {
      forgetLastSession();
    }
    return account;
  } catch (err) {
    const offline = err instanceof ApiError && err.status === 0 && navigator.onLine === false;
    const last = offline ? readLastSession() : null;
    if (last) return last;
    throw err;
  }
}

/** True for a few seconds after the API answered 429 (rate limited). */
export const SLOW_DOWN_KEY = ["slow-down"] as const;

/** Whether to show the "slow down" notice. */
export function useSlowDown(): boolean {
  const { data } = useQuery({
    queryKey: SLOW_DOWN_KEY,
    queryFn: () => false,
    staleTime: Number.POSITIVE_INFINITY,
    initialData: false,
  });
  return data;
}

/** The signed-in account (`null` when signed out) and whether a session just expired. */
export function useSession({ staleTime }: { staleTime?: number } = {}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: SESSION_KEY,
    queryFn: () => loadSession(api),
    retry: false,
    staleTime,
  });
  const expired = queryClient.getQueryData<boolean>(EXPIRED_KEY) === true;
  return { ...query, expired };
}
