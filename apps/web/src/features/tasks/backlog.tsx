import type { Task, TaskStatus } from "@week/shared";
import { Button } from "@/components/ui/button";
import { useArchived } from "../archive/use-archive";
import { PlanSelect } from "../plan/plan-select";
import { TaskRow } from "./task-row";
import { useSetTaskStatus } from "./use-task-status";
import { backlogOf, doneBacklogOf, useTasks } from "./use-tasks";
import { Welcome } from "./welcome";

export function Backlog({
  onOpen,
  onOpenArchive,
}: {
  onOpen: (id: string) => void;
  onOpenArchive: () => void;
}) {
  const setStatus = useSetTaskStatus();
  const { data, isPending, isError, error, refetch } = useTasks();
  // Best effort: if this fails the note is simply not shown.
  const archivedCount = useArchived().data?.length ?? 0;

  if (isPending) return <p className="text-muted">Loading…</p>;
  if (isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-2 text-danger">
        <p>Could not load the backlog: {error.message}</p>
        <Button variant="outline" onClick={() => refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  const tasks = backlogOf(data);
  const done = doneBacklogOf(data);
  const onStatus = (task: Task, status: TaskStatus) => setStatus.mutate({ task, status });
  if (data.length === 0) return <Welcome withAdd={false} />;
  const archiveNote = archivedCount > 0 && (
    <p className="text-sm text-muted">
      {archivedCount === 1 ? "1 older task is" : `${archivedCount} older tasks are`} archived.{" "}
      <button type="button" onClick={onOpenArchive} className="text-accent underline">
        View the archive
      </button>
    </p>
  );
  if (tasks.length === 0 && done.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-muted">Nothing in the backlog. Add a task above.</p>
        {archiveNote}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {setStatus.isError && (
        <p role="alert" className="text-sm text-danger">
          Could not update the task: {setStatus.error.message}
        </p>
      )}
      {tasks.length > 0 && (
        <ul className="divide-y divide-border">
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} onStatus={onStatus} onOpen={onOpen}>
              <PlanSelect task={task} />
            </TaskRow>
          ))}
        </ul>
      )}
      {(done.length > 0 || archivedCount > 0) && (
        <section className="flex flex-col gap-2">
          <h2 className="font-mono text-xs tracking-widest text-muted uppercase">Done</h2>
          <ul className="divide-y divide-border">
            {done.map((task) => (
              <TaskRow key={task.id} task={task} onStatus={onStatus} onOpen={onOpen} />
            ))}
          </ul>
          {archiveNote}
        </section>
      )}
    </div>
  );
}
