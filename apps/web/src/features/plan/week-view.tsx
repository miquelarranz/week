import { Link, useSearch } from "@tanstack/react-router";
import { addDays, weekOf } from "@week/core";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Page } from "@/components/page";
import { Button } from "@/components/ui/button";
import { QueuedTaskList } from "../offline/sync-status";
import { ReorderableList } from "../order/reorderable-list";
import { QuickAdd } from "../tasks/quick-add";
import { useTasks } from "../tasks/use-tasks";
import { Welcome } from "../tasks/welcome";
import { PlannedTask } from "./planned-task";
import { dayLabel, pastSummary, plannedOn, useToday, weekRange } from "./use-plan";
import { WeekSummary } from "./week-summary";

/** Full-width rows with hairlines, as in the day bands. */
export const FLUSH_ROWS =
  "flex flex-wrap items-start gap-x-1 gap-y-1 py-0.5 md:items-center md:pr-6";

const NAV = "size-8 px-0 text-muted hover:text-foreground coarse:size-11";

/**
 * Seven days, Monday to Sunday, stacked vertically: no sideways scrolling, weekend included.
 * `?week=1` is next week, `-1` last week. In this week, days before today collapse into one
 * muted line (tap to expand) and today scrolls into view; other weeks show every day.
 */
export function WeekView() {
  const today = useToday();
  const { week: offset = 0 } = useSearch({ from: "/" });
  const { data, isPending, isError, error, refetch } = useTasks();
  const [showPast, setShowPast] = useState(false);
  // The day whose add box is open (one at a time).
  const [adding, setAdding] = useState<string | null>(null);
  const todayRef = useRef<HTMLLIElement>(null);
  const ready = !!data && data.length > 0;
  const thisWeek = offset === 0;

  useEffect(() => {
    if (ready && thisWeek) todayRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [ready, today, thisWeek]);

  const days = weekOf(addDays(today, offset * 7));
  // Past days only show when they still have open work; finished days stay out of the way.
  const past = thisWeek
    ? days.filter(
        (day) => day < today && plannedOn(data ?? [], day).some((t) => t.status !== "done"),
      )
    : [];

  const actions = (
    <>
      {!thisWeek && (
        <Button variant="outline" asChild className="h-8 px-2.5 text-xs coarse:h-11">
          <Link to="/" search={{}}>
            This week
          </Link>
        </Button>
      )}
      <Button variant="outline" asChild className={NAV}>
        <Link to="/" search={{ week: offset - 1 }} aria-label="Previous week">
          <ChevronLeft className="size-4" aria-hidden />
        </Link>
      </Button>
      <Button variant="outline" asChild className={NAV}>
        <Link to="/" search={{ week: offset + 1 }} aria-label="Next week">
          <ChevronRight className="size-4" aria-hidden />
        </Link>
      </Button>
    </>
  );

  return (
    <Page
      title="Week"
      subtitle={weekRange(days)}
      actions={actions}
      flush
      aside={data && <WeekSummary tasks={data} days={days} />}
    >
      {isPending && <p className="text-muted md:px-6 md:py-4">Loading…</p>}
      {isError && (
        <div role="alert" className="flex flex-col items-start gap-2 text-danger md:px-6 md:py-4">
          <p>Could not load the week: {error.message}</p>
          <Button variant="outline" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      )}
      {data?.length === 0 && (
        <div className="md:px-6 md:py-4">
          <Welcome />
        </div>
      )}
      {data && data.length > 0 && (
        <ol className="flex flex-col gap-3 md:gap-0">
          {past.length > 0 && (
            <li>
              <button
                type="button"
                aria-expanded={showPast}
                onClick={() => setShowPast((v) => !v)}
                className="flex min-h-10 w-full items-center gap-2 text-left text-sm text-muted hover:text-foreground md:border-b md:border-border-subtle md:px-6 coarse:min-h-11"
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
            .filter((day) => !thisWeek || day >= today || (showPast && past.includes(day)))
            .map((day) => {
              const tasks = plannedOn(data, day);
              return (
                <li
                  key={day}
                  ref={day === today ? todayRef : undefined}
                  aria-label={dayLabel(day)}
                  data-today={day === today || undefined}
                >
                  <div
                    className={`-mx-4 flex h-8 items-center gap-2 border-y px-4 text-sm md:mx-0 md:border-t-0 md:px-6 ${
                      day === today
                        ? "border-accent/30 bg-accent/15"
                        : "border-border-subtle bg-subtle"
                    }`}
                  >
                    <h2 className={`text-sm font-medium ${day === today ? "text-accent" : ""}`}>
                      {dayLabel(day)}
                    </h2>
                    {day === today && <span className="font-medium text-accent">Today</span>}
                    {tasks.length > 0 && (
                      <span className="text-muted">
                        {tasks.length}
                        <span className="sr-only"> {tasks.length === 1 ? "task" : "tasks"}</span>
                      </span>
                    )}
                    {day >= today && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="ml-auto size-6 text-muted hover:text-foreground coarse:size-11"
                        aria-label={`Add a task to ${dayLabel(day)}`}
                        aria-expanded={adding === day}
                        onClick={() => setAdding(adding === day ? null : day)}
                      >
                        <Plus className="size-4" aria-hidden />
                      </Button>
                    )}
                  </div>
                  {adding === day && (
                    <div className="px-1 py-2 md:px-6">
                      <QuickAdd
                        autoFocus
                        inputId={`week-add-${day}`}
                        plannedDate={day}
                        onAdded={() => setAdding(null)}
                      />
                    </div>
                  )}
                  <QueuedTaskList day={day} />
                  {tasks.length === 0 ? (
                    <p className="px-1 py-2 text-sm text-muted md:px-6">Nothing planned</p>
                  ) : (
                    <ReorderableList
                      tasks={tasks}
                      rowClassName={FLUSH_ROWS}
                      renderItem={(task) => <PlannedTask task={task} />}
                    />
                  )}
                </li>
              );
            })}
        </ol>
      )}
    </Page>
  );
}
