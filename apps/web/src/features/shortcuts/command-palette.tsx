import { useNavigate } from "@tanstack/react-router";
import { Command } from "cmdk";
import { CircleCheck, Keyboard, Moon, Plus, Search, Sun } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { BottomSheet } from "@/components/bottom-sheet";
import { Kbd } from "@/components/ui/kbd";
import { useTheme } from "@/theme/use-theme";
import { Swatch } from "../spaces/space-switcher";
import { useSpaces } from "../spaces/use-spaces";
import { useTasks } from "../tasks/use-tasks";
import { GO_TARGETS, MAX_SPACE_KEY } from "./shortcut-keys";
import type { ShortcutSheet } from "./use-shortcuts";

/** At most this many tasks are listed for a search. */
const MAX_TASKS = 20;

type Entry = {
  id: string;
  group: "Go to" | "Spaces" | "Actions" | "Tasks";
  label: string;
  /** Extra words that find it. */
  keywords?: string;
  icon: ReactNode;
  keys?: string[];
  run: () => void;
};

/** Every word typed must appear in the label or the keywords (case-insensitive). */
export function matches(query: string, text: string): boolean {
  const haystack = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

const ICON = "size-4 shrink-0 text-muted";

/**
 * Cmd/Ctrl+K: search and run. Lists the views, the spaces and the actions; once something is
 * typed, the tasks of every space whose title matches too. cmdk gives the listbox keyboard
 * handling; the filtering is ours (plain word matching), and the sheet is our `BottomSheet`.
 */
export function CommandPalette({
  onClose,
  onOpen,
}: {
  onClose: () => void;
  /** Opens another sheet in place of the palette. */
  onOpen: (sheet: ShortcutSheet) => void;
}) {
  const navigate = useNavigate();
  const { spaces, select } = useSpaces();
  const { theme, toggle } = useTheme();
  const tasks = useTasks({ everySpace: true }).data ?? [];
  const [query, setQuery] = useState("");

  const entries = useMemo<Entry[]>(() => {
    const done = (action: () => void) => () => {
      onClose();
      action();
    };
    const list: Entry[] = GO_TARGETS.map((target) => ({
      id: `go:${target.to}`,
      group: "Go to",
      label: target.name,
      icon: <target.Icon className={ICON} aria-hidden />,
      keys: ["G", target.key.toUpperCase()],
      run: done(() => void navigate({ to: target.to })),
    }));
    if (spaces.length > 1) {
      list.push({
        id: "space:all",
        group: "Spaces",
        label: "All spaces",
        keywords: "space",
        icon: <Swatch />,
        keys: ["G", "0"],
        run: done(() => select(null)),
      });
      spaces.forEach((space, index) => {
        list.push({
          id: `space:${space.id}`,
          group: "Spaces",
          label: space.name,
          keywords: "space",
          icon: <Swatch color={space.accent} />,
          keys: index < MAX_SPACE_KEY ? ["G", String(index + 1)] : undefined,
          run: done(() => select(space.id)),
        });
      });
    }
    const next = theme === "dark" ? "light" : "dark";
    list.push(
      {
        id: "action:new-task",
        group: "Actions",
        label: "New task",
        keywords: "add create capture",
        icon: <Plus className={ICON} aria-hidden />,
        keys: ["C"],
        run: () => onOpen("capture"),
      },
      {
        id: "action:theme",
        group: "Actions",
        label: `Switch to ${next} theme`,
        keywords: "theme mode appearance",
        icon:
          next === "dark" ? (
            <Moon className={ICON} aria-hidden />
          ) : (
            <Sun className={ICON} aria-hidden />
          ),
        run: done(toggle),
      },
      {
        id: "action:shortcuts",
        group: "Actions",
        label: "Keyboard shortcuts",
        keywords: "help keys",
        icon: <Keyboard className={ICON} aria-hidden />,
        keys: ["?"],
        run: () => onOpen("help"),
      },
    );
    return list;
  }, [spaces, theme, navigate, select, toggle, onClose, onOpen]);

  const shown = entries.filter((entry) => matches(query, `${entry.label} ${entry.keywords ?? ""}`));
  const found: Entry[] = query.trim()
    ? tasks
        .filter((task) => matches(query, task.title))
        .slice(0, MAX_TASKS)
        .map((task) => ({
          id: `task:${task.id}`,
          group: "Tasks",
          label: task.title,
          icon: <CircleCheck className={ICON} aria-hidden />,
          run: () => {
            onClose();
            void navigate({ to: "/tasks/$id", params: { id: task.id } });
          },
        }))
    : [];
  const groups = (["Go to", "Spaces", "Actions", "Tasks"] as const)
    .map((name) => [name, [...shown, ...found].filter((e) => e.group === name)] as const)
    .filter(([, items]) => items.length > 0);

  return (
    <BottomSheet label="Command palette" onClose={onClose} size="palette">
      <Command label="Command palette" shouldFilter={false} loop className="flex min-h-0 flex-col">
        <div className="flex items-center gap-2 border-b border-border px-4">
          <Search className={ICON} aria-hidden />
          <Command.Input
            autoFocus
            value={query}
            onValueChange={setQuery}
            placeholder="Go to, switch space, or search tasks…"
            className="h-12 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted coarse:h-14"
          />
        </div>
        <Command.List className="max-h-[min(60vh,24rem)] overflow-y-auto p-2">
          <Command.Empty className="px-2 py-6 text-center text-sm text-muted">
            No results
          </Command.Empty>
          {groups.map(([name, items]) => (
            <Command.Group
              key={name}
              heading={name}
              className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted"
            >
              {items.map((entry) => (
                <Command.Item
                  key={entry.id}
                  value={entry.id}
                  onSelect={entry.run}
                  className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm text-foreground data-[selected=true]:bg-hover coarse:min-h-11"
                >
                  {entry.icon}
                  <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                  {entry.keys && (
                    <span className="flex shrink-0 items-center gap-1">
                      {entry.keys.map((key) => (
                        <Kbd key={key}>{key}</Kbd>
                      ))}
                    </span>
                  )}
                </Command.Item>
              ))}
            </Command.Group>
          ))}
        </Command.List>
      </Command>
    </BottomSheet>
  );
}
