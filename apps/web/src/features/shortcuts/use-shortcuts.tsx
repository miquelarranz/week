import { useNavigate } from "@tanstack/react-router";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSpaces } from "../spaces/use-spaces";
import { CaptureSheet } from "../tasks/capture-sheet";
import { CommandPalette } from "./command-palette";
import { dialogOpen, GO_TARGETS, GO_TIMEOUT_MS, MAX_SPACE_KEY, typingInto } from "./shortcut-keys";
import { ShortcutsHelp } from "./shortcuts-help";

/** The sheets the shortcuts open. */
export type ShortcutSheet = "palette" | "help" | "capture";

type Shortcuts = {
  /** True between G and the next key: the sidebar shows the keys. */
  goMode: boolean;
  open: (sheet: ShortcutSheet) => void;
};

const ShortcutsContext = createContext<Shortcuts | null>(null);

/** The keyboard shortcuts and the sheets they open; null outside the signed-in shell. */
export function useShortcuts(): Shortcuts | null {
  return useContext(ShortcutsContext);
}

/**
 * Keyboard shortcuts for the signed-in app (ignored while typing in a field, with Alt or a
 * Cmd/Ctrl held, or while a sheet is open; Cmd/Ctrl+K works everywhere):
 * - G then a view key (T, W, M, B, R, A, S) goes there; G then 0 to 9 picks All or a space.
 * - C opens the New task sheet, ? the list of shortcuts, Cmd/Ctrl+K the command palette.
 */
export function ShortcutsProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const { spaces, select } = useSpaces();
  const [sheet, setSheet] = useState<ShortcutSheet | null>(null);
  const [goMode, setGoMode] = useState(false);
  const goTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const live = useRef({ sheet, goMode, spaces });
  live.current = { sheet, goMode, spaces };

  const endGo = useCallback(() => {
    clearTimeout(goTimer.current);
    setGoMode(false);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const command = event.metaKey || event.ctrlKey;
      if (command && key === "k" && !event.altKey && !event.shiftKey) {
        if (live.current.sheet === "palette") {
          event.preventDefault();
          setSheet(null);
        } else if (!dialogOpen()) {
          event.preventDefault();
          endGo();
          setSheet("palette");
        }
        return;
      }
      if (command || event.altKey || event.defaultPrevented) return;
      if (typingInto(event.target) || dialogOpen()) return;

      if (live.current.goMode) {
        // Whatever the second key is, the sequence ends with it.
        endGo();
        const target = GO_TARGETS.find((t) => t.key === key);
        if (target) {
          event.preventDefault();
          void navigate({ to: target.to });
        } else if (/^[0-9]$/.test(key)) {
          event.preventDefault();
          const n = Number(key);
          const space = live.current.spaces[n - 1];
          if (n === 0) select(null);
          else if (space && n <= MAX_SPACE_KEY) select(space.id);
        }
        return;
      }
      if (key === "g" && !event.shiftKey) {
        event.preventDefault();
        setGoMode(true);
        clearTimeout(goTimer.current);
        goTimer.current = setTimeout(() => setGoMode(false), GO_TIMEOUT_MS);
      } else if (event.key === "?") {
        event.preventDefault();
        setSheet("help");
      } else if (key === "c" && !event.shiftKey) {
        event.preventDefault();
        setSheet("capture");
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      clearTimeout(goTimer.current);
    };
  }, [navigate, select, endGo]);

  const value = useMemo<Shortcuts>(() => ({ goMode, open: setSheet }), [goMode]);
  const close = () => setSheet(null);
  return (
    <ShortcutsContext.Provider value={value}>
      {children}
      {sheet === "palette" && <CommandPalette onClose={close} onOpen={setSheet} />}
      {sheet === "help" && <ShortcutsHelp onClose={close} />}
      {sheet === "capture" && <CaptureSheet onClose={close} />}
    </ShortcutsContext.Provider>
  );
}
