import type { Quadrant } from "@week/shared";
import type { ReactNode } from "react";

/** The title text of every row: up to two lines, then cut; a long unbroken word wraps. */
export function RowTitle({ children, done = false }: { children: ReactNode; done?: boolean }) {
  return (
    <span className={`line-clamp-2 min-w-0 wrap-anywhere ${done ? "text-muted line-through" : ""}`}>
      {children}
    </span>
  );
}

/** A small mono label under a row title ("waiting to sync", archive date). */
export const CHIP_CLASS =
  "inline-flex items-center rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs text-muted";

const QUADRANT_LABEL: Record<Quadrant, string> = {
  do: "Do",
  schedule: "Schedule",
  delegate: "Delegate",
  eliminate: "Eliminate",
};

const QUADRANT_DOT: Record<Quadrant, string> = {
  do: "bg-q-dot-do",
  schedule: "bg-q-dot-schedule",
  delegate: "bg-q-dot-delegate",
  eliminate: "bg-q-dot-eliminate",
};

/**
 * The quadrant of a task as a pill: a dot plus its name, so colour is never the only signal.
 * A task without a quadrant shows nothing.
 */
export function QuadrantMark({ quadrant }: { quadrant: Quadrant | null | undefined }) {
  if (!quadrant || !(quadrant in QUADRANT_LABEL)) return null;
  return (
    <span className="inline-flex h-6 items-center gap-1.5 rounded-full border border-border pr-2.5 pl-2 text-xs text-foreground/80">
      <span aria-hidden className={`size-2 rounded-full ${QUADRANT_DOT[quadrant]}`} />
      <span className="sr-only">Quadrant: </span>
      <span>{QUADRANT_LABEL[quadrant]}</span>
    </span>
  );
}
