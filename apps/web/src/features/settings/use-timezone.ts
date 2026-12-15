import { useMutation, useQueryClient } from "@tanstack/react-query";
import { DEFAULT_TIMEZONE } from "@week/core";
import { useApi } from "../../api/context";
import { ROLLOVER_NOTICE_KEY } from "../rollover/use-rollover-notice";
import { SESSION_KEY, useSession } from "../session/use-session";
import { TASKS_KEY } from "../tasks/use-tasks";

type Session = { email: string; name?: string; timezone?: string } | null;

/** The signed-in user's timezone, read from the session (default until it is known). */
export function useTimezone(): string {
  // Same query as the session gate, so this reads its cache and never adds a request.
  // Never stale for this reader, so mounting it does not refetch the session (a refetch could
  // overwrite the signed-out state a 401 just set).
  const { data } = useSession({ staleTime: Number.POSITIVE_INFINITY });
  return data?.timezone ?? DEFAULT_TIMEZONE;
}

/**
 * Saves a new timezone. On success the session cache holds it, so Today and Week re-render at
 * once, and the task list is reloaded (the server may have rolled the week over for the new zone).
 * On failure nothing changes and `error` carries the message.
 */
export function useSetTimezone() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (timezone: string) => api.setTimezone(timezone),
    onSuccess: (timezone) => {
      queryClient.setQueryData<Session>(SESSION_KEY, (old) => (old ? { ...old, timezone } : old));
      queryClient.invalidateQueries({ queryKey: TASKS_KEY });
      queryClient.invalidateQueries({ queryKey: ROLLOVER_NOTICE_KEY });
    },
  });
}
