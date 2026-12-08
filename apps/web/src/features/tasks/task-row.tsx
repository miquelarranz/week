import type { Task } from "@week/shared";
import type { ReactNode } from "react";
import { SpaceMark } from "../spaces/space-mark";
import { QuadrantMark, RowTitle } from "./row-parts";
import { useSetTaskStatus } from "./use-task-status";

interface LineProps {
  task: Task;
  onOpen: (id: string) => void;
  /** Show the quadrant dot and name (Today and Week; Matrix already groups by quadrant). */
  showQuadrant?: boolean;
  /** Controls under the title, e.g. the plan chip. */
  children?: ReactNode;
}

/**
 * The content of one task row, shared by Backlog, Today, Week and Matrix: a checkbox, the title
 * (a button that opens the detail, two lines at most), then a line with the in-progress dot,
 * the quadrant and the controls the view passes in. The surrounding `li` comes from the caller.
 */
export function TaskLine({ task, onOpen, showQuadrant = false, children }: LineProps) {
  const setStatus = useSetTaskStatus();
  const done = task.status === "done";
  const started = task.status === "in_progress";
  const pending = task.id.startsWith("temp-");
  const hasMeta = true;
  return (
    <div className="flex min-w-0 flex-1 basis-40 items-start gap-1">
      <label className="flex size-10 shrink-0 cursor-pointer items-center justify-center coarse:size-11">
        <input
          type="checkbox"
          aria-label={task.title}
          checked={done}
          disabled={pending}
          onChange={() => setStatus.mutate({ task, status: done ? "todo" : "done" })}
          className="size-5 accent-accent"
        />
      </label>
      <div className="flex min-w-0 flex-1 flex-col">
        <button
          type="button"
          disabled={pending}
          onClick={() => onOpen(task.id)}
          className="min-h-10 min-w-0 py-2 text-left coarse:min-h-11"
        >
          <RowTitle done={done}>{task.title}</RowTitle>
        </button>
        {hasMeta && (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 pb-1">
            {started && (
              <span
                role="img"
                aria-label="In progress"
                title="In progress"
                className="size-2.5 shrink-0 rounded-full bg-accent"
              />
            )}
            <SpaceMark spaceId={task.spaceId} />
            {showQuadrant && <QuadrantMark quadrant={task.quadrant} />}
            {children}
          </div>
        )}
        {setStatus.isError && (
          <p role="alert" className="text-sm text-danger">
            Could not update the task: {setStatus.error.message}
          </p>
        )}
      </div>
    </div>
  );
}

/** A `TaskLine` in its own list item, for lists that are not reorderable (Backlog). */
export function TaskRow(props: LineProps) {
  return (
    <li className="flex py-1">
      <TaskLine {...props} />
    </li>
  );
}
