import type { Task, TaskStatus } from "@week/shared";
import type { ReactNode } from "react";

interface Props {
  task: Task;
  onStatus: (task: Task, status: TaskStatus) => void;
  onOpen: (id: string) => void;
  /** Extra controls at the end of the row, e.g. the plan select. */
  children?: ReactNode;
}

export function TaskRow({ task, onStatus, onOpen, children }: Props) {
  const done = task.status === "done";
  const started = task.status === "in_progress";
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
      <input
        type="checkbox"
        id={`task-${task.id}`}
        checked={done}
        onChange={() => onStatus(task, done ? "todo" : "done")}
        className="size-5 shrink-0 accent-accent"
      />
      <label
        htmlFor={`task-${task.id}`}
        className={
          done
            ? "min-w-0 flex-1 basis-40 wrap-anywhere text-muted line-through"
            : "min-w-0 flex-1 basis-40 wrap-anywhere"
        }
      >
        {task.title}
      </label>
      {!done && (
        <button
          type="button"
          aria-pressed={started}
          onClick={() => onStatus(task, started ? "todo" : "in_progress")}
          className={`min-h-11 rounded-md border px-3 py-1 font-mono text-xs uppercase md:min-h-0 md:px-2 ${started ? "border-accent text-accent" : "border-border text-muted"}`}
        >
          In progress
        </button>
      )}
      {children}
      <button
        type="button"
        aria-label={`Edit ${task.title}`}
        onClick={() => onOpen(task.id)}
        className="min-h-11 rounded-md border border-border px-3 py-1 font-mono text-xs text-muted uppercase md:min-h-0 md:px-2 hover:border-accent hover:text-accent"
      >
        Edit
      </button>
    </li>
  );
}
