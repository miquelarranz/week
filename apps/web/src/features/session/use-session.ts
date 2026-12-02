import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "../../api/context";

export const SESSION_KEY = ["session"] as const;
export const EXPIRED_KEY = ["session-expired"] as const;

/** The signed-in account (`null` when signed out) and whether a session just expired. */
export function useSession() {
  const api = useApi();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: SESSION_KEY, queryFn: () => api.session(), retry: false });
  const expired = queryClient.getQueryData<boolean>(EXPIRED_KEY) === true;
  return { ...query, expired };
}
