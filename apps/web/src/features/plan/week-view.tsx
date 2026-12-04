import { weekOf } from "@week/core";
import { Button } from "@/components/ui/button";
import { ReorderableList } from "../order/reorderable-list";
import { useTasks } from "../tasks/use-tasks";
import { Welcome } from "../tasks/welcome";
import { PlannedTask } from "./planned-task";
import { dayLabel, plannedOn, useToday } from "./use-plan";

/** Seven days, Monday to Sunday, stacked vertically: no sideways scrolling, weekend included. */
export function WeekView() {
  const today = useToday();
  const { data, isPending, isError, error, refetch } = useTasks();

  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-4xl">Week</h1>
      {isPending && <p className="text-muted">Loading…</p>}
      {isError && (
        <div role="alert" className="flex flex-col items-start gap-2 text-danger">
          <p>Could not load the week: {error.message}</p>
          <Button variant="outline" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      )}
      {data?.length === 0 && <Welcome />}
      {data && data.length > 0 && (
        <ol className="flex flex-col gap-4">
          {weekOf(today).map((day) => {
            const tasks = plannedOn(data, day);
            return (
              <li key={day} aria-label={dayLabel(day)} data-today={day === today || undefined}>
                <h2
                  className={`font-mono text-xs tracking-widest uppercase ${day === today ? "text-accent" : "text-muted"}`}
                >
                  {dayLabel(day)}
                </h2>
                {tasks.length === 0 ? (
                  <p className="py-2 text-sm text-muted">Nothing planned</p>
                ) : (
                  <ReorderableList
                    tasks={tasks}
                    renderItem={(task) => <PlannedTask task={task} />}
                  />
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
