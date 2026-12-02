import { Button } from "@/components/ui/button";
import { backlogOf, useTasks } from "./use-tasks";

export function Backlog() {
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
  if (tasks.length === 0) {
    return <p className="text-muted">Nothing in the backlog. Add a task above.</p>;
  }
  return (
    <ul className="divide-y divide-border">
      {tasks.map((task) => (
        <li key={task.id} className="py-3">
          {task.title}
        </li>
      ))}
    </ul>
  );
}
