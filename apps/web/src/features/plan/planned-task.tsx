import type { Task } from "@week/shared";
import { PlanSelect } from "./plan-select";

/** The content of one planned task row; the surrounding `li` comes from `ReorderableList`. */
export function PlannedTask({ task }: { task: Task }) {
  return (
    <>
      <span className={`grow ${task.status === "done" ? "text-muted line-through" : ""}`}>
        {task.title}
      </span>
      <PlanSelect task={task} />
    </>
  );
}
