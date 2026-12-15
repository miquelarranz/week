import { Button } from "@/components/ui/button";
import { CHIP_CLASS, RowTitle } from "../tasks/row-parts";
import { useCaptureQueue } from "./use-capture-queue";

/** A calm line: how many tasks wait to sync, a short "synced", and rejected tasks with Retry. */
export function SyncStatus() {
  const queue = useCaptureQueue();
  if (
    queue.waiting === 0 &&
    queue.rejected.length === 0 &&
    !queue.justSynced &&
    queue.fellBack === 0
  ) {
    return null;
  }
  return (
    <section aria-label="Sync status" className="flex flex-col gap-2 text-sm">
      {queue.waiting > 0 && (
        <p role="status" className="text-muted">
          {queue.waiting} waiting to sync
        </p>
      )}
      {queue.waiting === 0 && queue.justSynced && (
        <p role="status" className="text-muted">
          Synced
        </p>
      )}
      {queue.fellBack > 0 && (
        <p role="status" className="flex flex-wrap items-center gap-2 text-muted">
          <span className="min-w-0 flex-1">
            {queue.fellBack === 1 ? "1 task was" : `${queue.fellBack} tasks were`} saved to your
            default space because {queue.fellBack === 1 ? "its space was" : "their spaces were"}{" "}
            archived or deleted.
          </span>
          <Button
            variant="ghost"
            className="h-auto px-2 py-1 text-xs"
            onClick={queue.dismissFellBack}
          >
            Dismiss
          </Button>
        </p>
      )}
      {queue.rejected.map((entry) => (
        <div key={entry.key} role="alert" className="flex flex-wrap items-center gap-2 text-danger">
          <span className="min-w-0 flex-1">
            Could not sync “{entry.title}”: {entry.error ?? "rejected"}
          </span>
          <Button
            variant="outline"
            className="h-auto px-2 py-1 text-xs"
            onClick={() => void queue.retry(entry.key)}
          >
            Retry
          </Button>
          <Button
            variant="ghost"
            className="h-auto px-2 py-1 text-xs"
            onClick={() => void queue.discard(entry.key)}
          >
            Discard
          </Button>
        </div>
      ))}
    </section>
  );
}

/** Tasks captured without a connection, shown in the list until they are sent. */
export function QueuedTaskList({ day }: { day?: string } = {}) {
  const { entries } = useCaptureQueue();
  // On a day's band: only that day's entries. Elsewhere: the ones with no day (the backlog).
  const waiting = entries.filter(
    (e) => e.state === "waiting" && (day === undefined ? !e.plannedDate : e.plannedDate === day),
  );
  if (waiting.length === 0) return null;
  return (
    <ul aria-label="Waiting to sync" className="divide-y divide-border">
      {waiting.map((entry) => (
        <li key={entry.key} className="flex flex-col gap-1 py-2 pl-1">
          <RowTitle>{entry.title}</RowTitle>
          <span className={`${CHIP_CLASS} w-fit`}>waiting to sync</span>
        </li>
      ))}
    </ul>
  );
}
