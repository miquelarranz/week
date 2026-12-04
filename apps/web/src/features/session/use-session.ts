import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "../../api/context";

export const SESSION_KEY = ["session"] as const;
export const EXPIRED_KEY = ["session-expired"] as const;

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
export function useSession() {
  const api = useApi();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: SESSION_KEY, queryFn: () => api.session(), retry: false });
  const expired = queryClient.getQueryData<boolean>(EXPIRED_KEY) === true;
  return { ...query, expired };
}
