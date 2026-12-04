import { useMutation, useQueryClient } from "@tanstack/react-query";
import { addDays, todayIn, weekOf } from "@week/core";
import type { Task } from "@week/shared";
import { useApi } from "../../api/context";
import { useTimezone } from "../settings/use-timezone";
import { TASKS_KEY } from "../tasks/use-tasks";

/** Open or done tasks planned to exactly this day. */
export function plannedOn(tasks: Task[], day: string): Task[] {
  return tasks.filter((task) => task.plannedDate === day);
}

/** Today in the signed-in user's timezone (Europe/Madrid until the session is known). */
export function useToday(): string {
  return todayIn(new Date(), useTimezone());
}

/** The days a task can be planned to: today to the end of next week. */
export function planChoices(today: string): string[] {
  const thisWeek = weekOf(today);
  const nextWeek = weekOf(addDays(today, 7));
  return [...thisWeek, ...nextWeek].filter((day) => day >= today);
}

/** "Sat 5 Dec": a calendar date has no timezone, so format it in UTC. */
export function dayLabel(day: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00Z`));
}

/**
 * Plans a task to a day or clears it. The list updates at once; if the API fails the list
 * rolls back and the mutation's `error` carries the message.
 */
export function useSetPlannedDate() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, plannedDate }: { id: string; plannedDate: string | null }) =>
      api.setPlannedDate(id, plannedDate),
    onMutate: async ({ id, plannedDate }) => {
      await queryClient.cancelQueries({ queryKey: TASKS_KEY });
      const previous = queryClient.getQueryData<Task[]>(TASKS_KEY);
      queryClient.setQueryData<Task[]>(TASKS_KEY, (old) =>
        (old ?? []).map((task) => (task.id === id ? { ...task, plannedDate } : task)),
      );
      return { previous };
    },
    onError: (_err, _vars, context) => {
      queryClient.setQueryData(TASKS_KEY, context?.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: TASKS_KEY }),
  });
}
