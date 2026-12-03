import { useMutation, useQueryClient } from "@tanstack/react-query";
import { positionBetween } from "@week/core";
import type { Task } from "@week/shared";
import { useApi } from "../../api/context";
import { TASKS_KEY } from "../tasks/use-tasks";

export interface Reorder {
  id: string;
  previousId: string | null;
  nextId: string | null;
}

/** The list with `id` taken out and put right after `previousId` (or right before `nextId`). */
export function applyReorder(tasks: Task[], { id, previousId, nextId }: Reorder): Task[] {
  const moving = tasks.find((task) => task.id === id);
  if (!moving) return tasks;
  const previous = tasks.find((task) => task.id === previousId)?.position ?? null;
  const next = tasks.find((task) => task.id === nextId)?.position ?? null;
  // When the gap ran out the server rebalances; the refetch fixes the number, the order is right.
  const position = positionBetween(previous, next) ?? ((previous ?? 0) + (next ?? 0)) / 2;
  const rest = tasks.filter((task) => task.id !== id);
  const anchor =
    previousId !== null
      ? rest.findIndex((task) => task.id === previousId) + 1
      : nextId !== null
        ? rest.findIndex((task) => task.id === nextId)
        : 0;
  return [...rest.slice(0, anchor), { ...moving, position }, ...rest.slice(anchor)];
}

/**
 * Reorders a task inside its column. The list updates at once; if the API fails (including a
 * 409 because the column changed elsewhere) the list rolls back and `error` carries the message.
 */
export function useReorderTask() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, previousId, nextId }: Reorder) => api.reorderTask(id, previousId, nextId),
    onMutate: async (reorder) => {
      await queryClient.cancelQueries({ queryKey: TASKS_KEY });
      const previous = queryClient.getQueryData<Task[]>(TASKS_KEY);
      queryClient.setQueryData<Task[]>(TASKS_KEY, (old) => applyReorder(old ?? [], reorder));
      return { previous };
    },
    onError: (_err, _vars, context) => {
      queryClient.setQueryData(TASKS_KEY, context?.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: TASKS_KEY }),
  });
}
