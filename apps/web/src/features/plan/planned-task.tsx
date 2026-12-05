import type { Task } from "@week/shared";
import { TaskLine } from "../tasks/task-row";
import { useOpenTask } from "../tasks/use-open-task";
import { PlanSelect } from "./plan-select";

/** The content of one planned task row; the surrounding `li` comes from `ReorderableList`. */
export function PlannedTask({ task }: { task: Task }) {
  const open = useOpenTask();
  return (
    <TaskLine task={task} onOpen={open} showQuadrant>
      <PlanSelect task={task} />
    </TaskLine>
  );
}
