import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Quadrant, Task } from "@week/shared";
import { useApi } from "../../api/context";
import { TASKS_KEY } from "../tasks/use-tasks";

export const QUADRANTS: { id: Quadrant; label: string; hint: string }[] = [
  { id: "do", label: "Do", hint: "Urgent and important" },
  { id: "schedule", label: "Schedule", hint: "Important, not urgent" },
  { id: "delegate", label: "Delegate", hint: "Urgent, not important" },
  { id: "eliminate", label: "Eliminate", hint: "Neither" },
];

/** Open tasks in one quadrant. Done tasks leave the matrix. */
export function inQuadrant(tasks: Task[], quadrant: Quadrant): Task[] {
  return tasks.filter((task) => task.quadrant === quadrant && task.status !== "done");
}

/**
 * Moves a task to another quadrant. The matrix updates at once; if the API fails the list
 * rolls back and the mutation's `error` carries the message.
 */
export function useSetQuadrant() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, quadrant }: { id: string; quadrant: Quadrant }) =>
      api.setQuadrant(id, quadrant),
    onMutate: async ({ id, quadrant }) => {
      await queryClient.cancelQueries({ queryKey: TASKS_KEY });
      const previous = queryClient.getQueryData<Task[]>(TASKS_KEY);
      queryClient.setQueryData<Task[]>(TASKS_KEY, (old) =>
        (old ?? []).map((task) => (task.id === id ? { ...task, quadrant } : task)),
      );
      return { previous };
    },
    onError: (_err, _vars, context) => {
      queryClient.setQueryData(TASKS_KEY, context?.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: TASKS_KEY }),
  });
}
