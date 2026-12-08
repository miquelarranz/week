import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Task } from "@week/shared";
import { useCallback } from "react";
import { ApiError } from "../../api/client";
import { useApi } from "../../api/context";
import { useSpaces } from "../spaces/use-spaces";
import { TASKS_KEY } from "../tasks/keys";

export const ARCHIVE_KEY = ["archive"] as const;

/** Archived tasks, most recently archived first (the order the API returns). */
export function useArchived() {
  const api = useApi();
  const { activeId } = useSpaces();
  const select = useCallback(
    (tasks: Task[]) => (activeId === null ? tasks : tasks.filter((t) => t.spaceId === activeId)),
    [activeId],
  );
  return useQuery({ queryKey: ARCHIVE_KEY, queryFn: () => api.listArchived(), select });
}

/**
 * Restores an archived task. A 404 or 409 means it is already restored (or gone) elsewhere, so
 * the lists are simply reloaded and the task leaves the archive. Other errors surface on the
 * mutation. Both lists reload either way, so a restored task shows up in Done.
 */
export function useRestoreTask() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      try {
        await api.restoreTask(id);
      } catch (err) {
        if (!(err instanceof ApiError && (err.status === 404 || err.status === 409))) throw err;
      }
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ARCHIVE_KEY }),
        queryClient.invalidateQueries({ queryKey: TASKS_KEY }),
      ]),
  });
}
