/** Smallest gap between two positions before the column is rebalanced. */
export const MIN_GAP = 1e-6;

/**
 * Fractional index: a position strictly between `previous` (above, or null at the top) and
 * `next` (below, or null at the bottom). Returns null when there is no room left, or when the
 * neighbours are out of order, so the caller must rebalance first.
 */
export function positionBetween(previous: number | null, next: number | null): number | null {
  if (previous === null && next === null) return 1;
  if (previous === null) return (next as number) - 1;
  if (next === null) return previous + 1;
  if (next - previous < MIN_GAP) return null;
  return (previous + next) / 2;
}

/** Evenly spaced positions (1, 2, 3...) for ids already in display order. */
export function rebalancedPositions(ids: string[]): Record<string, number> {
  return Object.fromEntries(ids.map((id, index) => [id, index + 1]));
}

/**
 * The neighbours a task will have after moving to `index` in a column listed by `ids`.
 * `index` is the task's final index and is clamped. Null when `id` is not in the column.
 */
export function placeAt(
  ids: string[],
  id: string,
  index: number,
): { previousId: string | null; nextId: string | null } | null {
  if (!ids.includes(id)) return null;
  const others = ids.filter((other) => other !== id);
  const at = Math.max(0, Math.min(index, others.length));
  return { previousId: others[at - 1] ?? null, nextId: others[at] ?? null };
}
