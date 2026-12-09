import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Task, UpdateTaskInput } from "@week/shared";
import { useCallback } from "react";
import { useApi } from "../../api/context";
import { useCaptureQueue } from "../offline/use-capture-queue";
import { useSpaces } from "../spaces/use-spaces";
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

/**
 * The live tasks of the selected space (all of them in All), minus tasks whose delete can still
 * be undone. `everySpace` skips the space filter (the task detail opens any task by its link).
 */
export function useTasks({ everySpace = false }: { everySpace?: boolean } = {}) {
  const api = useApi();
  const { hiddenIds } = usePendingDelete();
  const { activeId } = useSpaces();
  const spaceId = everySpace ? null : activeId;
  const select = useCallback(
    (tasks: Task[]) =>
      tasks.filter((t) => !hiddenIds.has(t.id) && (spaceId === null || t.spaceId === spaceId)),
    [hiddenIds, spaceId],
  );
  return useQuery({ queryKey: TASKS_KEY, queryFn: () => api.listTasks(), select });
}

let tempCounter = 0;

/** What to add: the title, and optionally the space (else `captureSpaceId`) and a day. */
export type NewTask = { title: string; spaceId?: string | null; plannedDate?: string | null };

/**
 * Adds a task. The list shows it at once; if the API fails the list rolls back and the
 * mutation's `error` carries the message. With a `plannedDate` the created task is then
 * planned to that day; if that second call fails, or the add was queued offline, the task
 * stays in the backlog.
 */
export function useAddTask() {
  const api = useApi();
  const queue = useCaptureQueue();
  const queryClient = useQueryClient();
  const { captureSpaceId } = useSpaces();
  return useMutation({
    // Offline or unreachable: the queue keeps the task and shows it as waiting to sync.
    mutationFn: async ({ title, spaceId, plannedDate }: NewTask) => {
      const result = await queue.capture(title, spaceId ?? captureSpaceId);
      if (plannedDate && result.outcome === "sent") {
        try {
          return { ...result, task: await api.setPlannedDate(result.task.id, plannedDate) };
        } catch {
          // The task exists; it just stays in the backlog.
        }
      }
      return result;
    },
    onMutate: async ({ title, spaceId, plannedDate }) => {
      await queryClient.cancelQueries({ queryKey: TASKS_KEY });
      const previous = queryClient.getQueryData<Task[]>(TASKS_KEY);
      const now = new Date().toISOString();
      const optimistic: Task = {
        id: `temp-${++tempCounter}`,
        title: title.trim(),
        notes: "",
        quadrant: "do",
        plannedDate: plannedDate ?? null,
        status: "todo",
        position: 0,
        createdAt: now,
        updatedAt: now,
        spaceId: spaceId ?? captureSpaceId ?? "",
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

/**
 * Moves a task to another space. The task changes space in the list at once and goes back with
 * an error on the mutation if the API refuses.
 */
export function useMoveToSpace() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, spaceId }: { id: string; spaceId: string }) => api.setTaskSpace(id, spaceId),
    onMutate: async ({ id, spaceId }) => {
      await queryClient.cancelQueries({ queryKey: TASKS_KEY });
      const previous = queryClient.getQueryData<Task[]>(TASKS_KEY);
      queryClient.setQueryData<Task[]>(TASKS_KEY, (old) =>
        old?.map((t) => (t.id === id ? { ...t, spaceId } : t)),
      );
      return { previous };
    },
    onError: (_err, _vars, context) => {
      queryClient.setQueryData(TASKS_KEY, context?.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: TASKS_KEY }),
  });
}
