import type { Task } from "@week/shared";
import { dayLabel, planChoices, useSetPlannedDate, useToday } from "./use-plan";

/** Picks the day a task is planned to, or sends it back to the backlog. */
export function PlanSelect({ task }: { task: Task }) {
  const today = useToday();
  const plan = useSetPlannedDate();
  const days = planChoices(today);
  // Keep the current day selectable even when it is in the past or beyond next week.
  if (task.plannedDate && !days.includes(task.plannedDate)) days.unshift(task.plannedDate);

  return (
    <div className="flex min-w-0 max-w-full flex-col items-start gap-1">
      <select
        aria-label={`Plan "${task.title}"`}
        value={task.plannedDate ?? ""}
        disabled={task.id.startsWith("temp-")}
        onChange={(event) => plan.mutate({ id: task.id, plannedDate: event.target.value || null })}
        className="h-7 max-w-full rounded-md border border-border bg-surface px-2 text-xs text-foreground/80 hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent coarse:h-11 coarse:min-w-11"
      >
        <option value="">Backlog</option>
        {days.map((day) => (
          <option key={day} value={day}>
            {day === today ? "Today" : dayLabel(day)}
          </option>
        ))}
      </select>
      {plan.isError && (
        <p role="alert" className="text-sm text-danger">
          Could not plan the task: {plan.error.message}
        </p>
      )}
    </div>
  );
}
