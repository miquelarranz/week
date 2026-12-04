import { Button } from "@/components/ui/button";
import { ReorderableList } from "../order/reorderable-list";
import { useTasks } from "../tasks/use-tasks";
import { Welcome } from "../tasks/welcome";
import { PlannedTask } from "./planned-task";
import { dayLabel, plannedOn, useToday } from "./use-plan";

export function TodayView() {
  const today = useToday();
  const { data, isPending, isError, error, refetch } = useTasks();

  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-4xl">Today</h1>
      <p className="font-mono text-xs tracking-widest text-muted uppercase">{dayLabel(today)}</p>
      {isPending && <p className="text-muted">Loading…</p>}
      {isError && (
        <div role="alert" className="flex flex-col items-start gap-2 text-danger">
          <p>Could not load today's tasks: {error.message}</p>
          <Button variant="outline" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      )}
      {data?.length === 0 && <Welcome />}
      {data &&
        data.length > 0 &&
        (plannedOn(data, today).length === 0 ? (
          <p className="text-muted">Nothing planned for today. Plan a task from the backlog.</p>
        ) : (
          <ReorderableList
            tasks={plannedOn(data, today)}
            renderItem={(task) => <PlannedTask task={task} />}
          />
        ))}
    </section>
  );
}
