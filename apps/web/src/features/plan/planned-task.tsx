import type { Task } from "@week/shared";
import { PlanSelect } from "./plan-select";

export function PlannedTask({ task }: { task: Task }) {
  return (
    <li className="flex items-center justify-between gap-3 py-2">
      <span className={task.status === "done" ? "text-muted line-through" : undefined}>
        {task.title}
      </span>
      <PlanSelect task={task} />
    </li>
  );
}
