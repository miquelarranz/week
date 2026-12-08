import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useApi } from "../../api/context";
import { isPalette, type Palette, readStoredPalette, setPalette } from "../../theme/theme";
import { SESSION_KEY, useSession } from "../session/use-session";

type Session = { email: string; name?: string; timezone?: string; theme?: string } | null;

/**
 * Applies the account's theme to the page once the session is known (and again whenever it
 * changes: an optimistic pick, a rollback, another user signing in). Until then the theme cached
 * in `localStorage` (set before first paint by `index.html`) stays, so there is no flash.
 */
export function useApplyAccountPalette() {
  const { data } = useSession();
  const theme = data?.theme;
  useEffect(() => {
    if (isPalette(theme)) setPalette(theme);
  }, [theme]);
}

/** The palette now in use: the account's, or the cached one until the session is known. */
export function usePalette(): Palette {
  const { data } = useSession();
  return isPalette(data?.theme) ? data.theme : readStoredPalette();
}

/**
 * Saves a new account theme. Optimistic: the session cache takes it at once (the page follows
 * through `useApplyAccountPalette`), and a failed save puts the previous theme back.
 */
export function useSetPalette() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (theme: Palette) => api.setTheme(theme),
    onMutate: async (theme) => {
      await queryClient.cancelQueries({ queryKey: SESSION_KEY });
      const previous = queryClient.getQueryData<Session>(SESSION_KEY)?.theme;
      queryClient.setQueryData<Session>(SESSION_KEY, (old) => (old ? { ...old, theme } : old));
      return { previous };
    },
    onError: (_error, _theme, context) => {
      queryClient.setQueryData<Session>(SESSION_KEY, (old) =>
        old ? { ...old, theme: context?.previous } : old,
      );
    },
  });
}
