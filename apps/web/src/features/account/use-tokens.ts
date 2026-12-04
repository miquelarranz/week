import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../../api/client";
import { useApi } from "../../api/context";

export const TOKENS_KEY = ["tokens"] as const;

/** The user's active tokens (name, scope, created, last used). Never contains a secret. */
export function useTokens() {
  const api = useApi();
  return useQuery({ queryKey: TOKENS_KEY, queryFn: () => api.listTokens() });
}

/**
 * Revokes a token. A 404 means another tab already revoked it, which is what the user wanted, so
 * it counts as done. The list is reloaded either way.
 */
export function useRevokeToken() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      try {
        await api.revokeToken(id);
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: TOKENS_KEY }),
  });
}
