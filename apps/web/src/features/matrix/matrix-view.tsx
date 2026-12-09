import { useNavigate, useRouter, useSearch } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { ReorderableList } from "../order/reorderable-list";
import { TaskLine } from "../tasks/task-row";
import { useOpenTask } from "../tasks/use-open-task";
import { useTasks } from "../tasks/use-tasks";
import { Welcome } from "../tasks/welcome";
import { MoveSheet } from "./move-sheet";
import { inQuadrant, QUADRANTS, useSetQuadrant } from "./use-quadrant";

const DOT = {
  do: "bg-q-dot-do",
  schedule: "bg-q-dot-schedule",
  delegate: "bg-q-dot-delegate",
  eliminate: "bg-q-dot-eliminate",
} as const;

/** The Eisenhower matrix: a 2x2 grid on wide screens, stacked quadrants on a phone. */
export function MatrixView() {
  const { data, isPending, isError, error, refetch } = useTasks();
  const moveTask = useSetQuadrant();
  const openTask = useOpenTask();
  const router = useRouter();
  const navigate = useNavigate();
  // The Move sheet lives in the URL (?move=<id>), so Back closes it before leaving the view.
  const { move: movingId } = useSearch({ from: "/matrix" });
  const moving = data?.find((task) => task.id === movingId);
  const openSheet = (id: string) => void navigate({ to: "/matrix", search: { move: id } });
  const closeSheet = () => {
    if (router.history.canGoBack()) router.history.back();
    else void navigate({ to: "/matrix", search: {}, replace: true });
  };

  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-2xl tracking-tight">Matrix</h1>
      {isPending && <p className="text-muted">Loading…</p>}
      {isError && (
        <div role="alert" className="flex flex-col items-start gap-2 text-danger">
          <p>Could not load the matrix: {error.message}</p>
          <Button variant="outline" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      )}
      {moveTask.isError && (
        <p role="alert" className="text-sm text-danger">
          Could not move the task: {moveTask.error.message}
        </p>
      )}
      {data?.length === 0 && <Welcome />}
      {data && data.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {QUADRANTS.map(({ id, label, hint }) => {
            const tasks = inQuadrant(data, id);
            return (
              <section
                key={id}
                aria-label={label}
                className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-surface"
              >
                <div className="flex min-h-10 flex-wrap items-center gap-x-2 border-b border-border-subtle bg-subtle px-3 py-1.5">
                  <span aria-hidden className={`size-2 rounded-full ${DOT[id]}`} />
                  <h2 className="text-sm">{label}</h2>
                  <span className="text-sm text-muted">{tasks.length}</span>
                  <p className="ml-auto text-xs text-muted">{hint}</p>
                </div>
                {tasks.length === 0 ? (
                  <p className="px-3 py-3 text-sm text-muted">Nothing here</p>
                ) : (
                  <ReorderableList
                    tasks={tasks}
                    className="divide-y divide-border-subtle px-1"
                    renderItem={(task) => (
                      <>
                        <TaskLine task={task} onOpen={openTask} />
                        <Button
                          variant="ghost"
                          className="min-h-11 px-3 text-xs md:min-h-0 md:px-2"
                          aria-label={`Move "${task.title}"`}
                          disabled={task.id.startsWith("temp-")}
                          onClick={() => openSheet(task.id)}
                        >
                          Move
                        </Button>
                      </>
                    )}
                  />
                )}
              </section>
            );
          })}
        </div>
      )}
      {moving && (
        <MoveSheet
          task={moving}
          onClose={closeSheet}
          onPick={(quadrant) => {
            if (quadrant !== moving.quadrant) moveTask.mutate({ id: moving.id, quadrant });
            closeSheet();
          }}
        />
      )}
    </section>
  );
}
