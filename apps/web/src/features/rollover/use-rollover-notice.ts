import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "../../api/context";
import { useTasks } from "../tasks/use-tasks";

export const ROLLOVER_NOTICE_KEY = ["rollover-notice"] as const;

/**
 * How many tasks the weekly rollover moved to the backlog and the user has not dismissed.
 * Waits for the task list: that first request is what runs the rollover on the server.
 */
export function useRolloverNotice() {
  const api = useApi();
  const tasks = useTasks();
  return useQuery({
    queryKey: ROLLOVER_NOTICE_KEY,
    queryFn: () => api.rolloverNotice(),
    enabled: tasks.isSuccess,
  });
}

export function useDismissRolloverNotice() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.dismissRolloverNotice(),
    onSuccess: () => queryClient.setQueryData(ROLLOVER_NOTICE_KEY, 0),
  });
}
