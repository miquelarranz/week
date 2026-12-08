import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Task, UpdateTaskInput } from "@week/shared";
import { useCallback } from "react";
import { useApi } from "../../api/context";
import { useCaptureQueue } from "../offline/use-capture-queue";
import { TASKS_KEY } from "./keys";
import { usePendingDelete } from "./pending-delete";

export { TASKS_KEY };

/** Tasks with no planned day. Empty plannedDate means backlog. */
export function backlogOf(tasks: Task[]): Task[] {
  return tasks.filter((task) => task.plannedDate === null && task.status !== "done");
}

/** Unplanned tasks already done; shown so they can be reopened. */
export function doneBacklogOf(tasks: Task[]): Task[] {
  return tasks.filter((task) => task.plannedDate === null && task.status === "done");
}

export function useTasks() {
  const api = useApi();
  const { hiddenIds } = usePendingDelete();
  // A task whose delete can still be undone is hidden from every view.
  const select = useCallback(
    (tasks: Task[]) => tasks.filter((t) => !hiddenIds.has(t.id)),
    [hiddenIds],
  );
  return useQuery({ queryKey: TASKS_KEY, queryFn: () => api.listTasks(), select });
}

let tempCounter = 0;

/**
 * Adds a task. The list shows it at once; if the API fails the list rolls back and the
 * mutation's `error` carries the message.
 */
export function useAddTask() {
  const queue = useCaptureQueue();
  const queryClient = useQueryClient();
  return useMutation({
    // Offline or unreachable: the queue keeps the task and shows it as waiting to sync.
    mutationFn: (title: string) => queue.capture(title),
    onMutate: async (title) => {
      await queryClient.cancelQueries({ queryKey: TASKS_KEY });
      const previous = queryClient.getQueryData<Task[]>(TASKS_KEY);
      const now = new Date().toISOString();
      const optimistic: Task = {
        id: `temp-${++tempCounter}`,
        title: title.trim(),
        notes: "",
        quadrant: "do",
        plannedDate: null,
        status: "todo",
        position: 0,
        createdAt: now,
        updatedAt: now,
        spaceId: "01900000-0000-7000-8000-0000000000e1",
        archivedAt: null,
      };
      queryClient.setQueryData<Task[]>(TASKS_KEY, (old) => [...(old ?? []), optimistic]);
      return { previous };
    },
    onSuccess: (result, _title, context) => {
      // Queued tasks are listed by the queue, not by the cache.
      if (result.outcome === "queued") queryClient.setQueryData(TASKS_KEY, context?.previous);
    },
    onError: (_err, _title, context) => {
      queryClient.setQueryData(TASKS_KEY, context?.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: TASKS_KEY }),
  });
}

/** Saves an edit and puts the server's version in the list. Errors surface on the mutation. */
export function useUpdateTask(id: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateTaskInput) => api.updateTask(id, input),
    onSuccess: (updated) => {
      queryClient.setQueryData<Task[]>(TASKS_KEY, (old) =>
        old?.map((task) => (task.id === updated.id ? updated : task)),
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: TASKS_KEY }),
  });
}
