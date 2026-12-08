import { useQuery } from "@tanstack/react-query";
import type { Space } from "@week/shared";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useApi } from "@/api/context";
import { applySpaceAccent } from "./space-accent";

export const SPACES_KEY = ["spaces"] as const;
/** localStorage key of the last space chosen ("all" or a space id). */
export const SPACE_STORAGE_KEY = "week-space";
export const ALL = "all";

function readStored(): string {
  try {
    return localStorage.getItem(SPACE_STORAGE_KEY) || ALL;
  } catch {
    return ALL;
  }
}

function store(value: string) {
  try {
    localStorage.setItem(SPACE_STORAGE_KEY, value);
  } catch {
    // Storage blocked: the choice lasts for this session only.
  }
}

export interface SpaceState {
  /** Live spaces by position; empty until loaded. */
  spaces: Space[];
  defaultSpaceId: string | null;
  /** The selected space, or null for All (also when the stored one is archived or gone). */
  active: Space | null;
  /** The selected space id, or null for All. Before the spaces load, the stored id. */
  activeId: string | null;
  select(id: string | null): void;
  /** Where a new task goes: the selected space, else the default one. Undefined when unknown. */
  captureSpaceId: string | undefined;
  /** Space by id, to label a task. */
  byId(id: string): Space | undefined;
}

const NO_SPACES: SpaceState = {
  spaces: [],
  defaultSpaceId: null,
  active: null,
  activeId: null,
  select: () => {},
  captureSpaceId: undefined,
  byId: () => undefined,
};

const Ctx = createContext<SpaceState>(NO_SPACES);

/** Loads the spaces, keeps the selection (and its last value in localStorage) and the accent. */
export function SpaceProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const query = useQuery({ queryKey: SPACES_KEY, queryFn: () => api.listSpaces() });
  const [stored, setStored] = useState(readStored);
  const spaces = query.data?.spaces;
  const defaultSpaceId = query.data?.defaultSpaceId ?? null;

  // Once the spaces are known, a stored space that is archived or gone means All.
  const active = useMemo(
    () => (stored === ALL ? null : (spaces?.find((s) => s.id === stored) ?? null)),
    [stored, spaces],
  );
  const activeId = stored === ALL || (spaces && !active) ? null : stored;

  useEffect(() => {
    if (spaces && stored !== ALL && !active) {
      setStored(ALL);
      store(ALL);
    }
  }, [spaces, stored, active]);

  const accent = active?.accent ?? null;
  useEffect(() => {
    applySpaceAccent(accent);
    if (accent === null) return;
    // A theme or palette change moves the background: derive again.
    const observer = new MutationObserver(() => applySpaceAccent(accent));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });
    return () => {
      observer.disconnect();
      applySpaceAccent(null);
    };
  }, [accent]);

  const select = useCallback((id: string | null) => {
    const next = id ?? ALL;
    setStored(next);
    store(next);
  }, []);

  const value = useMemo<SpaceState>(
    () => ({
      spaces: spaces ?? [],
      defaultSpaceId,
      active,
      activeId,
      select,
      captureSpaceId: activeId ?? defaultSpaceId ?? undefined,
      byId: (id) => spaces?.find((s) => s.id === id),
    }),
    [spaces, defaultSpaceId, active, activeId, select],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSpaces(): SpaceState {
  return useContext(Ctx);
}
