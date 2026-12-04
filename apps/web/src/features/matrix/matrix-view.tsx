import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ReorderableList } from "../order/reorderable-list";
import { useTasks } from "../tasks/use-tasks";
import { Welcome } from "../tasks/welcome";
import { MoveSheet } from "./move-sheet";
import { inQuadrant, QUADRANTS, useSetQuadrant } from "./use-quadrant";

const TINT = {
  do: "bg-q-do",
  schedule: "bg-q-schedule",
  delegate: "bg-q-delegate",
  eliminate: "bg-q-eliminate",
} as const;

/** The Eisenhower matrix: a 2x2 grid on wide screens, stacked quadrants on a phone. */
export function MatrixView() {
  const { data, isPending, isError, error, refetch } = useTasks();
  const move = useSetQuadrant();
  const [movingId, setMovingId] = useState<string | null>(null);
  const moving = data?.find((task) => task.id === movingId);

  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-4xl">Matrix</h1>
      {isPending && <p className="text-muted">Loading…</p>}
      {isError && (
        <div role="alert" className="flex flex-col items-start gap-2 text-danger">
          <p>Could not load the matrix: {error.message}</p>
          <Button variant="outline" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      )}
      {move.isError && (
        <p role="alert" className="text-sm text-danger">
          Could not move the task: {move.error.message}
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
                className={`flex flex-col gap-1 rounded-md border border-border p-3 ${TINT[id]}`}
              >
                <h2 className="text-xl">{label}</h2>
                <p className="font-mono text-xs tracking-widest text-muted uppercase">{hint}</p>
                {tasks.length === 0 ? (
                  <p className="py-2 text-sm text-muted">Nothing here</p>
                ) : (
                  <ReorderableList
                    tasks={tasks}
                    rowClassName="flex items-center justify-between gap-2 py-2"
                    renderItem={(task) => (
                      <>
                        <span className="grow">{task.title}</span>
                        <Button
                          variant="ghost"
                          className="h-auto px-2 py-1 text-xs"
                          aria-label={`Move "${task.title}"`}
                          disabled={task.id.startsWith("temp-")}
                          onClick={() => setMovingId(task.id)}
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
          onClose={() => setMovingId(null)}
          onPick={(quadrant) => {
            if (quadrant !== moving.quadrant) move.mutate({ id: moving.id, quadrant });
            setMovingId(null);
          }}
        />
      )}
    </section>
  );
}
