import { NOTES_MAX_LENGTH, type Task, TITLE_MAX_LENGTH } from "@week/shared";
import { type FormEvent, useState } from "react";
import { Markdown } from "@/components/markdown";
import { NotFound } from "@/components/not-found";
import { Page } from "@/components/page";
import { Button } from "@/components/ui/button";
import { useSpaces } from "../spaces/use-spaces";
import { usePendingDelete } from "./pending-delete";
import { useSetTaskStatus } from "./use-task-status";
import { useMoveToSpace, useTasks, useUpdateTask } from "./use-tasks";

const inputClass =
  "rounded-md border border-border bg-surface px-3 text-base text-foreground focus-visible:outline-2 focus-visible:outline-accent";
const labelClass = "text-xs font-medium text-muted";

export function TaskDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, isPending } = useTasks({ everySpace: true });
  const task = data?.find((t) => t.id === id);

  if (isPending) return <p className="text-muted">Loading…</p>;
  if (!task) {
    return (
      <NotFound
        title="Task not found"
        message="This task doesn't exist, was deleted, or isn't yours."
      />
    );
  }
  return <Editor key={task.id} task={task} onClose={onClose} />;
}

function Editor({ task, onClose }: { task: Task; onClose: () => void }) {
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes);
  const [preview, setPreview] = useState(false);
  const update = useUpdateTask(task.id);
  const { remove } = usePendingDelete();
  const setStatus = useSetTaskStatus();
  const { spaces } = useSpaces();
  const move = useMoveToSpace();
  const started = task.status === "in_progress";

  const trimmed = title.trim();
  const dirty = trimmed !== task.title || notes !== task.notes;

  function save(event: FormEvent) {
    event.preventDefault();
    if (!trimmed || !dirty) return;
    update.mutate({ title: trimmed, notes }, { onSuccess: () => setTitle(trimmed) });
  }

  return (
    <Page title="Task" narrow titleOnPhone={false}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <div>
          <Button type="button" variant="ghost" onClick={onClose} className="h-auto px-0 py-1">
            ← Back to backlog
          </Button>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="task-title" className={labelClass}>
            Title
          </label>
          <input
            id="task-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={TITLE_MAX_LENGTH}
            autoComplete="off"
            aria-invalid={!trimmed}
            className={`h-10 coarse:h-11 ${inputClass}`}
          />
          {!trimmed && <p className="text-sm text-danger">The title cannot be empty.</p>}
        </div>
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <label htmlFor="task-notes" className={labelClass}>
              Notes (Markdown)
            </label>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setPreview((p) => !p)}
              className="h-auto px-2 py-1 text-xs"
            >
              {preview ? "Edit" : "Preview"}
            </Button>
          </div>
          {preview ? (
            <div
              data-testid="notes-preview"
              className="min-h-40 rounded-md border border-border p-3"
            >
              {notes.trim() ? <Markdown source={notes} /> : <p className="text-muted">No notes.</p>}
            </div>
          ) : (
            <textarea
              id="task-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={NOTES_MAX_LENGTH}
              rows={10}
              className={`min-h-40 py-2 font-mono text-sm ${inputClass}`}
            />
          )}
        </div>
        {spaces.length > 1 && (
          <div className="flex flex-col gap-1">
            <label htmlFor="task-space" className={labelClass}>
              Space
            </label>
            <select
              id="task-space"
              value={task.spaceId}
              onChange={(event) => move.mutate({ id: task.id, spaceId: event.target.value })}
              className={`h-10 coarse:h-11 ${inputClass}`}
            >
              {spaces.map((space) => (
                <option key={space.id} value={space.id}>
                  {space.name}
                </option>
              ))}
            </select>
            {move.isError && (
              <p role="alert" className="text-sm text-danger">
                Could not move the task: {move.error.message}
              </p>
            )}
          </div>
        )}
        {update.isError && (
          <p role="alert" className="text-sm text-danger">
            Could not save the task: {update.error.message}
          </p>
        )}
        {update.isSuccess && !dirty && (
          <p role="status" className="text-sm text-muted">
            Saved.
          </p>
        )}
        {task.status !== "done" && (
          <div className="flex flex-col items-start gap-1">
            <Button
              type="button"
              variant="outline"
              aria-pressed={started}
              onClick={() => setStatus.mutate({ task, status: started ? "todo" : "in_progress" })}
              className={started ? "border-accent text-accent" : ""}
            >
              {started ? "In progress ●" : "Mark in progress"}
            </Button>
            {setStatus.isError && (
              <p role="alert" className="text-sm text-danger">
                Could not update the task: {setStatus.error.message}
              </p>
            )}
          </div>
        )}
        <div className="flex items-center gap-2">
          <Button type="submit" disabled={!trimmed || !dirty || update.isPending}>
            {update.isPending ? "Saving…" : "Save"}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              remove(task);
              onClose();
            }}
          >
            Delete
          </Button>
        </div>
      </form>
    </Page>
  );
}
