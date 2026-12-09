import { weekOf } from "@week/core";
import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ReorderableList } from "../order/reorderable-list";
import { useTasks } from "../tasks/use-tasks";
import { Welcome } from "../tasks/welcome";
import { PlannedTask } from "./planned-task";
import { dayLabel, pastSummary, plannedOn, useToday } from "./use-plan";

/**
 * Seven days, Monday to Sunday, stacked vertically: no sideways scrolling, weekend included.
 * Days before today collapse into one muted line (tap to expand) and today scrolls into view.
 */
export function WeekView() {
  const today = useToday();
  const { data, isPending, isError, error, refetch } = useTasks();
  const [showPast, setShowPast] = useState(false);
  const todayRef = useRef<HTMLLIElement>(null);
  const ready = !!data && data.length > 0;

  useEffect(() => {
    if (ready) todayRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [ready, today]);

  const days = weekOf(today);
  const past = days.filter((day) => day < today);

  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-2xl tracking-tight">Week</h1>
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
        <ol className="flex flex-col gap-3">
          {past.length > 0 && (
            <li>
              <button
                type="button"
                aria-expanded={showPast}
                onClick={() => setShowPast((v) => !v)}
                className="flex min-h-10 w-full items-center gap-2 text-left text-sm text-muted hover:text-foreground coarse:min-h-11"
              >
                <ChevronRight
                  aria-hidden
                  className={`size-3.5 transition-transform ${showPast ? "rotate-90" : ""}`}
                />
                {pastSummary(past, data)}
              </button>
            </li>
          )}
          {days
            .filter((day) => day >= today || showPast)
            .map((day) => {
              const tasks = plannedOn(data, day);
              return (
                <li
                  key={day}
                  ref={day === today ? todayRef : undefined}
                  aria-label={dayLabel(day)}
                  data-today={day === today || undefined}
                >
                  <div className="-mx-4 flex h-8 items-center gap-2 border-y border-border-subtle bg-subtle px-4 text-sm md:mx-0 md:rounded-md md:border-0 md:px-3">
                    <h2 className="text-sm font-medium">{dayLabel(day)}</h2>
                    {day === today && <span className="font-medium text-accent">Today</span>}
                    {tasks.length > 0 && (
                      <span className="text-muted">
                        {tasks.length}
                        <span className="sr-only"> {tasks.length === 1 ? "task" : "tasks"}</span>
                      </span>
                    )}
                  </div>
                  {tasks.length === 0 ? (
                    <p className="px-1 py-2 text-sm text-muted">Nothing planned</p>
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
