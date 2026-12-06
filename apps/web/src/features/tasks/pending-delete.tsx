import { useQueryClient } from "@tanstack/react-query";
import type { Task } from "@week/shared";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import { ApiError } from "../../api/client";
import { useApi } from "../../api/context";
import { Button } from "../../components/ui/button";
import { TASKS_KEY } from "./keys";

/** How long a deleted task can be brought back before the API is asked to delete it. */
export const UNDO_WINDOW_MS = 5000;

interface PendingDelete {
  /** Ids hidden from every view while their undo window is open. */
  hiddenIds: ReadonlySet<string>;
  /** Hides the task and deletes it for real once the undo window passes. */
  remove(task: Task): void;
  /** Deletes the pending task now (used on sign-out). */
  flush(): Promise<void>;
}

const NONE: PendingDelete = {
  hiddenIds: new Set(),
  remove: () => undefined,
  flush: async () => undefined,
};
const Context = createContext<PendingDelete>(NONE);

export const usePendingDelete = () => useContext(Context);

interface Entry {
  task: Task;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Delete with undo: the task is only hidden on the client during the window; the API call
 * happens when it ends. Undo just cancels the timer, so there is no server state to restore.
 * One task can be pending at a time: deleting another settles the earlier one at once.
 */
export function PendingDeleteProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [entry, setEntry] = useState<Entry | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // Ids whose delete request is in flight: still hidden, but no longer undoable.
  const [sending, setSending] = useState<readonly string[]>([]);
  const current = useRef<Entry | null>(null);

  const commit = useCallback(
    async (done: Entry) => {
      clearTimeout(done.timer);
      if (current.current === done) {
        current.current = null;
        setEntry(null);
      }
      setSending((ids) => [...ids, done.task.id]);
      try {
        await api.deleteTask(done.task.id);
      } catch (err) {
        // Already gone (404) is the outcome we wanted; anything else brings the task back.
        if (!(err instanceof ApiError && err.status === 404)) {
          setFailure(`Could not delete "${done.task.title}": ${(err as Error).message}`);
        }
      }
      await queryClient.invalidateQueries({ queryKey: TASKS_KEY });
      setSending((ids) => ids.filter((id) => id !== done.task.id));
    },
    [api, queryClient],
  );

  const remove = useCallback(
    (task: Task) => {
      setFailure(null);
      const previous = current.current;
      const next: Entry = { task, timer: setTimeout(() => void commit(next), UNDO_WINDOW_MS) };
      current.current = next;
      setEntry(next);
      if (previous) void commit(previous);
    },
    [commit],
  );

  const undo = () => {
    if (!current.current) return;
    clearTimeout(current.current.timer);
    current.current = null;
    setEntry(null);
  };

  const flush = useCallback(async () => {
    if (current.current) await commit(current.current);
  }, [commit]);

  const value = useMemo<PendingDelete>(
    () => ({ hiddenIds: new Set([...sending, ...(entry ? [entry.task.id] : [])]), remove, flush }),
    [entry, sending, remove, flush],
  );

  return (
    <Context.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 max-md:bottom-[calc(12.5rem+env(safe-area-inset-bottom))] md:pb-[max(1rem,env(safe-area-inset-bottom))]">
        {entry && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-auto flex max-w-full items-center gap-3 rounded-md border border-border bg-surface px-4 py-2 shadow-md"
          >
            <span>Task deleted.</span>
            <Button variant="outline" onClick={undo}>
              Undo
            </Button>
          </div>
        )}
        {!entry && failure && (
          <p
            role="status"
            aria-live="polite"
            className="pointer-events-auto max-w-full rounded-md border border-border bg-surface px-4 py-2 text-danger wrap-anywhere"
          >
            {failure}
          </p>
        )}
      </div>
    </Context.Provider>
  );
}
