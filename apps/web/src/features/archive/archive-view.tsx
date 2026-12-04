import { Button } from "@/components/ui/button";
import { useArchived, useRestoreTask } from "./use-archive";

export function ArchiveView() {
  const { data, isPending, isError, error, refetch } = useArchived();
  const restore = useRestoreTask();

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-4xl">Archive</h1>
      {isPending ? (
        <p className="text-muted">Loading…</p>
      ) : isError ? (
        <div role="alert" className="flex flex-col items-start gap-2 text-danger">
          <p>Could not load the archive: {error.message}</p>
          <Button variant="outline" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <>
          {restore.isError && (
            <p role="alert" className="text-sm text-danger">
              Could not restore the task: {restore.error.message}
            </p>
          )}
          {data.length === 0 ? (
            <p className="text-muted">Nothing archived yet. Old done tasks end up here.</p>
          ) : (
            <ul className="divide-y divide-border">
              {data.map((task) => (
                <li key={task.id} className="flex items-center gap-3 py-3">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="break-words">{task.title}</span>
                    <span className="font-mono text-xs text-muted">
                      Archived {task.archivedAt?.slice(0, 10)}
                    </span>
                  </span>
                  <Button
                    variant="outline"
                    aria-label={`Restore ${task.title}`}
                    disabled={restore.isPending && restore.variables === task.id}
                    onClick={() => restore.mutate(task.id)}
                  >
                    Restore
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
