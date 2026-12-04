import { Button } from "@/components/ui/button";
import { useCaptureQueue } from "./use-capture-queue";

/** A calm line: how many tasks wait to sync, a short "synced", and rejected tasks with Retry. */
export function SyncStatus() {
  const queue = useCaptureQueue();
  if (queue.waiting === 0 && queue.rejected.length === 0 && !queue.justSynced) return null;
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
export function QueuedTaskList() {
  const { entries } = useCaptureQueue();
  const waiting = entries.filter((e) => e.state === "waiting");
  if (waiting.length === 0) return null;
  return (
    <ul aria-label="Waiting to sync" className="divide-y divide-border">
      {waiting.map((entry) => (
        <li key={entry.key} className="flex items-center justify-between gap-2 py-2">
          <span className="min-w-0 flex-1 break-words">{entry.title}</span>
          <span className="font-mono text-xs tracking-widest text-muted uppercase">
            waiting to sync
          </span>
        </li>
      ))}
    </ul>
  );
}
