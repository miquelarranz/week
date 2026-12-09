import { ChevronDown } from "lucide-react";
import { Kbd } from "@/components/ui/kbd";
import { MAX_SPACE_KEY } from "../shortcuts/shortcut-keys";
import { useShortcuts } from "../shortcuts/use-shortcuts";
import { useSpaces } from "./use-spaces";

const ROW =
  "flex min-h-8 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm text-foreground/80 hover:bg-hover hover:text-foreground focus-visible:outline-2 focus-visible:outline-accent coarse:min-h-11 data-[active=true]:bg-hover data-[active=true]:font-medium data-[active=true]:text-foreground";

/** The small square in a space's colour (an outline for All). */
export function Swatch({ color }: { color?: string | null }) {
  return (
    <span aria-hidden className="grid size-4 shrink-0 place-items-center">
      <span
        className={`size-2 rounded-[2px] ${color === undefined ? "border-[1.5px] border-muted" : "bg-muted"}`}
        style={color ? { backgroundColor: color } : undefined}
      />
    </span>
  );
}

/**
 * All / one entry per live space. The choice filters every view and is remembered.
 * `sidebar`: a list in the desktop sidebar. `compact`: a picker in the phone header.
 */
export function SpaceSwitcher({ variant }: { variant: "sidebar" | "compact" }) {
  const { spaces, activeId, select } = useSpaces();
  const goMode = useShortcuts()?.goMode ?? false;
  /** The G-then-number key, shown next to the entry while G is held. */
  const goKey = (n: number) =>
    goMode && n <= MAX_SPACE_KEY ? (
      <Kbd aria-hidden data-testid="go-key" className="ml-auto">
        {n}
      </Kbd>
    ) : null;
  // One space (or none loaded yet) has nothing to switch between.
  if (spaces.length < 2) return null;

  if (variant === "compact") {
    const active = spaces.find((space) => space.id === activeId);
    return (
      <label className="relative flex h-9 min-w-0 items-center gap-1.5 rounded-lg border border-border bg-surface pr-2 pl-2.5 text-sm text-foreground/80 focus-within:outline-2 focus-within:outline-accent coarse:h-11">
        <Swatch color={active ? active.accent : undefined} />
        <span className="max-w-32 truncate">{active ? active.name : "All spaces"}</span>
        <ChevronDown className="size-3.5 shrink-0" aria-hidden />
        <select
          aria-label="Filter by space"
          value={activeId ?? ""}
          onChange={(event) => select(event.target.value || null)}
          className="absolute inset-0 cursor-pointer opacity-0"
        >
          <option value="">All spaces</option>
          {spaces.map((space) => (
            <option key={space.id} value={space.id}>
              {space.emoji ? `${space.emoji} ${space.name}` : space.name}
            </option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-px border-0 p-0">
      <legend className="mb-1 px-2 text-xs font-medium text-muted">Spaces</legend>
      <button
        type="button"
        data-active={activeId === null}
        aria-pressed={activeId === null}
        onClick={() => select(null)}
        className={ROW}
      >
        <Swatch />
        All
        {goKey(0)}
      </button>
      {spaces.map((space, index) => (
        <button
          key={space.id}
          type="button"
          data-active={activeId === space.id}
          aria-pressed={activeId === space.id}
          onClick={() => select(space.id)}
          className={ROW}
        >
          <Swatch color={space.accent} />
          <span className="min-w-0 truncate">
            {space.emoji && <span aria-hidden>{space.emoji} </span>}
            {space.name}
          </span>
          {goKey(index + 1)}
        </button>
      ))}
    </fieldset>
  );
}
