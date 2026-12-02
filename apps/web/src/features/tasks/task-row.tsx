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
    <li className="flex items-center gap-3 py-3">
      <input
        type="checkbox"
        id={`task-${task.id}`}
        checked={done}
        onChange={() => onStatus(task, done ? "todo" : "done")}
        className="size-5 shrink-0 accent-accent"
      />
      <label
        htmlFor={`task-${task.id}`}
        className={done ? "flex-1 text-muted line-through" : "flex-1"}
      >
        {task.title}
      </label>
      {!done && (
        <button
          type="button"
          aria-pressed={started}
          onClick={() => onStatus(task, started ? "todo" : "in_progress")}
          className={`rounded-md border px-2 py-1 font-mono text-xs uppercase ${started ? "border-accent text-accent" : "border-border text-muted"}`}
        >
          In progress
        </button>
      )}
      {children}
      <button
        type="button"
        aria-label={`Edit ${task.title}`}
        onClick={() => onOpen(task.id)}
        className="rounded-md border border-border px-2 py-1 font-mono text-xs text-muted uppercase hover:border-accent hover:text-accent"
      >
        Edit
      </button>
    </li>
  );
}
