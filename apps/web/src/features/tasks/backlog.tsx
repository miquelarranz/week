import type { Task, TaskStatus } from "@week/shared";
import { Button } from "@/components/ui/button";
import { PlanSelect } from "../plan/plan-select";
import { TaskRow } from "./task-row";
import { useSetTaskStatus } from "./use-task-status";
import { backlogOf, doneBacklogOf, useTasks } from "./use-tasks";
import { Welcome } from "./welcome";

export function Backlog({ onOpen }: { onOpen: (id: string) => void }) {
  const setStatus = useSetTaskStatus();
  const { data, isPending, isError, error, refetch } = useTasks();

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
  if (tasks.length === 0 && done.length === 0) {
    return <p className="text-muted">Nothing in the backlog. Add a task above.</p>;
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
      {done.length > 0 && (
        <section>
          <h2 className="font-mono text-xs tracking-widest text-muted uppercase">Done</h2>
          <ul className="divide-y divide-border">
            {done.map((task) => (
              <TaskRow key={task.id} task={task} onStatus={onStatus} onOpen={onOpen} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
