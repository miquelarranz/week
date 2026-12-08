import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CreateSpaceInput, Space, UpdateSpaceInput } from "@week/shared";
import { useApi } from "../../api/context";
import { TASKS_KEY } from "../tasks/keys";

export const SPACES_KEY = ["spaces"] as const;
export const DEFAULT_SPACE_KEY = ["default-space"] as const;

/** The user's live spaces, by position. */
export function useSpaces() {
  const api = useApi();
  return useQuery({ queryKey: SPACES_KEY, queryFn: () => api.listSpaces() });
}

/** The account's default space id (where new tasks go). */
export function useDefaultSpaceId() {
  const api = useApi();
  return useQuery({ queryKey: DEFAULT_SPACE_KEY, queryFn: () => api.defaultSpaceId() });
}

function useReload(...keys: (readonly string[])[]) {
  const queryClient = useQueryClient();
  return () => Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

export function useCreateSpace() {
  const api = useApi();
  const reload = useReload(SPACES_KEY, DEFAULT_SPACE_KEY);
  return useMutation({
    mutationFn: (input: CreateSpaceInput) => api.createSpace(input),
    onSuccess: reload,
  });
}

export function useUpdateSpace() {
  const api = useApi();
  const reload = useReload(SPACES_KEY);
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateSpaceInput }) =>
      api.updateSpace(id, input),
    onSuccess: reload,
  });
}

/** Swaps the positions of two neighbouring spaces. */
export function useSwapSpaces() {
  const api = useApi();
  const reload = useReload(SPACES_KEY);
  return useMutation({
    mutationFn: async ({ a, b }: { a: Space; b: Space }) => {
      await api.updateSpace(a.id, { position: b.position });
      await api.updateSpace(b.id, { position: a.position });
    },
    onSettled: reload,
  });
}

export function useSetDefaultSpace() {
  const api = useApi();
  const reload = useReload(DEFAULT_SPACE_KEY);
  return useMutation({
    mutationFn: (id: string) => api.setDefaultSpace(id),
    onSuccess: reload,
  });
}

/**
 * Archives a space. `moveTo` receives its live tasks; `newDefault` replaces it as the default
 * space first (the API would otherwise pick the first live space).
 */
export function useArchiveSpace() {
  const api = useApi();
  const reload = useReload(SPACES_KEY, DEFAULT_SPACE_KEY, TASKS_KEY);
  return useMutation({
    mutationFn: async (args: { id: string; moveTo?: string; newDefault?: string }) => {
      if (args.newDefault) await api.setDefaultSpace(args.newDefault);
      return api.archiveSpace(args.id, args.moveTo);
    },
    onSettled: reload,
  });
}
