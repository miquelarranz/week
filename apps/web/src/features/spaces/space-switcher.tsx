import { useSpaces } from "./use-spaces";

const chip =
  "inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-sm coarse:h-11 data-[active=true]:border-accent data-[active=true]:bg-accent data-[active=true]:text-accent-foreground";

/** All / one chip per live space. The choice filters every view and is remembered. */
export function SpaceSwitcher() {
  const { spaces, activeId, select } = useSpaces();
  // One space (or none loaded yet) has nothing to switch between.
  if (spaces.length < 2) return null;
  return (
    <fieldset className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0">
      <legend className="sr-only">Filter by space</legend>
      <button
        type="button"
        data-active={activeId === null}
        aria-pressed={activeId === null}
        onClick={() => select(null)}
        className={chip}
      >
        All
      </button>
      {spaces.map((space) => (
        <button
          key={space.id}
          type="button"
          data-active={activeId === space.id}
          aria-pressed={activeId === space.id}
          onClick={() => select(space.id)}
          className={chip}
        >
          {space.emoji && <span aria-hidden>{space.emoji}</span>}
          {space.name}
        </button>
      ))}
    </fieldset>
  );
}
