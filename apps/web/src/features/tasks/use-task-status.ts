import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Task, TaskStatus } from "@week/shared";
import { useApi } from "../../api/context";
import { TASKS_KEY } from "./use-tasks";

/**
 * Changes a task's status (complete, reopen, start). The list updates at once; on failure
 * it rolls back and the mutation's `error` carries the message. The edit is sent with the
 * status the user saw, so a change made elsewhere meanwhile is refused rather than overwritten.
 */
export function useSetTaskStatus() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ task, status }: { task: Task; status: TaskStatus }) =>
      api.setTaskStatus(task.id, status, task.status),
    onMutate: async ({ task, status }) => {
      await queryClient.cancelQueries({ queryKey: TASKS_KEY });
      const previous = queryClient.getQueryData<Task[]>(TASKS_KEY);
      queryClient.setQueryData<Task[]>(TASKS_KEY, (old) =>
        old?.map((t) => (t.id === task.id ? { ...t, status } : t)),
      );
      return { previous };
    },
    onError: (_err, _vars, context) => {
      queryClient.setQueryData(TASKS_KEY, context?.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: TASKS_KEY }),
  });
}
