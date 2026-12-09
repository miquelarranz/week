import { weekOf } from "@week/core";
import { Page } from "@/components/page";
import { Button } from "@/components/ui/button";
import { ReorderableList } from "../order/reorderable-list";
import { useTasks } from "../tasks/use-tasks";
import { Welcome } from "../tasks/welcome";
import { PlannedTask } from "./planned-task";
import { dayLabel, plannedOn, useToday } from "./use-plan";
import { WeekSummary } from "./week-summary";
import { FLUSH_ROWS } from "./week-view";

export function TodayView() {
  const today = useToday();
  const { data, isPending, isError, error, refetch } = useTasks();

  return (
    <Page
      title="Today"
      subtitle={dayLabel(today)}
      flush
      aside={data && <WeekSummary tasks={data} days={weekOf(today)} />}
    >
      {isPending && <p className="text-muted md:px-6 md:py-4">Loading…</p>}
      {isError && (
        <div role="alert" className="flex flex-col items-start gap-2 text-danger md:px-6 md:py-4">
          <p>Could not load today's tasks: {error.message}</p>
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
      {data &&
        data.length > 0 &&
        (plannedOn(data, today).length === 0 ? (
          <p className="text-muted md:px-6 md:py-4">
            Nothing planned for today. Plan a task from the backlog.
          </p>
        ) : (
          <ReorderableList
            tasks={plannedOn(data, today)}
            rowClassName={`${FLUSH_ROWS} md:border-b md:border-border-subtle`}
            className=""
            renderItem={(task) => <PlannedTask task={task} />}
          />
        ))}
    </Page>
  );
}
