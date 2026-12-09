import type { Task } from "@week/shared";
import { Check } from "lucide-react";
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
    <div className="flex min-w-0 flex-1 basis-40 items-start gap-1 md:items-center">
      <label className="relative flex size-10 shrink-0 cursor-pointer items-center justify-center coarse:size-11">
        <input
          type="checkbox"
          aria-label={task.title}
          checked={done}
          disabled={pending}
          onChange={() => setStatus.mutate({ task, status: done ? "todo" : "done" })}
          className="peer size-4 cursor-pointer appearance-none rounded-full border-[1.5px] border-muted/60 bg-surface checked:border-accent checked:bg-accent hover:border-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50 coarse:size-[18px]"
        />
        <Check
          aria-hidden
          strokeWidth={3.5}
          className="pointer-events-none absolute size-2.5 text-accent-foreground opacity-0 peer-checked:opacity-100"
        />
      </label>
      <div className="flex min-w-0 flex-1 flex-col md:flex-row md:items-center md:gap-3">
        <button
          type="button"
          disabled={pending}
          onClick={() => onOpen(task.id)}
          className="min-h-10 min-w-0 py-2 text-left md:flex-1 coarse:min-h-11"
        >
          <RowTitle done={done}>{task.title}</RowTitle>
        </button>
        {hasMeta && (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 pb-1 md:shrink-0 md:flex-nowrap md:pb-0">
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
    <li className="flex py-0.5">
      <TaskLine {...props} />
    </li>
  );
}
