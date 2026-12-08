import { useSpaces } from "./use-spaces";

/** In All, a small dot in the task's space colour plus the name for screen readers. */
export function SpaceMark({ spaceId }: { spaceId: string }) {
  const { activeId, byId } = useSpaces();
  const space = byId(spaceId);
  if (activeId !== null || !space) return null;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted" data-testid="space-mark">
      <span
        aria-hidden
        className="size-2.5 rounded-full bg-muted"
        style={space.accent ? { backgroundColor: space.accent } : undefined}
      />
      <span className="sr-only">Space: {space.name}</span>
    </span>
  );
}
